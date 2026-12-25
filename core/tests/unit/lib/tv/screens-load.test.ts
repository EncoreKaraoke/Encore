// #4289: T-04's stage loads with an import() of its own, apart from the other lazy screens (#3799). Each screen waits
// for its own chunk only: the stage in draws no other lazy screen, and the other screens in draw no stage.
import '../party/svelte-module';
import { expect, mock, test } from 'bun:test';
import type * as Load from '$lib/tv/screens-load.svelte';

void mock.module('$lib/tv/lazy-stage', () => ({ T04Stage: 'stage' }));
void mock.module('$lib/tv/lazy-screens', () => ({ IntroColumn: 'intro' }));

test('each lazy screen draws once its own chunk is in, and a screen in the route needs none', async () => {
	// A module of its own each run: its loaders keep what they loaded, so under --rerun-each a shared copy starts with
	// both chunks in. Bun runs a mock's factory once, so the chunks show as `screens`, not as factory calls.
	const at = `$lib/tv/screens-load.svelte?run=${crypto.randomUUID()}`;
	const { isIn, loadScreen, screens } = (await import(at)) as typeof Load;
	expect([isIn('T-02'), isIn(null), isIn('T-03'), isIn('T-04')]).toEqual([true, true, false, false]);
	expect(await loadScreen('T-02')).toBe(true);
	expect({ ...screens }).toEqual({ in: null, stage: null });

	// A boot mid-song waits for the stage alone.
	expect(await loadScreen('T-04')).toBe(true);
	expect({ ...screens }).toEqual({ in: null, stage: expect.objectContaining({ T04Stage: 'stage' }) });
	expect([isIn('T-04'), isIn('T-03'), isIn('T-16')]).toEqual([true, false, false]);

	expect(await loadScreen('T-03')).toBe(true);
	expect(screens.in).toEqual(expect.objectContaining({ IntroColumn: 'intro' }));
	expect([isIn('T-03'), isIn('T-16'), isIn('T-04')]).toEqual([true, true, true]);
});
