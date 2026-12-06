import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';

/*
 * guard: the slider a player command moves stays CONTROLLED. The `.command(` scan this file also held went with the
 * old room store and its send (#2177): the new client's ops are acked or refused, never silently dropped.
 */

test('FieldSlider can be CONTROLLED, so a refused write cannot leave the thumb out there', () => {
	/* bits-ui keeps its own copy of `value` and reads every thumb position, the filled range and `aria-valuenow` out
	   of it. A `bind:` cannot travel through a spread, which is why FieldSlider declares `value` rather than let it
	   ride `...rest`. (The guide slider this was first pinned on, GuidingTrack, went with the old gallery.) */
	const fieldSlider = readFileSync(at('src/lib/ui/FieldSlider.svelte'), 'utf8');
	expect(fieldSlider).toContain('value = $bindable()');
	expect(fieldSlider).toContain('bind:value={value as never}');
});
