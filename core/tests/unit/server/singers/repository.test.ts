// Create singer -> token set -> resolve from cookie.
import { test, expect, spyOn } from 'bun:test';
import { migratedDb as emptyDb, seedRows } from '$lib/server/db/test-db';
import { eq } from 'drizzle-orm';
import { lyricsReports, nights, participants, performances, playlists, queueEntries } from '$lib/server/db/schema';
import { SingerRepository, readSessionToken, mintSessionToken, SESSION_COOKIE } from '$lib/server/singers/repository';
import { CheckState } from '$lib/server/checks/repository';

// A singer is created IN a room, and the foreign keys hold: the rooms and people these tests name are rows.
const ROOM = 'test-room';
const migratedDb = () => seedRows(emptyDb(), { rooms: [ROOM, 'roomA', 'roomB'], people: ['person-1', 'p1'] });

function repo() {
	const db = migratedDb();
	return new SingerRepository(db);
}

test('create mints id + session token and persists', () => {
	const r = repo();
	const s = r.create('Maya', 3, 1_700_000_000_000, ROOM);
	expect(s.id).toBeTruthy();
	expect(s.sessionToken).toBeTruthy();
	expect(s.displayName).toBe('Maya');
	expect(s.slot).toBe(3);
	expect(r.byId(s.id)?.slot).toBe(3);
	// No colour rides beside the slot any more (#2177): the old screens' hex went with them.
	expect('color' in s).toBe(false);
});

test('resolve singer from session token (the cookie round-trip)', () => {
	const r = repo();
	const s = r.create('Sam', 2, 1, ROOM);
	const resolved = r.bySessionToken(s.sessionToken);
	expect(resolved?.id).toBe(s.id);
	expect(resolved?.displayName).toBe('Sam');
});

test('unknown / missing token resolves to null', () => {
	const r = repo();
	expect(r.bySessionToken('nope')).toBeNull();
	expect(r.bySessionToken(undefined)).toBeNull();
	expect(r.bySessionToken(null)).toBeNull();
});

test('blank display name falls back to Guest; long names truncated', () => {
	const r = repo();
	expect(r.create('   ', 1, 1, ROOM).displayName).toBe('Guest');
	expect(r.create('x'.repeat(50), 1, 2, ROOM).displayName).toHaveLength(32);
});

test('the name cap never splits a character: emoji, ZWJ sequence and flag across the cap (#1777)', () => {
	const r = repo();
	const family = ['\u{1F468}', '\u{1F469}', '\u{1F467}', '\u{1F466}'].join('\u{200D}');
	const cases: [string, string][] = [
		['x'.repeat(31) + '\u{1F600}', 'x'.repeat(31)],
		['x'.repeat(30) + '\u{1F600}', 'x'.repeat(30) + '\u{1F600}'],
		['x'.repeat(25) + family, 'x'.repeat(25)],
		['x'.repeat(21) + family, 'x'.repeat(21) + family],
		['x'.repeat(30) + '\u{1F1FA}\u{1F1F8}', 'x'.repeat(30)]
	];
	for (const [raw, want] of cases) {
		const joined = r.create(raw, 1, 3, ROOM);
		expect(joined.displayName).toBe(want);
		expect(joined.displayName.isWellFormed()).toBe(true);
		expect(r.updateProfile(joined.id, `  ${raw}  `, 1)?.displayName).toBe(want);
	}
});

test('session tokens are unique + URL-safe', () => {
	const tokens = new Set(Array.from({ length: 1000 }, () => mintSessionToken()));
	expect(tokens.size).toBe(1000);
	for (const t of tokens) expect(t).toMatch(/^[A-Za-z0-9_-]+$/); // base64url
});

test('readSessionToken parses our token out of a Cookie header', () => {
	// The LIVE half of the old cookie-helpers test. sessionCookie() was deleted: it was a
	// hand-rolled Set-Cookie serializer with no production caller — SvelteKit's cookies.set/.delete
	// own serialization on every real path (join/leave +server.ts), so its attribute assertions were
	// testing a dead copy. The live path's attributes are guarded in session-cookie-attributes.test.ts.
	expect(readSessionToken(`foo=bar; ${SESSION_COOKIE}=abc123; baz=qux`)).toBe('abc123');
	expect(readSessionToken(null)).toBeUndefined();
});

// the roster is scoped to a room — listPublic returns only THIS room's singers, and strips the
// server-side room_id key alongside the session token so the public shape is unchanged.
test('listPublic is scoped by room and strips the room key', () => {
	const r = repo();
	const a = r.create('Ana', 1, 1, 'roomA');
	r.create('Ben', 2, 2, 'roomB');
	const rosterA = r.listPublic('roomA');
	expect(rosterA.map((x) => x.id)).toEqual([a.id]); // Ben (roomB) is not in roomA's roster
	// room_id is a server-side scoping key, never broadcast: the public shape carries neither it nor the token
	expect(rosterA[0]).not.toHaveProperty('roomId');
	expect(rosterA[0]).not.toHaveProperty('sessionToken');
	expect(r.listPublic('roomB').map((x) => x.displayName)).toEqual(['Ben']);
});

// #3953: the daily sweep deletes guest rows idle for the 90-day turn window that nothing still names.
test('pruneIdleGuests takes only idle, unnamed guests, and a second run is a no-op', () => {
	const db = migratedDb();
	const r = new SingerRepository(db);
	const DAY = 86_400_000;
	const now = 200 * DAY;
	const cutoff = now - 90 * DAY;
	const old = r.create('Old', 1, now - 91 * DAY, ROOM);
	const recent = r.create('Recent', 2, now - 89 * DAY, ROOM);
	const sangLately = r.create('Sang', 3, now - 120 * DAY, ROOM);
	r.markSang(sangLately.id, now - 10 * DAY);
	const kept = r.create('Kept', 4, now - 120 * DAY, ROOM, 'person-1');
	const turn = r.create('Turn', 5, now - 120 * DAY, ROOM);
	const queued = r.create('Queued', 6, now - 120 * DAY, ROOM);
	const listed = r.create('Listed', 7, now - 120 * DAY, ROOM);
	db.insert(performances)
		.values({
			id: 'p1',
			nightId: 'n1',
			roomId: ROOM,
			singerId: turn.id,
			mediaId: 'm1',
			entryId: 'e1',
			startedAt: 1,
			endedAt: 2,
			end: 'finished'
		})
		.run();
	db.insert(queueEntries)
		.values({ id: 'e2', roomId: ROOM, mediaId: 'm1', singerId: queued.id, rotationSeq: 1, addedAt: 1 })
		.run();
	db.insert(playlists)
		.values({ id: 'pl1', ownerKind: 'singer', ownerId: listed.id, name: 'x', createdAt: 1, updatedAt: 1 })
		.run();
	const back = r.create('Back', 8, now - 120 * DAY, ROOM);
	expect(r.pruneIdleGuests(cutoff, [back.id])).toBe(1);
	expect(r.byId(old.id)).toBeNull();
	for (const s of [recent, sangLately, kept, turn, queued, listed, back]) expect(r.byId(s.id)?.id).toBe(s.id);
	expect(r.pruneIdleGuests(cutoff, [back.id])).toBe(0);
	// Once they leave the room they are an idle guest like any other.
	expect(r.pruneIdleGuests(cutoff)).toBe(1);
});

test('pruneIdleGuests keeps a 120-day guest named only by a lyrics report or a kept night they ended', () => {
	const db = migratedDb();
	const r = new SingerRepository(db);
	const DAY = 86_400_000;
	const now = 200 * DAY;
	const reporter = r.create('Reporter', 1, now - 120 * DAY, ROOM);
	const ender = r.create('Ender', 2, now - 120 * DAY, ROOM);
	const at = now - 100 * DAY;
	db.insert(lyricsReports)
		.values({ id: 'l1', mediaId: 'm1', bySingerId: reporter.id, kind: 'timing', createdAt: at })
		.run();
	db.insert(nights).values({ id: 'n1', roomId: ROOM, startedAt: at, endedAt: at, endedBySingerId: ender.id }).run();
	expect(r.pruneIdleGuests(now - 90 * DAY)).toBe(0);
	for (const s of [reporter, ender]) expect(r.byId(s.id)?.id).toBe(s.id);
});

// #5421: the check stamps held a JSON PersonRef, so `hidden_by = singers.id` never matched and the guest was pruned.
test('pruneIdleGuests keeps a guest named only by a hide or ask stamp, and the stamp reads back as who it was', () => {
	const db = migratedDb();
	const r = new SingerRepository(db);
	const checks = new CheckState(db);
	const DAY = 86_400_000;
	const now = 200 * DAY;
	const hider = r.create('Hider', 1, now - 120 * DAY, ROOM);
	const asker = r.create('Asker', 2, now - 120 * DAY, ROOM);
	checks.hide(ROOM, 'make', { by: { singerId: hider.id }, at: now - 100 * DAY });
	checks.ask(ROOM, 'space', { by: { singerId: asker.id }, at: now - 100 * DAY });
	expect(r.pruneIdleGuests(now - 90 * DAY)).toBe(0);
	// A singer with a person behind them reads back with that person, from `participants`.
	db.update(participants).set({ personId: 'p1' }).where(eq(participants.id, asker.id)).run();
	const marks = checks.marks(ROOM);
	expect(marks.get('make')?.hidden?.by).toEqual({ singerId: hider.id });
	expect(marks.get('space')?.asked?.by).toEqual({ singerId: asker.id, personId: 'p1' });
});

// #4246: every phone reaction reads its singer, and Drizzle built and prepared that select each time: about a tenth
// of a song's CPU with 30 phones cheering. One statement, still reading the row as it is now.
test('byId builds its query once, and still sees a rename and an unknown id', () => {
	const db = migratedDb();
	const r = new SingerRepository(db);
	const maya = r.create('Maya', 3, 1_700_000_000_000, ROOM);
	expect(r.byId(maya.id)?.displayName).toBe('Maya');
	const select = spyOn(db, 'select');
	r.updateProfile(maya.id, 'Maya R', 4);
	expect(r.byId(maya.id)).toMatchObject({ displayName: 'Maya R', slot: 4 });
	expect(r.byId('nobody')).toBeNull();
	for (let i = 0; i < 5; i++) r.byId(maya.id);
	expect(select, 'no query built again').not.toHaveBeenCalled();
});
