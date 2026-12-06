import { expect, test } from 'bun:test';
import type { Media } from '$lib/contract';
import { RoomLink } from '$lib/stores/room';

/*
 * The UI sweep's quick wins that have no cheap browser seam (encore sweeps, ui.md UI-11/13). UI-05/06/07 are
 * measured in tests/playwright/specs/probe/ui-sweep-quick-wins.spec.ts and UI-03 in the join tests. UI-13 stays
 * a source scan, as in failure-notice-scope.test.ts: which component registers a sink is wiring, not output. UI-13's
 * error sink went with the old phone layout (#2177).
 */

test('UI-11: a message about a song names it as the TV does, not by its raw upload title', () => {
	const link = new RoomLink();
	link.mediaCatalog = new Map([
		[
			'm1',
			{
				id: 'm1',
				title: 'Mr. Brightside (Official Video)',
				artist: 'TheKillersVEVO',
				titleCanonical: 'Mr. Brightside',
				artistCanonical: 'The Killers'
			} as Media
		],
		[
			'm2',
			{
				id: 'm2',
				title: 'raw upload',
				artist: 'SomeChannel',
				titleCanonical: null,
				artistCanonical: null
			} as unknown as Media
		]
	]);
	expect(link.titleOf('m1')).toBe('Mr. Brightside — The Killers');
	// No canonical artist means no artist, never the uploader.
	expect(link.titleOf('m2')).toBe('raw upload');
});
