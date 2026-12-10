// C2's song tags (01 §8.1), defined here once and used as `en.song.tag` (en.ts). Its own module so the party store's
// song view (party/song-view.ts), which /tv reaches through TvApp, imports these few lines rather than the whole
// phone catalogue (the tv-bundle denylist).
export const enSongTags = {
	prep: '2 min to get ready',
	prepLabel: 'Takes about 2 minutes to get ready',
	cant: "Can't make tonight",
	held: 'On hold',
	duet: 'Duet',
	sung: (n: number) => `Sung ${n}× here`,
	// A song row too narrow for the full tag (320 × 130 %) shows these; the full one is still what's read.
	sungShort: (n: number) => `Sung ${n}×`,
	prepShort: '2 min',
	cantShort: "Can't tonight"
};
