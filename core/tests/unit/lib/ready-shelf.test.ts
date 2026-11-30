import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';

/*
 * guard: Songs' Ready shelf (once /library, #1475) — its arms stay ordered, its zero-state clears what hides the
 * rows, and its refinements stay collapsed. `bun test` has no layout and mounts no components (see bunfig.toml), so
 * what is asserted is the WIRING and the STRINGS in the source.
 */

const shelf = readFileSync(at('src/lib/components/LibraryShelf.svelte'), 'utf8');
const home = readFileSync(at('src/routes/(phone)/+page.svelte'), 'utf8');

/** The body of a top-level `function <name>() { … }` in the shelf's `<script>`, brace-matched. */
function fn(name: string): string {
	const start = shelf.indexOf(`function ${name}() {`);
	expect(start).toBeGreaterThan(-1);
	let depth = 0;
	for (let i = shelf.indexOf('{', start); i < shelf.length; i++) {
		if (shelf[i] === '{') depth++;
		else if (shelf[i] === '}' && --depth === 0) return shelf.slice(start, i + 1);
	}
	throw new Error(`unbalanced braces in ${name}()`);
}

test('Songs shows the shelf under Ready with an empty box, loaded on its first show', () => {
	expect(home).toContain("{#if idle && shelf === 'ready'}");
	// The chips wait for the room's verdict, so the Ready only badge never moves them (p22-phone-connection at 320).
	expect(home).toContain('const idle = $derived(!searchActive && verdictKnown);');
	// No pending block: a placeholder on every open was a flash (CLAIM 12), and the shelf holds its own past the grace.
	expect(home).toContain("import('$lib/components/LibraryShelf.svelte'), isHostPhone()]");
	expect(home).toContain('{#await shelfParts() then [{ default: Shelf }, host]}');
	expect(shelf).toContain('{#if slow}<SkeletonRows');
	// And /library lands there.
	expect(readFileSync(at('src/routes/(phone)/library/+server.ts'), 'utf8')).toContain("redirect(307, '/')");
});

test('the filtered-to-nothing control clears the facets, the only thing that can hide rows now', () => {
	const clearFilters = fn('clearFilters');
	expect(clearFilters).toContain('pickedArtist = null');
	expect(clearFilters).toContain('pickedTag = null');
	expect(shelf).toContain('onclick={clearFilters}');
	expect(shelf).toContain('<Empty.Description>Nothing here matches.</Empty.Description>');
});

test('a failed fetch is checked BEFORE the empty-library arm, and keeps existing rows', () => {
	const failed = shelf.indexOf('{:else if libraryFailed && library.length === 0}');
	const empty = shelf.indexOf('{:else if library.length === 0}');
	expect(failed).toBeGreaterThan(-1);
	expect(empty).toBeGreaterThan(-1);
	// Ordered, because these are `{:else if}` arms: below the empty arm it would be unreachable.
	expect(failed).toBeLessThan(empty);
	// The skeleton still wins over both, so a request in flight is never an error.
	expect(shelf.indexOf('{#if !libraryLoaded}')).toBeLessThan(failed);
	// `library.length === 0` is load-bearing: a failed refresh must not replace a working shelf with an apology.
	expect(shelf).not.toContain('{:else if libraryFailed}');

	const arm = shelf.slice(failed, empty);
	expect(arm).toContain("Couldn't reach the server — your library didn't load.");
	expect(arm).toContain('void room.refreshLibrary()');
	expect(arm).toContain('Try again');
	expect(arm).not.toContain('Empty.Title');
	expect(home).toContain("Couldn't reach the server — your search didn't run.");

	// And the arrival repair, which is what makes a later return to Songs recover a blip that happened at join.
	expect(shelf).toContain('if (room.libraryFailed) void room.refreshLibrary();');
	expect(shelf).toContain('libraryFailed = room.libraryFailed;');
});

test('the refinements stay collapsed by default at every width', () => {
	// Twelve artist chips and twelve tag chips open would push the first song row under the dock.
	expect(shelf).toMatch(/let panelOpen = \$state\(false\);/);
	expect(readFileSync(at('src/lib/library-browse.ts'), 'utf8')).toContain('FACET_CHIP_LIMIT = 12;');
});
