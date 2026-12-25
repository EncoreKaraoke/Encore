// ENC-API-137 (D-37): the turn moment's line ops through the D-01 `cmd` path, the one the phones use: I'm ready,
// step out of the line and back in (with its Undo). Sing it solo (`duet.leave` by the singer) is #2395's.
import { expect, test } from 'bun:test';
import { EMPTY_SONG_PROFILE, type Media, type PlaybackState, type QueueEntry } from '$lib/contract';
import type { HubDeps } from '$lib/server/realtime/hub';
import { runLineCmd, type LineOp } from '$lib/server/realtime/line-cmd';
import { createLineUndo } from '$lib/server/realtime/line-undo';
import { handlePlayerCommand } from '$lib/server/realtime/player';
import { buildRoomSnapshot, type Sync } from '$lib/server/realtime/room-snapshot';
import { lyricsVersionOf, tvLyricsUrl } from '$lib/server/realtime/room-turns';
import { EMPTY_CHEERS } from '$lib/server/realtime/cheers';
import { nextPlayable } from '$lib/server/rotation';
import { createSigner } from '$lib/server/signed-token';
import { AuthoritativeState } from '$lib/server/state/store';
import { factsFor, nothingSung, WARMUP } from './room-facts';

const media = (id: string): Media => ({
	id,
	source: 'youtube',
	sourceRef: 'x',
	title: id,
	durationSec: 120,
	stemStatus: 'ready',
	lyricsStatus: 'ready',
	instrumentalRef: `derived/stems/${id}-instrumental.flac`,
	lyricsRef: `derived/lyrics/${id}.json`,
	songProfile: EMPTY_SONG_PROFILE
});

/** Maya sings; then Theo, Ana, Theo again (t2), Jo. Theo's second turn has Ana as its joined partner. */
function room() {
	const state = new AuthoritativeState();
	const e = (id: string, singerId: string, i: number, over: Partial<QueueEntry> = {}): QueueEntry => ({
		id,
		mediaId: 'm1',
		singerId,
		status: 'queued',
		rotationSeq: i,
		addedAt: i + 1,
		...over
	});
	state.hydrate(
		[
			e('maya', 'maya', 0),
			e('theo', 'theo', 1, { keyShift: 2 }),
			e('ana', 'ana', 2),
			e('t2', 'theo', 3, { partnerId: 'ana', duet: { state: 'joined' } }),
			e('jo', 'jo', 4)
		],
		null
	);
	const mediaById = new Map(['m1', 'm2', 'm3'].map((id) => [id, media(id)]));
	const as = (actorSingerId: string): HubDeps => ({ state, publish: () => {}, mediaById, actorSingerId });
	handlePlayerCommand({ cmd: 'play' }, as('maya'));
	let op = 0;
	const run = (who: string, o: LineOp) => runLineCmd(`op-${++op}`, o, as(who), { now: 0 });
	const line = () =>
		snap()
			.turns.filter((t) => !t.out)
			.map((t) => t.id);
	const snap = () => {
		const sync: Sync = {
			type: 'queue:sync',
			rev: state.rev,
			entries: [...state.entries],
			media: [...mediaById.values()]
		};
		return buildRoomSnapshot(
			sync,
			state.playback as PlaybackState,
			factsFor({
				roomId: 'r1',
				code: 'ABC123',
				viewer: undefined,
				tvStatus: 'ok',
				now: 0,
				cheers: EMPTY_CHEERS,
				started: true,
				canKey: true,
				cap: 20,
				phase: WARMUP,
				recap: nothingSung(0)
			})
		);
	};
	const turn = (id: string) => snap().turns.find((t) => t.id === id)!;
	return { state, as, run, line, snap, turn, mediaById };
}

test('I’m ready sets Turn.ready and nothing else; the singer and a joined partner may, nobody else', () => {
	const r = room();
	const before = r.snap().turns.map((t) => ({ id: t.id, place: t.place, etaMin: t.etaMin }));
	expect(r.run('theo', { op: 'turn.ready', turnId: 'theo', ready: true })).toEqual({ ok: true });
	expect(r.turn('theo').ready).toBe(true);
	expect(r.snap().turns.map((t) => ({ id: t.id, place: t.place, etaMin: t.etaMin }))).toEqual(before);
	// Ana is t2's joined partner, so it is hers to mark too; Jo's is not.
	expect(r.run('ana', { op: 'turn.ready', turnId: 't2', ready: true })).toEqual({ ok: true });
	expect(r.run('jo', { op: 'turn.ready', turnId: 'theo', ready: false })).toEqual({ ok: false, code: 'not_yours' });
	expect(r.run('jo', { op: 'turn.ready', turnId: 'nope', ready: true })).toEqual({ ok: false, code: 'stale' });
	// Not a boolean: refused, never coerced.
	const bad = { op: 'turn.ready', turnId: 'theo', ready: 'yes' } as unknown as LineOp;
	expect(r.run('theo', bad)).toEqual({ ok: false, code: 'bad_request' });
});

test('a turn that moves or changes song is not ready any more', () => {
	const r = room();
	r.run('theo', { op: 'turn.ready', turnId: 'theo', ready: true });
	r.run('jo', { op: 'turn.ready', turnId: 'jo', ready: true });
	expect(r.run('theo', { op: 'line.move', turnId: 'theo', toIndex: 1 })).toEqual({ ok: true });
	expect(r.turn('theo').ready).toBe(false);
	expect(r.turn('jo').ready).toBe(true);
});

test('a ready turn that leaves On deck, by whatever moves another turn ahead of it, is not ready any more', () => {
	// The store's own rule, so it holds for every path: a Play next (the hold lets one through when the On deck singer
	// is away), a move, an add landing in front. Theo is On deck (first after Maya on stage) and ready.
	const r = room();
	r.run('theo', { op: 'turn.ready', turnId: 'theo', ready: true });
	r.state.applyQueueOp({ op: 'line.play-next', id: 'jo' });
	expect(r.line()[0]).toBe('jo');
	expect(r.turn('theo').ready).toBe(false);
	// Jo is On deck now and ready; a new turn added in front of him takes On deck, and his ready goes with it.
	r.run('jo', { op: 'turn.ready', turnId: 'jo', ready: true });
	const add = { id: 'new', mediaId: 'm1', singerId: 'cy', status: 'queued' as const, rotationSeq: -5, addedAt: 99 };
	r.state.applyQueueOp({ op: 'line.add', entry: add });
	r.state.applyQueueOp({ op: 'line.play-next', id: 'new' });
	expect(r.line()[0]).toBe('new');
	expect(r.turn('jo').ready).toBe(false);
	// A turn that is not On deck keeps its ready through a move elsewhere in the line (D-37: stored, harmless).
	expect(r.run('theo', { op: 'turn.ready', turnId: 't2', ready: true })).toEqual({ ok: true });
	r.state.applyQueueOp({ op: 'line.move', id: 'ana', toIdx: 3 });
	expect(r.turn('t2').ready).toBe(true);
});

test('step out: every waiting turn of yours leaves the line, keeping its row, song and prefs, with no place or time', () => {
	const r = room();
	r.run('theo', { op: 'turn.ready', turnId: 'theo', ready: true });
	expect(r.run('theo', { op: 'line.step-out' })).toEqual({ ok: true });
	expect(r.line()).toEqual(['ana', 'jo']);
	for (const id of ['theo', 't2'])
		expect(r.turn(id)).toMatchObject({ out: true, place: null, etaMin: null, songId: 'm1', ready: false });
	expect(r.turn('theo').keyShift).toBe(2);
	// Off the line for what plays too: after Maya, Ana sings.
	expect(nextPlayable(r.state.entries, r.mediaById).next?.id).toBe('ana');
	// Again, with nothing left to take out: stale.
	expect(r.run('theo', { op: 'line.step-out' })).toEqual({ ok: false, code: 'stale' });
});

test('step out while your song is on stage is forbidden; End song is the way out of a song', () => {
	const r = room();
	expect(r.run('maya', { op: 'line.step-out' })).toEqual({
		ok: false,
		code: 'forbidden',
		detail: { reason: 'on-stage' }
	});
	expect(r.line()).toEqual(['theo', 'ana', 't2', 'jo']);
});

test('step in: back at the END of the line, in the order they had; while in it, stale', () => {
	const r = room();
	expect(r.run('theo', { op: 'line.step-in' })).toEqual({ ok: false, code: 'stale' });
	r.run('theo', { op: 'line.step-out' });
	expect(r.run('theo', { op: 'line.step-in' })).toEqual({ ok: true });
	expect(r.line()).toEqual(['ana', 'jo', 'theo', 't2']);
	expect(r.turn('theo')).toMatchObject({ out: false, place: 3 });
});

test('#4727: a song added while out waits in the line, and step in still brings the others back behind it', () => {
	const r = room();
	r.run('theo', { op: 'line.step-out' });
	expect(r.run('theo', { op: 'line.add', turnId: 'new', songId: 'm2' })).toEqual({ ok: true });
	expect(r.turn('new').out).toBe(false);
	expect(r.turn('theo').out).toBe(true);
	expect(r.run('theo', { op: 'line.step-in' })).toEqual({ ok: true });
	expect(r.line()).toEqual(['ana', 'jo', 'new', 'theo', 't2']);
	// Nothing out any more: stale again.
	expect(r.run('theo', { op: 'line.step-in' })).toEqual({ ok: false, code: 'stale' });
});

test('your own reorder counts only your turns in the line; a stepped-out one has no place to move to', () => {
	const r = room();
	r.run('theo', { op: 'line.step-out' });
	r.run('theo', { op: 'line.add', turnId: 'n1', songId: 'm2' });
	r.run('theo', { op: 'line.add', turnId: 'n2', songId: 'm3' });
	// Two of Theo's turns are in the line, so index 2 is past them, however many are out.
	expect(r.run('theo', { op: 'line.move-mine', turnId: 'n2', toMineIndex: 2 })).toEqual({
		ok: false,
		code: 'bad_request'
	});
	expect(r.run('theo', { op: 'line.move-mine', turnId: 'n2', toMineIndex: 0 })).toEqual({ ok: true });
	expect(r.line().filter((id) => id.startsWith('n'))).toEqual(['n2', 'n1']);
	expect(r.run('theo', { op: 'line.move-mine', turnId: 'theo', toMineIndex: 1 })).toEqual({
		ok: false,
		code: 'stale'
	});
});

test('the step-out Undo steps you back in, once, and only for you', () => {
	const r = room();
	let now = 1_000_000;
	const undo = createLineUndo(
		createSigner(undefined, () => now),
		() => now
	);
	const was = { entries: [...r.state.entries], nowTurnId: r.state.playback.currentEntryId, stage: r.state.stageTurns };
	r.run('theo', { op: 'line.step-out' });
	const token = undo.tokenFor('line.step-out', 'theo', was, 'theo')!;
	expect(token.kind).toBe('step-out');
	expect(undo.undo(token, 'u1', r.as('jo'))).toEqual({ ok: false, code: 'undo_expired' });
	expect(undo.undo(token, 'u2', r.as('theo'))).toEqual({ ok: true });
	expect(r.line()).toEqual(['ana', 'jo', 'theo', 't2']);
	now += 1;
	expect(undo.undo(token, 'u3', r.as('theo'))).toEqual({ ok: false, code: 'undo_expired' });
});

test('Now.lyricsUrl is the lyrics URL the TV reads, versioned', () => {
	const r = room();
	const now = r.snap().now!;
	expect(now.lyricsUrl).toBe(tvLyricsUrl(now.turnId, lyricsVersionOf(r.mediaById.get('m1')!)));
	expect(now.lyricsUrl).toMatch(/^\/api\/tv\/turns\/maya\/lyrics\?v=\d+$/);
});

test('#6258: a re-time of the same lyrics file is a new Now.lyricsUrl, so an open phone reads it again', () => {
	const r = room();
	const m1 = r.mediaById.get('m1')!;
	const shown = (createdAt: number) => [{ ref: m1.lyricsRef!, textSource: 'asr' as const, createdAt }];
	r.mediaById.set('m1', { ...m1, lyricsCandidates: shown(1_000) } as Media);
	const was = r.snap().now!.lyricsUrl;
	// The admin saves the source already showing: the same `lyricsRef`, a new edit, so the URL moves at once.
	r.mediaById.set('m1', { ...r.mediaById.get('m1')!, lyricsEditRev: (m1.lyricsEditRev ?? 0) + 1 });
	const asked = r.snap().now!.lyricsUrl;
	expect(asked).not.toBe(was);
	// The worker writes the new timing over the same file later: only the shown file's stamp moves, and the URL with it.
	r.mediaById.set('m1', { ...r.mediaById.get('m1')!, lyricsCandidates: shown(2_000) } as Media);
	const retimed = r.snap().now!.lyricsUrl;
	expect(r.mediaById.get('m1')!.lyricsRef).toBe(m1.lyricsRef);
	expect(retimed).not.toBe(asked);
	// A stamp on some other candidate is not the shown file's.
	const other = { ref: 'derived/lyrics/m1-other.json', textSource: 'lrclib' as const, createdAt: 9_000 };
	r.mediaById.set('m1', { ...r.mediaById.get('m1')!, lyricsCandidates: [...shown(2_000), other] } as Media);
	expect(r.snap().now!.lyricsUrl).toBe(retimed);
	// A nudge moves it too, and no lyrics is still null.
	r.mediaById.set('m1', { ...r.mediaById.get('m1')!, lyricsOffsetMs: 120 });
	expect(r.snap().now!.lyricsUrl).not.toBe(retimed);
	r.mediaById.set('m1', { ...m1, lyricsRef: undefined });
	expect(r.snap().now!.lyricsUrl).toBeNull();
});
