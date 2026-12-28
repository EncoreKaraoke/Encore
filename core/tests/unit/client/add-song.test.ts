// #3842: every Add on the phone is AddSong (songs/add.svelte.ts), and its toast is addMessage's. A held song says it
// is held from every entry point, not "Getting it ready" or "later".
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { t } from '$lib/copy';
import { addMessage } from '$lib/client/songs/add-message';
import { repoRoot } from '$test';

const at = { started: false, first: true };
const placed = { status: 'queued', place: 3, etaMin: 9 } as const;
const heldTurn = { status: 'held', place: 3, etaMin: 9 } as const;

// Each caller, and the song it hands AddSong.add: a screen's row or card carries the store's live state, while
// The line's grabs pass 'ready' and the server holds the new turn.
const callers = [
	{ name: 'Discover', file: 'src/lib/client/discover/Discover.svelte', state: 'held', turn: placed },
	{ name: 'Search', file: 'src/lib/client/search/Search.svelte', state: 'held', turn: placed },
	{ name: 'See all (G-07)', file: 'src/lib/client/discover/SeeAll.svelte', state: 'held', turn: placed },
	{ name: 'Crate (G-08)', file: 'src/lib/client/crate/Crate.svelte', state: 'held', turn: placed },
	{ name: 'Playlist', file: 'src/lib/client/playlists/PlaylistPage.svelte', state: 'held', turn: placed },
	// The sheet and the phone's Song page share SongModel's AddSong.
	{ name: 'Song sheet (G-10)', file: 'src/lib/client/song/model.svelte.ts', state: 'held', turn: placed },
	// The sheet and the canvas's pick in place share SurprisePicker's AddSong.
	{ name: 'Surprise me', file: 'src/lib/client/surprise/picker.svelte.ts', state: 'held', turn: placed },
	{ name: "The line's grabs", file: 'src/lib/client/drawer/PartyLine.svelte', state: 'ready', turn: heldTurn }
] as const;

describe('the held toast from each entry point', () => {
	for (const c of callers)
		test(`${c.name} adds through AddSong, and a held song's toast says it is held`, () => {
			const src = readFileSync(join(repoRoot, c.file), 'utf8');
			expect(src).toContain("import { AddSong } from '$lib/client/songs/add.svelte'");
			expect(src).toMatch(/new AddSong\(\)/);
			expect(addMessage({ title: 'Valerie', state: c.state }, c.turn, at)).toBe(t.toast.add.held('Valerie'));
		});
});

test("the ack's other toasts: started, prep, placed, later", () => {
	const song = { title: 'Valerie', state: 'ready' } as const;
	expect(addMessage(song, placed, { started: true, first: true })).toBe('');
	expect(addMessage({ ...song, state: 'prep' }, placed, at)).toBe('Added. Getting Valerie ready.');
	// #5160: the box's own figure, when it has one.
	const seven = addMessage({ ...song, state: 'prep' }, { ...placed, readyMin: 7 }, at);
	expect(seven).toBe(t.toast.add.prep('Valerie', 7));
	expect(seven).toContain('about 7 min');
	expect(addMessage(song, placed, at)).toBe(t.toast.add.placed('Valerie', 3, 9));
	expect(addMessage(song, placed, { started: false, first: false })).toBe(t.toast.add.later('Valerie'));
	expect(addMessage(song, undefined, at)).toBe(t.toast.add.later('Valerie'));
});

test('no phone code but AddSong sends a plain line.add (a duet ask is its own op)', () => {
	const files: string[] = [];
	const walk = (dir: string) => {
		for (const name of readdirSync(dir)) {
			const p = join(dir, name);
			if (statSync(p).isDirectory()) walk(p);
			else if (/\.(svelte|ts)$/.test(name)) files.push(p);
		}
	};
	walk(join(repoRoot, 'src/lib/client'));
	walk(join(repoRoot, 'src/routes'));
	const senders = files
		.filter((p) => /op: 'line\.add'/.test(readFileSync(p, 'utf8')))
		.map((p) => relative(repoRoot, p))
		.sort();
	// The duet ask is G-28's, shared by its sheet and its pushed page (ENC-NGSR-004).
	expect(senders).toEqual(['src/lib/client/duet/duet-state.svelte.ts', 'src/lib/client/songs/add.svelte.ts']);
});
