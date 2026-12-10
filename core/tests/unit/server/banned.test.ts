// D-49: the one matcher and the box's ban list, on a real `global_settings` row.
import { test, expect } from 'bun:test';
import { migratedDb } from '$lib/server/db/test-db';
import { openDb } from '$lib/server/db/index';
import { runMigrations } from '$lib/server/db/migrate';
import { SettingsRepository } from '$lib/server/state/settings-repository';
import { BanList } from '$lib/server/banned';
import { BANNED_SONGS_MAX, BUILTIN_BAN, DEFAULT_SHAME_PHRASES, banKey, namesTitle } from '$lib/contract';

const T0 = 1_700_000_000_000;

function list() {
	const settings = new SettingsRepository(migratedDb());
	const warned: string[] = [];
	return { settings, warned, bans: new BanList(settings, (l) => warned.push(l)) };
}

test('banKey: a live take, a remaster and a featured credit are the one song; another artist is not', () => {
	const sweet = 'sweet caroline|neil diamond';
	expect(banKey('Sweet Caroline (Live at the Greek)', 'Neil Diamond')).toBe(sweet);
	expect(banKey('SWEET CAROLINE - Remastered 2008', 'Neil Diamond')).toBe(sweet);
	expect(banKey('Sweet Caroline', 'Neil Diamond feat. X')).toBe(sweet);
	expect(banKey('Sweet Caroline [Live]', 'Neil Diamond ft. Someone')).toBe(sweet);
	expect(banKey('Sweet Caroline - 2009 Remaster', 'Neil Diamond')).toBe(sweet);
	expect(banKey('Sweet Caroline (feat. Choir)', 'Neil Diamond')).toBe(sweet);
	expect(banKey('Swéet Carolíne!', 'NEIL  DIAMOND')).toBe(sweet);
	expect(BUILTIN_BAN.key).toBe(sweet);
	expect(banKey('Caroline', 'Status Quo')).toBe('caroline|status quo');
	expect(banKey('Sweet Caroline', 'Some Covers Band')).not.toBe(sweet);
	// A bracket that is not a live take stays part of the title.
	expect(banKey('Halo (Acoustic)', 'Beyonce')).toBe('halo acoustic|beyonce');
	expect(banKey('???', 'Band')).toBe('|band');
});

test('#3583 namesTitle: the whole title as whole words, never a partial query', () => {
	const t = 'Sweet Caroline (Live at the Greek)';
	for (const q of ['sweet caroline', 'SWEET  Carolíne', 'neil diamond sweet caroline', 'sweet caroline live'])
		expect(namesTitle(q, t)).toBe(true);
	for (const q of ['s', 'sweet', 'sweet c', 'sweet carol', 'caroline', 'sweet carolines', ''])
		expect(namesTitle(q, t)).toBe(false);
	expect(namesTitle('anything', '???')).toBe(false);
});

test('the built-in ban holds with nothing stored, and with bad JSON, which is logged once', () => {
	const { settings, warned, bans } = list();
	expect(bans.shameOf({ title: 'Sweet Caroline (Live)', artist: 'Neil Diamond' })).toBe('builtin');
	expect(bans.shameOf({ title: 'Caroline', artist: 'Status Quo' })).toBeNull();
	settings.setBanColumn('bannedSongs', '{not json');
	const fresh = new BanList(settings, (l) => warned.push(l));
	expect(fresh.songs()).toEqual([]);
	expect(fresh.admin().builtin).toEqual({ ...BUILTIN_BAN, builtin: true, addedAt: null });
	expect(fresh.shameOf({ title: 'Sweet Caroline', artist: 'Neil Diamond' })).toBe('builtin');
	fresh.songs();
	expect(warned).toHaveLength(1);
});

test('the canonical title and artist match too', () => {
	const { bans } = list();
	expect(
		bans.shameOf({
			title: 'Neil Diamond - Sweet Caroline (Official Audio)',
			artist: 'NeilDiamondVEVO',
			titleCanonical: 'Sweet Caroline',
			artistCanonical: 'Neil Diamond'
		})
	).toBe('builtin');
});

test('add and remove: newest first, stored on the row, the built-in one is duplicate and never removable', () => {
	const { settings, bans } = list();
	const rev = bans.rev;
	expect(bans.add('Wonderwall', 'Oasis', T0)).toMatchObject({ ok: true, value: { key: 'wonderwall|oasis' } });
	expect(bans.add('Mr. Brightside', 'The Killers', T0 + 1)).toMatchObject({ ok: true });
	expect(bans.rev).toBe(rev + 2);
	expect(bans.songs().map((b) => b.key)).toEqual(['mr brightside|the killers', 'wonderwall|oasis']);
	expect(new BanList(settings).shameOf({ title: 'Wonderwall (Live)', artist: 'Oasis' })).toBe('custom');
	expect(bans.add('WONDERWALL', 'oasis', T0)).toEqual({ ok: false, code: 'duplicate' });
	expect(bans.add('Sweet Caroline', 'Neil Diamond', T0)).toEqual({
		ok: false,
		code: 'duplicate',
		detail: { builtin: 'true' }
	});
	expect(bans.add('!!!', 'Oasis', T0)).toEqual({ ok: false, code: 'bad_request' });
	expect(bans.remove(BUILTIN_BAN.key)).toEqual({ ok: false, code: 'forbidden' });
	expect(bans.remove('nope|nobody')).toEqual({ ok: false, code: 'not_found' });
	expect(bans.remove('wonderwall|oasis')).toMatchObject({ ok: true, value: { title: 'Wonderwall', artist: 'Oasis' } });
	expect(bans.shameOf({ title: 'Wonderwall', artist: 'Oasis' })).toBeNull();
	// The built-in ban is never stored.
	expect(settings.getBanColumns().bannedSongs).not.toContain('sweet caroline');
});

test(`past ${BANNED_SONGS_MAX} bans is bad_request with detail.max`, () => {
	const { bans } = list();
	for (let i = 0; i < BANNED_SONGS_MAX; i++) expect(bans.add(`Song ${i}`, 'Band', T0).ok).toBe(true);
	expect(bans.add('One more', 'Band', T0)).toEqual({
		ok: false,
		code: 'bad_request',
		detail: { max: String(BANNED_SONGS_MAX) }
	});
});

test('phrases: trimmed, empty and duplicate lines dropped, 1 to 50 lines of at most 60; reset gives the 8 defaults', () => {
	const { bans } = list();
	expect(bans.phrases()).toEqual([...DEFAULT_SHAME_PHRASES]);
	expect(bans.setPhrases(['  Really?  ', '', 'Really?', 'No.'])).toEqual({ ok: true, value: ['Really?', 'No.'] });
	expect(bans.phrases()).toEqual(['Really?', 'No.']);
	expect(bans.setPhrases(['', '   '])).toEqual({ ok: false, code: 'bad_request' });
	expect(bans.setPhrases([])).toEqual({ ok: false, code: 'bad_request' });
	// The 51st names the cap, so A-26 says it instead of the length rule (#4906).
	expect(bans.setPhrases(Array.from({ length: 51 }, (_, i) => `Line ${i}`))).toEqual({
		ok: false,
		code: 'bad_request',
		detail: { max: '50' }
	});
	expect(bans.setPhrases(['ok', 'x'.repeat(61)])).toEqual({ ok: false, code: 'bad_request', detail: { index: '1' } });
	expect(bans.setPhrases(['x'.repeat(60)]).ok).toBe(true);
	expect(bans.setPhrases('nope')).toEqual({ ok: false, code: 'bad_request' });
	expect(bans.resetPhrases()).toEqual([...DEFAULT_SHAME_PHRASES]);
	expect(DEFAULT_SHAME_PHRASES).toHaveLength(8);
	expect(bans.phrases()).toEqual([...DEFAULT_SHAME_PHRASES]);
});

test('the baseline has global_settings.banned_songs and .shame_phrases, both nullable text (03 §3)', () => {
	const { db, sqlite } = openDb(':memory:');
	runMigrations(db);
	const cols = sqlite.query('PRAGMA table_info(global_settings)').all() as {
		name: string;
		type: string;
		notnull: number;
	}[];
	for (const name of ['banned_songs', 'shame_phrases']) {
		const col = cols.find((c) => c.name === name);
		expect(col?.type.toLowerCase(), name).toBe('text');
		expect(col?.notnull, name).toBe(0);
	}
});
