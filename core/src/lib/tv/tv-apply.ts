// SHARED §8.1 (D-21, D-47): a TV screen's `tv.*` deltas written into its snapshot, each writing only the fields it
// carries (AR-14). In place, so a `$state` snapshot re-renders only what moved. The server's `diffTv` is its inverse:
// applying `diffTv(prev, next)` to `prev` gives `next` (tv-diff.test.ts).
import type { Delta, TvDelta, TvSnapshot } from '$lib/contract';

export function applyTvDelta(s: TvSnapshot, d: Delta): void {
	switch (d.type) {
		case 'tv.patch': {
			Object.assign(s, d.patch);
			const bag = s as unknown as Record<string, unknown>;
			for (const k of d.drop ?? []) delete bag[k];
			return;
		}
		case 'tv.line':
			s.line = d.line;
			s.nextUp = d.nextUp;
			return;
		case 'tv.here':
			s.here = d.here;
			return;
		case 'tv.now':
			s.now = d.now;
			return;
		case 'tv.notice':
			s.notices = d.notices;
			return;
		// D-06: the song's cheers, whole; nobody cheering is no part at all, as the snapshot has it.
		case 'cheers': {
			// A TV's channel carries the TV's own `cheers`, with each burst's `by` (#4308).
			const { type: _type, ...cheers } = d as Extract<TvDelta, { type: 'cheers' }>;
			if (cheers.people || cheers.recent.length) s.cheers = cheers;
			else delete s.cheers;
			return;
		}
		// D-47: a scene and its payload move together.
		case 'tv.scene':
			s.scene = d.scene;
			s.scenePayload = d.payload;
			return;
		case 'tv.ideas':
			if (d.ideas) s.ideas = d.ideas;
			if (d.ticker) s.ticker = d.ticker;
			// A featured crate that went away is null.
			if (d.featuredCrate === null) delete s.featuredCrate;
			else if (d.featuredCrate) s.featuredCrate = d.featuredCrate;
			return;
		// This screen's own state, whole (D-47). A phone's `tv.status` is the room's seat instead, and has no `screen`.
		case 'tv.status':
			if ('screen' in d) s.screen = d.screen;
			return;
		// The TV look is the room's (D-44); on this channel `room.patch` carries only it.
		case 'room.patch':
			if ('settings' in d.patch && d.patch.settings) s.room.settings = d.patch.settings;
			return;
		// D-48: the screen's effective extras, whole; the TV never reads the catalogue or `enabled` (AR-47).
		case 'tv.extras':
			s.extras = d.extras;
			return;
		// Anything else is the phone channel's, and moves nothing on a TV screen.
	}
}
