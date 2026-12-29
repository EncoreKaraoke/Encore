import { expect, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { at, read, srcDir, stripComments } from '$test';
import { BOX_KEYS, NOTICE_KEYS, renderBox, renderNotice, t } from '$lib/copy';
import { t as admin } from '$lib/copy/en-admin';
import { renderTvBox, renderTvNotice, t as tvCopy } from '$lib/copy/en-tv';
import { t as tvScreensCopy } from '$lib/copy/en-tv-screens';
import { ord, plural } from '$lib/copy/format';
import { SEP } from '$lib/copy/sep';

const catalogues = {
	'$lib/copy': t,
	'$lib/copy/en-tv': tvCopy,
	'$lib/copy/en-tv-screens': tvScreensCopy,
	'$lib/copy/en-admin': admin
} as const;
type CatalogueId = keyof typeof catalogues;

const sources = readdirSync(srcDir, { recursive: true, encoding: 'utf8' })
	.map((f) => f.replaceAll('\\', '/'))
	.filter((f) => /\.(svelte|ts)$/.test(f))
	.map((f) => ({ f: `src/${f}`, text: stripComments(read('src', f), { markup: f.endsWith('.svelte') }) }));

/** The catalogue a file binds to `t`, from its own `import { t } from '…'` line. */
function catalogueOf(text: string): CatalogueId | null {
	const m = text.match(
		/import\s*\{[^}]*\bt\b[^}]*\}\s*from\s*['"](\$lib\/copy(?:\/en-tv-screens|\/en-tv|\/en-admin)?)['"]/
	);
	return (m?.[1] as CatalogueId) ?? null;
}

/** Every `t.a.b['c-d']` path in `text` that does not resolve in `cat`. */
function missingKeys(text: string, cat: object): string[] {
	const missing: string[] = [];
	for (const [, chain] of text.matchAll(/(?<![\w$.])t((?:\.[A-Za-z_$][\w$]*|\[['"][^'"]+['"]\])+)/g)) {
		const parts = [...chain!.matchAll(/\.([A-Za-z_$][\w$]*)|\[['"]([^'"]+)['"]\]/g)].map((m) => m[1] ?? m[2]!);
		let node: unknown = cat;
		for (const p of parts) {
			// A string, function or array is a leaf: what follows is its own API (`.length`, a call).
			if (node === null || typeof node !== 'object' || Array.isArray(node)) break;
			if (!(p in node)) {
				missing.push(`t.${parts.join('.')}`);
				break;
			}
			node = (node as Record<string, unknown>)[p];
		}
	}
	return missing;
}

test('QA-15: every copy key used in code exists in the catalogue it imports', () => {
	const users = sources.filter(({ text }) => catalogueOf(text));
	const hits = users.flatMap(({ f, text }) =>
		missingKeys(text, catalogues[catalogueOf(text)!]).map((k) => `${f}: ${k}`)
	);
	expect(hits).toEqual([]);
});

test('QA-15: the key check catches a missing key, a typo and a bracketed key', () => {
	const svelte = "<script>import { t } from '$lib/copy';</script><p>{t.nowbar.nobody}</p><p>{t.nowbar.nobdy}</p>";
	expect(catalogueOf(svelte)).toBe('$lib/copy');
	expect(missingKeys(svelte, t)).toEqual(['t.nowbar.nobdy']);
	expect(missingKeys("t.line.removed('A', 'B'); t.join.colour.names.length", t)).toEqual([]);
	expect(missingKeys("t.notice['box-hidden']; t.notice['box-gone']", t)).toEqual(['t.notice.box-gone']);
	expect(missingKeys('t.tv.t04.getReady; t.tv.t04.getSet', tvCopy)).toEqual(['t.tv.t04.getSet']);
	expect(missingKeys('t.admin.conn.title; t.admin.conn.nope', admin)).toEqual(['t.admin.conn.nope']);
});

test('QA-15: every leaf is a non-empty string, a string list or a function', () => {
	const bad: string[] = [];
	const walk = (node: unknown, path: string) => {
		if (typeof node === 'function') return;
		if (typeof node === 'string') return void (node.trim() === '' && bad.push(path));
		if (Array.isArray(node)) return void (node.every((s) => typeof s === 'string' && s) || bad.push(path));
		if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) walk(v, `${path}.${k}`);
		else bad.push(path);
	};
	for (const [id, cat] of Object.entries(catalogues)) walk(cat, id);
	expect(bad).toEqual([]);
});

// #5573: one meaning is one key. These words repeat because each key says something different, or sits in a list or
// a per-screen pair that is read by its place; a new repeat is a choice made here, not an accident.
const LOOK_ALIKES: Record<string, string[]> = {
	// A phase toggle, a starter crate's name and the late phase's Discover sign.
	'Last call': ['room.phases.lastCall', 'room.crates.starter.lastcall', 'discover.sign.late'],
	// No wait for an answer, a TV row turned off, no guide voice.
	Off: ['room.turns.call.off', 'room.tvScreen.off', 'turn.guide.off'],
	// The (i) button's name, and the About section of a person.
	About: ['state.aboutIt', 'room.person.about'],
	// The main navigation's landmark, and the main TV.
	Main: ['nav.label', 'room.screens.main'],
	// The You tab, and the chip that marks you.
	You: ['nav.you', 'singer.you'],
	// ENC-NGSH-001: the Room and Search tabs, and the drawer's Room sheet and Search's own name.
	Room: ['nav.room', 'room.sheet.title'],
	Search: ['nav.search', 'browse.search'],
	// One sentence per surface (AR-39), the same today.
	'The box is nearly full. Ready songs still play.': ['box.storage.tv', 'box.storage.phone'],
	// A hidden sentence break, and the end of a help line in parts.
	'.': ['nowbar.join', 'you.help.key2.2'],
	// A row value, and the same output as a sentence reads it (`where`, lower case for the others).
	'TV speakers': ['room.areas.soundValue.tv', 'room.sound.out.where.tv'],
	// The peak phase's phone voice, and its Discover sign.
	'Encore!': ['room.phases.voice.peak', 'discover.sign.peak'],
	// #5674: the `sound` lock's C-23 row and the sheet it locks.
	'Key and guide': ['host.control.sound.label', 'turn.sound.title'],
	// A starter crate's name, and the warm-up phase a crate is featured at.
	'Warm-up': ['room.crates.starter.warmup', 'room.crateEdit.warmup'],
	// A check that passed, and a song that is made.
	Ready: ['room.check.pill.ready', 'chips.tag.ready'],
	// ENC-NGYOU-002: adding screens finished, and leaving a playlist's Edit order.
	Done: ['room.addScreen.done', 'playlist.page.done'],
	// Taking a singer out of the line, and a gone song out of a playlist.
	Remove: ['line.menuRemove', 'playlist.row.removeGone'],
	// Steps of the key list, read by place.
	lower: ['turn.key.name.1', 'turn.key.name.2'],
	higher: ['turn.key.name.6', 'turn.key.name.7'],
	// Turning down a duet invite, and a recap card for a night you didn't sing.
	'Not this time': ['duet.invite.no', 'you.night.card.notThisTime'],
	// A phase that can't start yet, and the wide band's On deck answer (wait a turn).
	'Not yet': ['toast.phase.notYet', 'wide.turn.notYet'],
	// Can't make songs' mark on a song of yours, and the Your song page's title (ENC-NGNOW-005).
	'Your song': ['state.cantMake.yours', 'turn.yours.title'],
	// ENC-NGSET-006: a crate's settings page title, and the canvas's by line for a crate with no maker (ENC-NGW-006).
	Crate: ['room.crateEdit.title', 'crate.kind'],
	// ENC-NGSET-004: the TV's Next pill switch on TV and sound, and what a screen shows (the board).
	'Up next': ['room.tvSound.upNext', 'room.screen.board'],
	// ENC-NGSET-005: Forget's safe answer, and Account's group heading.
	Keep: ['room.screen.keep', 'you.account.groupKeep'],
	// ENC-NGSET-005: what a screen shows, and the song filter's name.
	Show: ['room.screen.shows', 'chips.filter.label'],
	// ENC-NGSET-011: Delete your history's in-row act, and a playlist's delete.
	Delete: ['confirm.inRow.delhistAct', 'playlist.delete.yes']
};

test('#5573: a phone string repeats under two keys only where the keys say different things', () => {
	const byValue = new Map<string, string[]>();
	const walk = (node: unknown, path: string) => {
		if (typeof node === 'string') return void byValue.set(node, [...(byValue.get(node) ?? []), path]);
		if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) walk(v, path ? `${path}.${k}` : k);
	};
	walk(t, '');
	expect(Object.fromEntries([...byValue].filter(([, keys]) => keys.length > 1))).toEqual(LOOK_ALIKES);
});

test('S-01-AT-09 (R4C-07, AR-38): no "Reconnect to", "Offline:" or "server" in guest copy', () => {
	const words: string[] = [];
	const walk = (node: unknown) => {
		if (typeof node === 'string') return void words.push(node);
		if (Array.isArray(node)) return void node.forEach(walk);
		// A sentence builder: its text with sample arguments (a number reads as a count, a place or minutes).
		if (typeof node === 'function') {
			try {
				return walk(node(...Array.from({ length: node.length }, () => 2)));
			} catch {
				return;
			}
		}
		if (node && typeof node === 'object') Object.values(node).forEach(walk);
	};
	walk(t);
	expect(words.length).toBeGreaterThan(500);
	expect(words.filter((w) => /Reconnect to|Offline:|\bserver\b/i.test(w))).toEqual([]);
});

test('AR-39 / DL-BLD-25: every wire notice key has a sentence on the phone and the TV, and nothing else does', () => {
	expect(Object.keys(t.notice).sort()).toEqual([...NOTICE_KEYS, 'phone'].sort());
	expect(Object.keys(tvCopy.tv.notice).sort()).toEqual([...NOTICE_KEYS].sort());
	for (const k of NOTICE_KEYS) {
		const args = { by: 'Sam', what: 'x', name: 'Priya' };
		expect(renderNotice(`notice.${k}`, args), k).toBeTruthy();
		expect(renderTvNotice(`notice.${k}`, args), k).toBeTruthy();
	}
	expect(renderNotice('notice.nope', { by: 'Sam' })).toBeNull();
	expect(renderTvNotice('notice.nope', { by: 'Sam' })).toBeNull();
});

// Every `what` the server sends (03 D-01, D-02, D-05, D-09, D-28), on both surfaces; a 4th entry is the TV's own wording.
const WIRE_CASES: [string, { by: string; what?: string; name?: string }, string, string?][] = [
	['notice.join', { by: 'Sam' }, 'Sam joined'],
	['notice.skipGap', { by: 'Jo', what: 'intro' }, 'Jo skipped the intro'],
	['notice.skipGap', { by: 'Jo', what: 'solo' }, 'Jo skipped the solo'],
	['notice.skipGap', { by: 'Jo', what: 'outro' }, 'Jo skipped the outro'],
	['notice.line', { by: 'Sam', what: 'move' }, 'Sam changed the order'],
	['notice.line', { by: 'Sam', what: 'remove', name: 'Priya' }, "Sam took Priya's song out"],
	['notice.line', { by: 'Sam', what: 'play-next', name: 'Priya' }, "Sam moved Priya's song up"],
	['notice.lock', { by: 'Sam', what: 'all' }, 'Sam locked everything'],
	['notice.lock', { by: 'Sam' }, 'Sam locked everything'],
	['notice.lock', { by: 'Sam', what: 'skip' }, 'Sam locked skip'],
	['notice.lock', { by: 'Sam', what: 'line' }, 'Sam locked the line'],
	['notice.lock', { by: 'Sam', what: 'settings' }, 'Sam locked turns and TV look'],
	['notice.lock', { by: 'Sam', what: 'karaoke-mode' }, 'Sam locked 1 room control'],
	['notice.phase', { by: 'Sam', what: 'warmup' }, 'Sam switched to Warm-up'],
	['notice.phase', { by: 'Sam', what: 'late' }, 'Sam switched to Late night'],
	['notice.screen', { by: 'Sam', what: 'remove', name: 'Kitchen' }, 'Sam took Kitchen out'],
	['notice.screen', { by: 'Sam', what: 'restore', name: 'Kitchen' }, 'Sam let Kitchen back in'],
	['notice.crate', { by: 'Sam', what: 'feature', name: 'Duets' }, 'Sam featured Duets'],
	['notice.crate', { by: 'Sam', what: 'unfeature' }, 'Sam stopped featuring a crate'],
	['notice.crate', { by: 'Sam', what: 'delete', name: 'Duets' }, 'Sam deleted the Duets crate'],
	['notice.open', { by: 'Sam' }, 'Room controls are open'],
	['notice.duetSolo', { by: 'Sam' }, 'Sam is singing solo'],
	['notice.duetDeclined', { by: 'Mina' }, 'Mina said not this time.', 'Mina said not this time'],
	['notice.endNight', { by: 'Alex' }, 'Alex ended the night']
];

test('AR-39: every wire `what` value renders its own sentence on the phone and the TV', () => {
	for (const [key, args, sentence, tv = sentence] of WIRE_CASES) {
		expect(renderNotice(key, args), `${key} ${args.what}`).toBe(sentence);
		expect(renderTvNotice(key, args), `tv ${key} ${args.what}`).toBe(tv);
	}
});

test('AR-39: every box warning key renders on the phone, the TV and admin', () => {
	for (const k of BOX_KEYS) {
		expect(renderBox(`box.${k}`), k).toBe(t.box[k].phone);
		expect(renderTvBox(`box.${k}`), k).toBe(tvCopy.tv.box[k]);
		expect(t.box[k].admin, k).toBeTruthy();
	}
	expect(renderBox('box.nope')).toBeNull();
	expect(renderTvBox('box.nope')).toBeNull();
});

// Memoised: AR-37a walks from every guest and TV source, and re-reading each file per walk outgrew the 5 s timeout.
const importCache = new Map<string, string[]>();

/** Relative and `$lib/` imports of a source file, resolved to repo-relative paths that exist. */
function importsOf(f: string): string[] {
	const cached = importCache.get(f);
	if (cached) return cached;
	const text = read(f);
	const out: string[] = [];
	for (const [, spec] of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
		const base = spec!.startsWith('$lib/')
			? join('src/lib', spec!.slice(5))
			: spec!.startsWith('.')
				? join(dirname(f), spec!)
				: null;
		if (!base) continue;
		const hit = [base, `${base}.ts`, `${base}/index.ts`, `${base}.svelte.ts`].find(
			(p) => existsSync(at(p)) && /\.(ts|svelte)$/.test(p)
		);
		if (hit) out.push(hit.replaceAll('\\', '/'));
	}
	importCache.set(f, out);
	return out;
}

function reaches(entry: string, target: (f: string) => boolean): boolean {
	const seen = new Set<string>();
	const stack = [entry];
	while (stack.length) {
		const f = stack.pop()!;
		if (target(f)) return true;
		if (seen.has(f)) continue;
		seen.add(f);
		stack.push(...importsOf(f));
	}
	return false;
}

test('AR-37a / GAP-A05: no guest or TV module reaches the admin catalogue, so the client chunk has no admin copy', () => {
	// en-admin.ts and the per-screen files it puts together (copy/admin/).
	const adminCopy = (f: string) => f === 'src/lib/copy/en-admin.ts' || f.startsWith('src/lib/copy/admin/');
	const entries = sources
		.map(({ f }) => f)
		.filter((f) => !/^src\/(lib|routes)\/admin\//.test(f) && !adminCopy(f) && !f.endsWith('.server.ts'))
		.filter((f) => !f.startsWith('src/lib/server/'));
	expect(entries).toContain('src/lib/copy/index.ts');
	expect(entries.filter((f) => reaches(f, adminCopy))).toEqual([]);
	// Non-vacuity: the walk follows `$lib/` and relative imports through more than one hop.
	expect(importsOf('src/lib/copy/index.ts')).toContain('src/lib/copy/en.ts');
	expect(reaches('src/lib/copy/index.ts', (f) => f === 'src/lib/copy/format.ts')).toBe(true);
	expect(importsOf('src/lib/copy/en-admin.ts')).toContain('src/lib/copy/admin/shell.ts');
	expect(reaches('src/lib/copy/index.ts', (f) => f === 'src/lib/copy/phone/room.ts')).toBe(true);
	// And no admin-only sentence was copied into the guest catalogue under another key.
	const guest = JSON.stringify(t);
	// Sentences only the admin says: the lean banner ("Can't reach the box", "Reconnecting…") is shared words now.
	const adminOnly = [admin.admin.more.key, admin.admin.sources.yt.fail, admin.admin.sources.lyrics.downLine];
	for (const s of adminOnly) expect(guest).not.toContain(s);
});

test('AR-36: ord and plural', () => {
	expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101].map(ord)).toEqual([
		'1st',
		'2nd',
		'3rd',
		'4th',
		'11th',
		'12th',
		'13th',
		'21st',
		'22nd',
		'23rd',
		'101st'
	]);
	expect(plural(1, 'song', 'songs')).toBe('1 song');
	expect(plural(0, 'song', 'songs')).toBe('0 songs');
	expect(t.join.name.here(1)).toBe('1 person here');
	expect(t.join.name.here(8, 'Theo')).toBe(`8 people here${SEP}Theo is singing`);
	expect(t.nowbar.inLine(3, 2)).toBe(`You're 3rd${SEP}in 2 songs`);
	expect(t.nowbar.inLine(2, 1)).toBe(`You're 2nd${SEP}in 1 song`);
});

test('#4565: a song with no artist leaves no dangling comma or dot', () => {
	expect(t.song.add.label('Africa', 'Toto')).toBe('Add Africa, Toto');
	expect(t.song.add.label('Africa', '')).toBe('Add Africa');
	expect(t.song.add.mineLabel('Africa', '')).toBe('Africa is in your songs');
	expect(t.song.sheetLabel('Africa', '')).toBe('Africa');
	expect(admin.admin.banned.banLabel('Africa', '')).toBe('Ban Africa');
	expect(t.surprise.meta('', 1982)).toBe('1982');
	expect(t.drawer.byline('Priya', '')).toBe('Priya');
});
