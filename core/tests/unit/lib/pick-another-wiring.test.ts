import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';

/*
 * guard: the WIRING of "Pick another, keep your spot" left on the old pages — the op itself is tested in
 * replace-media-keeps-the-spot.test.ts. Source scans, because the component-mount harness is gone (bunfig.toml records
 * why). The old home's replace mode went with G-05's switch, and the old Queue tab's dead cards with `/queue`; the new
 * screens swap through G-21 (`songs/swap.svelte.ts`).
 */

const roomStore = readFileSync(at('src/lib/stores/room.ts'), 'utf8');
const layout = readFileSync(at('src/routes/(phone)/+layout.svelte'), 'utf8');

test("the dead song's notice carries an id, so a second one replaces it", () => {
	expect(roomStore).toMatch(/— try again\.`,\s*'error',\s*failureNoticeId\(mediaId\)\s*\);/);
	expect(layout).toContain('toast.error(message, { duration: 4000, id });');
});

test('a disabled LINK Button looks and acts disabled, as a disabled <button> does (Pick another in the hold)', () => {
	const button = readFileSync(at('src/lib/components/ui/button/button.svelte'), 'utf8');
	// `disabled:` matches a real <button> only; the link is disabled by `aria-disabled` and a dropped href.
	expect(button).toContain(
		'[&:is(a)[aria-disabled=true]]:pointer-events-none [&:is(a)[aria-disabled=true]]:opacity-50'
	);
	expect(button).toContain('aria-disabled={disabled}');
	// Never a bare `aria-disabled:`: a grip is a <button> that sets it while staying live.
	expect(button).not.toMatch(/(^|\s)aria-disabled:opacity/);
});
