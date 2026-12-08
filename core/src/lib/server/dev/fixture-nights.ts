// G-33 / G-34 (#2960): a fixture room's kept nights, the prototype's own (client/data.js `nights`, their songs from
// shared/party.js). Only the fixture door (fixture-route.ts, a fixture build's module alone) answers with these, and
// only for its own loopback traffic while a room is served; every other request reads the database as before.
import type { MeNights, NightRecap, NightSummary, TonightRecap } from '$lib/contract/nights';
import type { Song } from '$lib/contract/state';
import type { FixtureSnapshot } from './fixtures';

const song = (id: string, title: string, artist: string, year: number, durationSec: number, duet = false): Song => ({
	id,
	title,
	artist,
	year,
	durationSec,
	state: 'ready',
	duet,
	hasGuide: false
});

/** With party.js's sign colour, as the prototype draws the art; the wire Song has none until D-36 (the store's
 *  SongRow reads it the same way). */
const lit = (s: Song, signColour: 'pink' | 'cyan' | 'orange' | 'lilac'): Song => Object.assign(s, { signColour });

const SONGS = {
	valerie: lit(song('valerie', 'Valerie', 'Amy Winehouse', 2007, 233), 'orange'),
	africa: lit(song('africa', 'Africa', 'Toto', 1982, 295), 'pink'),
	islands: lit(song('islands', 'Islands in the Stream', 'Dolly Parton & Kenny Rogers', 1983, 250, true), 'orange'),
	torn: lit(song('torn', 'Torn', 'Natalie Imbruglia', 1997, 245), 'orange'),
	'back-to-black': lit(song('back-to-black', 'Back to Black', 'Amy Winehouse', 2006, 241), 'lilac'),
	'dont-go': lit(song('dont-go', "Don't Go Breaking My Heart", 'Elton John & Kiki Dee', 1976, 273, true), 'pink')
} satisfies Record<string, Song>;
type SongId = keyof typeof SONGS;

interface FixtureNight {
	id: string;
	date: string;
	place: string;
	songs: SongId[];
	cheers: number;
	with: { singerId: string; firstName: string } | null;
	top: string;
	singers: number;
	best: SongId;
}

/** Newest first, as the route answers. */
const NIGHTS: readonly FixtureNight[] = [
	{
		id: 'n-oct',
		date: 'Sat 14 Nov',
		place: 'Alex’s living room',
		songs: ['valerie', 'africa', 'islands'],
		cheers: 42,
		with: { singerId: 'priya', firstName: 'Priya' },
		top: 'Mr Brightside',
		singers: 9,
		best: 'africa'
	},
	{
		id: 'n-sep',
		date: 'Fri 9 Oct',
		place: 'Jo’s flat',
		songs: ['torn', 'back-to-black'],
		cheers: 27,
		with: null,
		top: 'Dancing Queen',
		singers: 6,
		best: 'torn'
	},
	{
		id: 'n-aug',
		date: 'Sat 22 Aug',
		place: 'Alex’s living room',
		songs: ['dont-go'],
		cheers: 18,
		with: { singerId: 'theo', firstName: 'Theo' },
		top: 'Wonderwall',
		singers: 11,
		best: 'dont-go'
	}
];

/** The kept nights; `none` (G-33's No nights), the history deleted with the switch still on. */
export function fixtureMeNights(none = false): MeNights {
	if (none) return { keep: true, count: 0, nights: [] };
	const nights: NightSummary[] = NIGHTS.map((n) => ({
		id: n.id,
		date: n.date,
		place: n.place,
		songCount: n.songs.length,
		cheers: n.cheers,
		cheersUnit: 'people',
		bestSongId: n.best,
		bestSong: SONGS[n.best]
	}));
	return { keep: true, count: nights.length, nights };
}

/** One night's recap, or null for an id that isn't one of them (the route's 404). */
export function fixtureNightRecap(id: string): NightRecap | null {
	const n = NIGHTS.find((x) => x.id === id);
	if (!n) return null;
	return {
		id: n.id,
		date: n.date,
		place: n.place,
		songs: n.songs.map((s) => SONGS[s]),
		cheers: n.cheers,
		cheersUnit: 'people',
		bestSongId: n.best,
		...(n.with && { with: n.with }),
		top: n.top,
		singers: n.singers
	};
}

/** G-34 Tonight for the served room: its own recap and `me`'s songs, the same D-17 pass the moment made, oldest first
 *  as the route sends them (`me.tonight` is newest first). */
export function fixtureTonight(s: Pick<FixtureSnapshot, 'recap' | 'me'>): TonightRecap {
	return { room: s.recap, mine: [...(s.me?.tonight ?? [])].reverse() };
}

/** The three reads this answers: the list, tonight, and one night by id. `keep` and every write go to the routes. */
const NIGHT_PATH = /^\/api\/me\/nights(?:\/([^/]+))?$/;

export function fixtureNightsPath(pathname: string): { list: true } | { tonight: true } | { id: string } | null {
	const m = NIGHT_PATH.exec(pathname);
	if (!m) return null;
	if (m[1] === undefined) return { list: true };
	if (m[1] === 'tonight') return { tonight: true };
	if (m[1] === 'keep') return null;
	// A malformed escape is just an id that isn't one of these (a 404), never a thrown error.
	try {
		return { id: decodeURIComponent(m[1]) };
	} catch {
		return { id: m[1] };
	}
}
