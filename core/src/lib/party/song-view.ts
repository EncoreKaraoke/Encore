// One view of a song for every screen (#3964): its own colour from the wire (#3960) and one tag rule, whatever list or
// place it sits in, so the TV and the phone in the singer's hand draw it the same.
// The tags' own copy, not `$lib/copy`: the party store builds this view, and /tv imports the store.
import { enSongTags } from '$lib/copy/en-song-tags';
import type { Song } from '$lib/contract';
import type { SongView, TagView } from './types';

/** C2's tags for a song: why it can't be sung at once, then Duet, then "Sung 6× here" from 3 (app.js `tagsFor`; a row
 *  shows up to two, a tile one). */
export function tagsOf(s: Pick<Song, 'state' | 'duet' | 'sung' | 'makeMin'>): TagView[] {
	const tag = enSongTags;
	const out: TagView[] = [];
	// #5160: a clock tag with the box's own make time, short enough for 320 × 130 % as it is.
	if (s.state === 'prep')
		out.push({ label: tag.prep(s.makeMin), variant: 'warn', icon: 'clock', spoken: tag.prepLabel(s.makeMin) });
	else if (s.state === 'cant') out.push({ label: tag.cant, variant: 'no', icon: 'alert', short: tag.cantShort });
	else if (s.state === 'held') out.push({ label: tag.held, variant: 'info', icon: 'pause' });
	if (s.duet) out.push({ label: tag.duet, variant: 'neutral', icon: 'duet' });
	if ((s.sung ?? 0) > 2) out.push({ label: tag.sung(s.sung!), variant: 'neutral', short: tag.sungShort(s.sung!) });
	return out;
}

export const songViewOf = (s: Song): SongView => ({
	id: s.id,
	title: s.title,
	artist: s.artist,
	...(s.year !== undefined ? { year: s.year } : {}),
	durationSec: s.durationSec,
	state: s.state,
	duet: s.duet,
	signColour: s.signColour,
	tags: tagsOf(s),
	...(s.art ? { art: s.art } : {}),
	...(s.makeMin ? { makeMin: s.makeMin } : {})
});
