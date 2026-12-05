// The admin pairs' library (#2943 follow-up): the prototype's own songs, so A-11 and A-12 compare like for like. The
// prototype's party.js and admin-data.js run as its admin page does (default moment 'theo'), and each song becomes a
// sidecar in `mediaDir/meta`, which core's boot restore indexes. Must run BEFORE core boots.
import { mkdirSync, readFileSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { MADE_SONG_FILES } from '../playwright/world/seed';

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
	library: Record<string, { sizeMb: number; added: number }>;
}

/** The prototype's songs with their admin extras, as its admin page loads them. */
export function prototypeLibrary(): { songs: ProtoSong[]; admin: ProtoAdmin } {
	const sandbox = { window: {} as { ENC_PARTY?: { songs: Record<string, ProtoSong> }; ENC_ADMIN?: ProtoAdmin } };
	for (const file of ['party.js', 'admin-data.js'])
		runInNewContext(readFileSync(join(SHARED, file), 'utf8'), sandbox, { filename: file });
	return { songs: Object.values(sandbox.window.ENC_PARTY!.songs), admin: sandbox.window.ENC_ADMIN! };
}

const seconds = (len: string) => len.split(':').reduce((s, p) => s * 60 + Number(p), 0);

/** One sidecar per prototype song, its id the prototype's (so `/admin/library/take-on-me` opens it). A ready song gets
 *  its made files, the instrumental sparse at the prototype's size; any other has none, so it reads as not made. The
 *  added date keeps its age before the prototype's now. shortcut: Keep, reports and failed jobs live in the DB, not a
 *  sidecar, so they aren't seeded; seed them through the API if those rows' diffs matter. */
export function seedPrototypeLibrary(mediaDir: string, now = Date.now()): number {
	const { songs, admin } = prototypeLibrary();
	for (const d of ['meta', 'derived/stems', 'derived/lyrics']) mkdirSync(join(mediaDir, d), { recursive: true });
	for (const s of songs) {
		const extra = admin.library[s.id];
		const made = s.ready === 'ready';
		const ref = (file: string) => `derived/${file.endsWith('.json') ? 'lyrics' : 'stems'}/${s.id}-${file}`;
		if (made) {
			for (const f of MADE_SONG_FILES) writeFileSync(join(mediaDir, ref(f)), 'x'.repeat(64));
			if (extra) truncateSync(join(mediaDir, ref('instrumental.flac')), Math.round(extra.sizeMb * MB));
		}
		const sidecar = {
			id: s.id,
			schema: 7,
			origin: { source: 'youtube', sourceRef: s.id, fetchedAt: now },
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
				lyricsCandidates: made ? ['c0', 'c1', 'c2'].map((c) => ({ ref: ref(`${c}.json`), textSource: 'lrclib' })) : []
			},
			library: {
				tags: [],
				addedAt: extra ? now - (admin.NOW - extra.added) : now,
				playCount: s.sung,
				lastPlayedAt: null
			},
			raw: { uploader: s.a, rawTitle: `${s.a} - ${s.t}`, thumbnail: null }
		};
		writeFileSync(join(mediaDir, 'meta', `${s.id}.json`), JSON.stringify(sidecar));
	}
	return songs.length;
}
