// The admin pairs' library (#2943 follow-up): the prototype's own songs, so A-11 and A-12 compare like for like. The
// prototype's party.js and admin-data.js run as its admin page does (default moment 'theo'), and each song becomes a
// sidecar in `mediaDir/meta`, which core's boot restore indexes. Must run BEFORE core boots.
import { mkdirSync, readFileSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { MADE_SONG_FILES } from '../playwright/world/seed';
import { joinOverHttp } from '../playwright/world/join';

const SHARED = fileURLToPath(new URL('./design/prototypes/app/shared', import.meta.url));
const MB = 1024 * 1024;

interface ProtoSong {
	id: string;
	t: string;
	a: string;
	y: number;
	len: string;
	ready: string;
	sung: number;
}
interface ProtoAdmin {
	NOW: number;
	library: Record<string, { sizeMb: number; added: number; kept: boolean }>;
	reports: { mediaId: string; by: string; at: number; what: string; line?: string; note?: string; open: boolean }[];
}
type ProtoParty = {
	songs: Record<string, ProtoSong>;
	people: Record<string, { name: string; slot: number }>;
	lyrics: string[];
};

/** The prototype's songs with their admin extras, as its admin page loads them. */
export function prototypeLibrary(): { songs: ProtoSong[]; admin: ProtoAdmin; party: ProtoParty } {
	const sandbox = { window: {} as { ENC_PARTY?: ProtoParty; ENC_ADMIN?: ProtoAdmin } };
	for (const file of ['party.js', 'admin-data.js'])
		runInNewContext(readFileSync(join(SHARED, file), 'utf8'), sandbox, { filename: file });
	const party = sandbox.window.ENC_PARTY!;
	return { songs: Object.values(party.songs), admin: sandbox.window.ENC_ADMIN!, party };
}

/** The phone's report kind for each prototype report's "what". */
const KIND: Record<string, string> = {
	'Words come in early': 'timing',
	'A line is wrong': 'words',
	'No lyrics showed': 'other'
};

/** Core serves before its boot pass has restored the sidecars (app.ts `runBootMaintenance`, not awaited), so a song
 *  reads `503 starting` (`missedSong`; 404 before #5666) until that pass reaches it; on a loaded host the first report
 *  could lose that race. Waits for every prototype song, so the reports and A-11's list see the whole library. */
async function untilRestored(baseURL: string, cookie: string, ids: string[], ms = 30_000): Promise<void> {
	const until = Date.now() + ms;
	for (const id of ids) {
		for (;;) {
			const res = await fetch(`${baseURL}/api/songs/${id}`, { headers: { cookie } });
			if (res.ok) break;
			if ((res.status !== 404 && res.status !== 503) || Date.now() > until)
				throw new Error(`song ${id} not restored: ${res.status} ${await res.text()}`);
			await new Promise((done) => setTimeout(done, 50));
		}
	}
}

/** The prototype's open lyrics reports, sent AFTER boot as its guests' phones would (they live in the DB), oldest
 *  first so the newest reads first. Each guest joins with the prototype's colour slot. */
export async function seedPrototypeReports(baseURL: string): Promise<void> {
	const { songs, admin, party } = prototypeLibrary();
	const open = admin.reports.filter((r) => r.open).sort((a, b) => a.at - b.at);
	// One join per guest, so no one is in the party twice.
	const cookies = new Map<string, string>();
	const cookieOf = async (by: string) => {
		const who = party.people[by]!;
		if (!cookies.has(by)) cookies.set(by, (await joinOverHttp(baseURL, who.name, who.slot)).cookie);
		return cookies.get(by)!;
	};
	if (open.length)
		await untilRestored(
			baseURL,
			await cookieOf(open[0]!.by),
			songs.map((s) => s.id)
		);
	for (const r of open) {
		const cookie = await cookieOf(r.by);
		const res = await fetch(`${baseURL}/api/songs/${r.mediaId}/lyrics-report`, {
			method: 'POST',
			headers: { cookie, 'content-type': 'application/json' },
			body: JSON.stringify({
				kind: KIND[r.what],
				...(r.note ? { note: r.note } : {}),
				...(r.line ? { line: r.line } : {})
			})
		});
		if (!res.ok) throw new Error(`report on ${r.mediaId}: ${res.status} ${await res.text()}`);
		// Apart in time, so newest-first is this order.
		await new Promise((done) => setTimeout(done, 5));
	}
}

/** A-12's Fix the words shows the prototype's first 6 lines (admin.js): 4 s each, every word an even share. */
function lyricsDoc(text: string[]): string {
	const lines = text.slice(0, 6).map((line, i) => {
		const words = line.split(' ');
		const at = i * 4.5;
		const step = 4 / words.length;
		return {
			start: at,
			end: at + 4,
			text: line,
			words: words.map((word, k) => ({ word, start: at + k * step, end: at + (k + 1) * step }))
		};
	});
	return JSON.stringify({ lines });
}
/** A-12's Which lyrics lists the prototype's three sources; c0 (LRCLIB) is the one in use. */
const SOURCES = ['lrclib', 'captions', 'asr'] as const;

const seconds = (len: string) => len.split(':').reduce((s, p) => s * 60 + Number(p), 0);

/** One sidecar per prototype song, its id the prototype's (so `/admin/library/take-on-me` opens it). A ready song gets
 *  its made files, the instrumental sparse at the prototype's size; any other has none, so it reads as not made. The
 *  added date keeps its age before the prototype's now, and its Keep is the prototype's (A-11 shows Kept on the row).
 *  shortcut: failed jobs live in the DB, not a sidecar, so they aren't seeded (a song that couldn't be made reads as
 *  made when picked, the same one-chip row); seed them through the API if those rows' diffs matter. */
export function seedPrototypeLibrary(mediaDir: string, now = Date.now()): number {
	const { songs, admin, party } = prototypeLibrary();
	const doc = lyricsDoc(party.lyrics);
	for (const d of ['meta', 'derived/stems', 'derived/lyrics']) mkdirSync(join(mediaDir, d), { recursive: true });
	for (const s of songs) {
		const extra = admin.library[s.id];
		const made = s.ready === 'ready';
		const ref = (file: string) => `derived/${file.endsWith('.json') ? 'lyrics' : 'stems'}/${s.id}-${file}`;
		if (made) {
			for (const f of MADE_SONG_FILES) writeFileSync(join(mediaDir, ref(f)), 'x'.repeat(64));
			for (const i of SOURCES.keys()) writeFileSync(join(mediaDir, ref(`c${i}.json`)), doc);
			if (extra) truncateSync(join(mediaDir, ref('instrumental.flac')), Math.round(extra.sizeMb * MB));
		}
		const sidecar = {
			id: s.id,
			schema: 7,
			// A song not made yet is a file in the media folder, so the Library lists it (made when picked).
			origin: { source: made ? 'youtube' : 'local', sourceRef: s.id, fetchedAt: now },
			canonical: {
				mbid: null,
				artist: s.a,
				artistCredit: null,
				title: s.t,
				album: null,
				year: s.y,
				genre: [],
				language: null,
				durationSec: seconds(s.len)
			},
			provenance: {
				title: { by: 'musicbrainz', confidence: 'high' },
				artist: { by: 'musicbrainz', confidence: 'high' }
			},
			artifacts: {
				audio: null,
				instrumental: made ? ref('instrumental.flac') : null,
				vocals: made ? ref('vocals.flac') : null,
				guideMix: made ? ref('guidemix.flac') : null,
				lyrics: made ? ref('c0.json') : null,
				lyricsCandidates: made ? SOURCES.map((textSource, i) => ({ ref: ref(`c${i}.json`), textSource })) : []
			},
			library: {
				tags: [],
				addedAt: extra ? now - (admin.NOW - extra.added) : now,
				playCount: s.sung,
				lastPlayedAt: null,
				// As a v7 sidecar carried it: present only when kept.
				...(extra?.kept ? { keep: true } : {})
			},
			// The title alone: the Library's row shows it apart from the artist, as the prototype does.
			raw: { uploader: s.a, rawTitle: s.t, thumbnail: null }
		};
		writeFileSync(join(mediaDir, 'meta', `${s.id}.json`), JSON.stringify(sidecar));
	}
	return songs.length;
}
