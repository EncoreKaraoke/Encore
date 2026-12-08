import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';

/*
 * guard: the WIRING of "Pick another, keep your spot" left on the old pages — the op itself is tested in
 * replace-media-keeps-the-spot.test.ts. Source scans, because the component-mount harness is gone (bunfig.toml records
 * why). The old home's replace mode went with G-05's switch, and the old Queue tab's dead cards with `/queue`; the new
 * screens swap through G-21 (`songs/swap.svelte.ts`). The old room store's dead-song notice went with the old wire
 * (#2177).
 */

test('a disabled LINK Button looks and acts disabled, as a disabled <button> does (Pick another in the hold)', () => {
	const button = readFileSync(at('src/lib/components/ui/button/button.svelte'), 'utf8');
	// The link is disabled by `aria-disabled` and a dropped href; the C8 inert look keys off `aria-disabled`, which the
	// <button> sets beside `disabled`, so both read alike.
	expect(button).toContain('[&:is(a)[aria-disabled=true]]:pointer-events-none');
	expect(button).toContain('aria-disabled:text-text-dim');
	expect(button).toContain('aria-disabled={disabled}');
	// `off`: disabled, or dimmed by the connection (lean P3).
	expect(button).toContain('aria-disabled={off || undefined}');
});
