// shim: legacy-adapter. The old /tv page's background from D-44's `tvBehind`.
import { test, expect } from 'bun:test';
import { DEFAULT_STAGE_COLOR } from '$lib/contract';
import { legacyBackdrop } from '$lib/ws/legacy-tv';

test('the beat is the old Black, one a still stage colour, viz Song colours glow', () => {
	expect(legacyBackdrop('beat')).toEqual({ style: 'off', color: DEFAULT_STAGE_COLOR, dim: 0, visualizer: 'glow' });
	expect(legacyBackdrop('one')).toMatchObject({ style: 'solid', color: DEFAULT_STAGE_COLOR });
	expect(legacyBackdrop('viz')).toMatchObject({ style: 'song', visualizer: 'glow' });
});
