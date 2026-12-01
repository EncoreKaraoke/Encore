// THIS MUST STAY ITS OWN LEAF MODULE, importing nothing but the registry helper. `TvBackgroundStyle` is
// referenced from both sides of a layer boundary — `PlaybackState` in types.ts carries a per-song override
// and `RoomSettings` in settings.ts the room default — so holding the registry in settings.ts makes types.ts
// import UP and closes a real cycle. Its sibling registries (`TV_VISUALIZERS`) stay in settings.ts, because
// nothing in the base layer references them.

import { makeRegistry } from '../core/registry';

/**
 * For a processed song this is the ENTIRE visual field: a separated instrumental has no video track, so it
 * sits directly behind the lyric reel. ONE axis, not two — these do not compose, since "one colour" and
 * "the singer's colour" answer the same question and a second axis would manufacture invalid combinations.
 * The phone offers the first four (proposal 31); the last three are Song colours' "Or one colour".
 */
export const TV_BACKGROUND_STYLES = [
	{ id: 'off', label: 'Black', note: 'Plain black behind the song. What the TV has always done.' },
	{ id: 'song', label: 'Song colours', note: "Colours from the song's picture, swelling with its beat." },
	// shortcut: video and pictures draw Song colours until proposal 31's PRs 2 and 4 build them; the phone hides both.
	{ id: 'video', label: 'Music video', note: "The song's video, dimmed and silent." },
	{ id: 'pictures', label: 'Your pictures', note: 'Photos or clips the host adds.' },
	{
		id: 'gradient',
		label: 'Room glow',
		note: 'The same glow the join and lobby screens use, kept up while a song plays.'
	},
	{
		id: 'singer',
		label: "Singer's colour",
		note: 'The stage takes the colour of whoever is up, and changes with each turn.'
	},
	{ id: 'solid', label: 'One colour', note: 'A single colour you pick below. Stays put all night.' }
] as const;

export type TvBackgroundStyle = (typeof TV_BACKGROUND_STYLES)[number]['id'];

const tvBackgroundRegistry = makeRegistry(TV_BACKGROUND_STYLES);

/** @knipignore The registry's `get` half, shipped with its registry rather than when a caller appears;
 *  pinned as public surface by `tests/unit/contract/barrel-surface.test.ts`. */
export function getTvBackgroundStyle(id: string): (typeof TV_BACKGROUND_STYLES)[number] | undefined {
	return tvBackgroundRegistry.get(id);
}

export function isTvBackgroundStyle(v: unknown): v is TvBackgroundStyle {
	return tvBackgroundRegistry.isValid(v);
}
