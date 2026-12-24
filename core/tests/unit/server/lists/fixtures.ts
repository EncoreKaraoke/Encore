// #6103's provider replies, by URL path, for tests that never reach the network. Deezer's and ListenBrainz's
// sitewide chart are trimmed from real replies to the fields the adapters read: no user, editor, preview or
// checksum field is kept. Deezer's genre list and ListenBrainz's LB Radio reply are built from their documented
// shapes; Last.fm's are built from its API docs (https://www.last.fm/api/show/tag.getTopTracks), as no key was used.
// Every name here is a public artist or track.

export const DEEZER: Record<string, unknown> = {
	'/chart/0/playlists': {
		data: [
			{
				id: 8454338222,
				title: 'Christmas Hits',
				nb_tracks: 50,
				link: 'https://www.deezer.com/playlist/8454338222',
				picture_medium:
					'https://cdn-images.dzcdn.net/images/playlist/d2ea6cd34136caa84a0f95f5ab4a85e0/250x250-000000-80-0-0.jpg'
			},
			{
				id: 3773404202,
				title: 'Christmas Classics',
				nb_tracks: 100,
				link: 'https://www.deezer.com/playlist/3773404202',
				picture_medium:
					'https://cdn-images.dzcdn.net/images/playlist/6fd8da18439146b38a344fa90f57462e/250x250-000000-80-0-0.jpg'
			}
		]
	},
	'/genre': {
		data: [
			{ id: 0, name: 'All' },
			{ id: 132, name: 'Pop' },
			{ id: 16, name: 'Asian Music' }
		]
	},
	'/genre/0': { id: 0, name: 'All' },
	'/chart/0/tracks': {
		data: [
			{
				id: 3540344801,
				title: 'GO!',
				duration: 170,
				link: 'https://www.deezer.com/track/3540344801',
				artist: { name: 'CORTIS' }
			},
			{
				id: 3412534581,
				title: 'Golden',
				duration: 192,
				link: 'https://www.deezer.com/track/3412534581',
				artist: { name: 'HUNTR/X' }
			},
			// A row with no artist is not a track.
			{ id: 1, title: 'Untitled', duration: 100, link: 'https://www.deezer.com/track/1' }
		]
	},
	'/playlist/8454338222': {
		id: 8454338222,
		title: 'Christmas Hits',
		link: 'https://www.deezer.com/playlist/8454338222',
		tracks: {
			data: [
				{
					title: 'Golden',
					duration: 192,
					isrc: 'QZTB92500001',
					link: 'https://www.deezer.com/track/3412534581',
					artist: { name: 'HUNTR/X' }
				}
			]
		}
	},
	// Deezer answers a bad id with a 200 and an error body.
	'/playlist/1': { error: { type: 'DataException', message: 'no data', code: 800 } }
};

export const LISTENBRAINZ: Record<string, unknown> = {
	'/1/stats/sitewide/recordings': {
		payload: {
			range: 'week',
			recordings: [
				{ artist_name: 'BTS', recording_mbid: '6f33dc05-cdc0-4a2f-8039-e8fed082eec6', track_name: 'SWIM' },
				{
					artist_name: 'CODE KUNST, Jung Kook',
					recording_mbid: null,
					track_name: 'Love is Blind (Feat. Jung Kook of BTS)'
				}
			]
		}
	},
	'/1/explore/lb-radio': {
		payload: {
			jspf: {
				playlist: {
					track: [
						{
							title: 'Dynamite',
							creator: 'BTS',
							duration: 199_000,
							identifier: ['https://musicbrainz.org/recording/0b2b9c1e-0a8e-4a0c-8e4b-1b2c3d4e5f60']
						},
						{ title: 'Gee', creator: "Girls' Generation", identifier: 'https://musicbrainz.org/recording/not-an-mbid' }
					]
				}
			}
		}
	}
};

const fmTrack = (name: string, artist: string, duration: string, mbid = '') => ({
	name,
	duration,
	mbid,
	url: `https://www.last.fm/music/${encodeURIComponent(artist)}/_/${encodeURIComponent(name)}`,
	artist: { name: artist, mbid: '', url: `https://www.last.fm/music/${encodeURIComponent(artist)}` },
	image: [{ '#text': 'https://lastfm.freetls.fastly.net/i/u/34s/x.png', size: 'small' }]
});

/** Last.fm by `method`: one reply shape per method, as its docs give them. */
export const LASTFM: Record<string, unknown> = {
	'tag.gettoptracks': {
		tracks: {
			track: [fmTrack('Plastic Love', 'Mariya Takeuchi', '293'), fmTrack('Stay with Me', 'Miki Matsubara', '0')]
		}
	},
	'geo.gettoptracks': {
		tracks: { track: [fmTrack('Idol', 'YOASOBI', '213', 'a5b0c1d2-0000-4000-8000-000000000001')] }
	},
	'chart.gettoptracks': { tracks: { track: [fmTrack('Golden', 'HUNTR/X', '192')] } }
};
