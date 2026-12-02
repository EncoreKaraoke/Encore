// The phone's "Behind the lyrics" choices (proposal 31): today's styles folded into four. docs/FRONTEND.md#behind-the-lyrics
import { getTvBackgroundStyle, TV_BACKGROUND_STYLES, type TvBackgroundStyle } from '$lib/contract';

/** In order. Music video and Your pictures join when proposal 31's PRs 2 and 4 make them work. */
export const BACKDROP_CHOICES = TV_BACKGROUND_STYLES.filter((s) => s.id === 'off' || s.id === 'song');

/** Song colours' "Or one colour": the song's own, then the three fixed stages a room could pick before. */
export const SONG_COLOUR_SOURCES = [
	{ id: 'song', label: "The song's" },
	...TV_BACKGROUND_STYLES.filter((s) => s.id === 'gradient' || s.id === 'singer' || s.id === 'solid')
];

/** The choice a stored style shows under: a fixed colour is still Song colours. */
export function backdropChoice(style: TvBackgroundStyle): (typeof TV_BACKGROUND_STYLES)[number] {
	return getTvBackgroundStyle(SONG_COLOUR_SOURCES.some((s) => s.id === style) ? 'song' : style)!;
}
