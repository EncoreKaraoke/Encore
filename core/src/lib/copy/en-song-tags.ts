// C2's song tags (01 §8.1), defined here once and used as `en.song.tag` (en.ts). Its own module so the party store's
// song view (party/song-view.ts), which /tv reaches through TvApp, imports these few lines rather than the whole
// phone catalogue (the tv-bundle denylist).
export const enSongTags = {
	// #5160: the box's own make time (`Song.makeMin`), or no number while it can't tell.
	prep: (min?: number) => (min ? `${min} min` : 'To make'),
	prepLabel: (min?: number) => (min ? `Takes about ${min} min to get ready` : 'Gets made first'),
	cant: "Can't make tonight",
	held: 'On hold',
	duet: 'Duet',
	sung: (n: number) => `Sung ${n}× here`,
	// A song row too narrow for the full tag (320 × 130 %) shows these; the full one is still what's read.
	sungShort: (n: number) => `Sung ${n}×`,
	cantShort: "Can't tonight"
};
