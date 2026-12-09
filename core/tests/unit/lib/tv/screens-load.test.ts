// #4289: T-04's stage loads with an import() of its own, apart from the other lazy screens (#3799). Each screen waits
// for its own chunk only: the stage in draws no other lazy screen, and the other screens in draw no stage.
import '../party/svelte-module';
import { expect, mock, test } from 'bun:test';

const imported: string[] = [];
void mock.module('$lib/tv/lazy-stage', () => (imported.push('stage'), { T04Stage: 'stage' }));
void mock.module('$lib/tv/lazy-screens', () => (imported.push('screens'), { T03Intro: 'intro' }));
const { isIn, loadScreen, screens } = await import('$lib/tv/screens-load.svelte');

test('each lazy screen draws once its own chunk is in, and a screen in the route needs none', async () => {
	expect([isIn('T-02'), isIn(null), isIn('T-03'), isIn('T-04')]).toEqual([true, true, false, false]);
	expect(await loadScreen('T-02')).toBe(true);
	expect(imported).toEqual([]);

	// A boot mid-song waits for the stage alone.
	expect(await loadScreen('T-04')).toBe(true);
	expect(imported).toEqual(['stage']);
	expect(screens.in).toBeNull();
	expect([isIn('T-04'), isIn('T-03'), isIn('T-16')]).toEqual([true, false, false]);

	expect(await loadScreen('T-03')).toBe(true);
	expect(imported).toEqual(['stage', 'screens']);
	expect([isIn('T-03'), isIn('T-16'), isIn('T-04')]).toEqual([true, true, true]);
});
