// The local library is now whatever is IN the folder, so these cover the two decisions that scan makes: what a
// filename says about a track, and what to do with a file whose length cannot be read. The second one is the
// one with teeth — a library file indexed at durationSec 0 is a song the wait estimate reports as instant.
import { test, expect } from 'bun:test';
import {
	LocalLibrary,
	SCAN_PROBES_AT_ONCE,
	rememberedProbe,
	scanLibrary,
	trackNameFromFile
} from '$lib/server/media/local';
import { parseFfmpegDuration, parseFfmpegTags, type FileTags } from '$lib/server/media/duration';

test('a filename splits on the hyphen convention, and stays all-title without one', () => {
	expect(trackNameFromFile('Neil Diamond - Sweet Caroline.wav')).toEqual({
		artist: 'Neil Diamond',
		title: 'Sweet Caroline'
	});
	// No hyphen: inventing an artist from the only text present would be a guess.
	expect(trackNameFromFile('sweet-caroline.wav')).toEqual({ title: 'sweet-caroline' });
	// The kebab hyphens inside a word are NOT the separator — only a spaced one is.
	expect(trackNameFromFile('livin-on-a-prayer.mp3')).toEqual({ title: 'livin-on-a-prayer' });
	expect(trackNameFromFile('A_B - C_D.m4a')).toEqual({ artist: 'A B', title: 'C D' });
});

test('a file whose duration cannot be read is skipped, never indexed at zero', async () => {
	const files = ['good.wav', 'unreadable.mp4'];
	const { tracks, skipped } = await scanLibrary(files, async (ref) =>
		ref.endsWith('good.wav') ? { durationSec: 201 } : null
	);

	expect(tracks).toEqual([{ sourceRef: 'library/good.wav', durationSec: 201, title: 'good' }]);
	expect(skipped).toEqual(['unreadable.mp4']);
	// The whole point: nothing reached the index with a zero length.
	expect(tracks.every((t) => t.durationSec > 0)).toBe(true);
});

test('only extensions the media route can serve are considered', async () => {
	const { tracks, skipped } = await scanLibrary(['song.wav', 'notes.txt', 'cover.jpg', 'x.opus'], async () => ({
		durationSec: 10
	}));

	expect(tracks.map((t) => t.sourceRef)).toEqual(['library/song.wav', 'library/x.opus']);
	// A non-media file is not a SKIPPED track — it was never a candidate, so it must not be reported as one.
	expect(skipped).toEqual([]);
});

test('refs are rooted under library/, which is what resolves on disk', async () => {
	const { tracks } = await scanLibrary(['a.wav'], async () => ({ durationSec: 5 }));
	expect(tracks[0]!.sourceRef).toBe('library/a.wav');
});

// #1423: a library file's own name is its lyric lookup key, so which name wins matters.
test('a file is named by its tags first, by its file name when the tags do not name both', async () => {
	const named = (tags: FileTags) =>
		scanLibrary(['TheFatRat - Fly Away.flac'], async () => ({ durationSec: 194, tags })).then((r) => r.tracks[0]);
	expect(await named({ artist: 'TheFatRat', title: 'Chosen' })).toMatchObject({ artist: 'TheFatRat', title: 'Chosen' });
	// One tag alone does not name the song: the file name does, whole.
	expect(await named({ title: 'Chosen' })).toMatchObject({ artist: 'TheFatRat', title: 'Fly Away' });
	expect(await named({})).toMatchObject({ artist: 'TheFatRat', title: 'Fly Away' });
	const bare = await scanLibrary(['track07.mp3'], async () => ({ durationSec: 200, tags: {} }));
	expect(bare.tracks[0]).toEqual({ sourceRef: 'library/track07.mp3', durationSec: 200, title: 'track07' });
});

test("ffmpeg tags are the FILE's artist and title, not a stream's, and never album_artist", () => {
	const flac = [
		"Input #0, flac, from 'x.flac':",
		'  Metadata:',
		'    ALBUM_ARTIST    : Various',
		'    ARTIST          : TheFatRat',
		'    TITLE           : Chosen',
		'  Duration: 00:03:50.00, start: 0.000000, bitrate: 900 kb/s',
		'  Stream #0:0: Audio: flac, 44100 Hz, stereo, s16',
		'    Metadata:',
		'      title           : a stream title'
	].join('\n');
	expect(parseFfmpegTags(flac)).toEqual({ artist: 'TheFatRat', title: 'Chosen' });
	const mp3 = "Input #0, mp3, from 'y.mp3':\n  Metadata:\n    title           : MAYDAY\n  Duration: 00:04:07.00,";
	expect(parseFfmpegTags(mp3)).toEqual({ title: 'MAYDAY' });
	// No file-level block: a stream's tags after Duration are not the file's.
	const untagged =
		"Input #0, wav, from 'z.wav':\n  Duration: 00:01:00.00,\n  Stream #0:0\n    Metadata:\n      title : x";
	expect(parseFfmpegTags(untagged)).toEqual({});
	expect(parseFfmpegTags('')).toEqual({});
});

test('ffmpeg duration parsing rounds, and declines what it cannot measure', () => {
	expect(parseFfmpegDuration('  Duration: 00:03:33.76, start: 0.000000, bitrate: 127 kb/s')).toBe(214);
	expect(parseFfmpegDuration('  Duration: 01:00:00.00, start: 0.000000')).toBe(3600);
	// `N/A` is a stream of unknown length. Zero is a container that opened but could not measure. Neither is 0s.
	expect(parseFfmpegDuration('  Duration: N/A, bitrate: N/A')).toBeNull();
	expect(parseFfmpegDuration('  Duration: 00:00:00.00, start: 0.000000')).toBeNull();
	// What ffmpeg prints for the 16-byte stub this fixture used to write.
	expect(parseFfmpegDuration('Error opening input file /tmp/stub.mp4.')).toBeNull();
	expect(parseFfmpegDuration('')).toBeNull();
});

test('a scan probes a few files at a time and keeps the folder order (#1657)', async () => {
	const files = Array.from({ length: 10 }, (_, i) => `song-${i}.wav`);
	let open = 0;
	let most = 0;
	const { tracks } = await scanLibrary(files, async (ref) => {
		most = Math.max(most, ++open);
		await new Promise((r) => setTimeout(r, ref.endsWith('-0.wav') ? 20 : 2));
		open--;
		return { durationSec: 10 };
	});
	expect(most).toBe(SCAN_PROBES_AT_ONCE);
	expect(tracks.map((t) => t.title)).toEqual(files.map((f) => f.replace('.wav', '')));
});

test('an unchanged file is not probed again; a changed or unreadable one is (#1657)', async () => {
	const stats: Record<string, { size: number; mtimeMs: number }> = {
		'library/a.wav': { size: 1, mtimeMs: 1 },
		'library/b.wav': { size: 2, mtimeMs: 2 }
	};
	const probes: string[] = [];
	const probe = rememberedProbe(
		(ref) => stats[ref] ?? null,
		async (ref) => {
			probes.push(ref);
			return ref.endsWith('b.wav') && probes.length < 4 ? null : { durationSec: 5 };
		}
	);
	await scanLibrary(['a.wav', 'b.wav'], probe);
	await scanLibrary(['a.wav', 'b.wav'], probe);
	// a was read once and remembered; b could not be read, so it is asked again.
	expect(probes).toEqual(['library/a.wav', 'library/b.wav', 'library/b.wav']);
	stats['library/a.wav'] = { size: 1, mtimeMs: 9 };
	await scanLibrary(['a.wav'], probe);
	expect(probes.at(-1)).toBe('library/a.wav');
});

test('the button counts files new since its last press, even when the watch indexed them first (#1657)', () => {
	const lib = new LocalLibrary();
	const track = (n: string) => ({ sourceRef: `library/${n}.wav`, title: n, durationSec: 1 });
	lib.index([track('a')]); // boot
	lib.index([track('a'), track('b')]); // the folder watch got there first
	lib.index([track('a'), track('b')]); // the button's own scan finds nothing new
	expect(lib.addedSinceLastLook()).toBe(1);
	expect(lib.addedSinceLastLook()).toBe(0);
});

test('a throwing probe fails the scan only once every lane has stopped (#1713)', async () => {
	const files = Array.from({ length: 12 }, (_, i) => `song-${i}.wav`);
	let open = 0;
	let started = 0;
	const scan = scanLibrary(files, async (ref) => {
		started++;
		open++;
		await new Promise((r) => setTimeout(r, ref.endsWith('-0.wav') ? 1 : 20));
		open--;
		if (ref.endsWith('-0.wav')) throw new Error('ffmpeg crashed');
		return { durationSec: 10 };
	});
	await expect(scan).rejects.toThrow('ffmpeg crashed');
	// Nothing still running when the scan gives up, and no lane took more work after the throw.
	expect(open).toBe(0);
	expect(started).toBeLessThan(files.length);
});

test('a file gone from the folder is forgotten at the next scan (#1713)', async () => {
	const probes: string[] = [];
	const probe = rememberedProbe(
		() => ({ size: 1, mtimeMs: 1 }),
		async (ref) => (probes.push(ref), { durationSec: 5 })
	);
	await scanLibrary(['a.wav', 'b.wav'], probe);
	probe.keepOnly(['library/a.wav']);
	await scanLibrary(['a.wav', 'b.wav'], probe);
	// a was remembered; b was forgotten, so the same unchanged b is read again.
	expect(probes).toEqual(['library/a.wav', 'library/b.wav', 'library/b.wav']);
});

test('a folder that appears after boot: its files count as new on the first press (#1713)', () => {
	const lib = new LocalLibrary();
	lib.index([]); // boot, no library/ folder yet
	lib.index([{ sourceRef: 'library/a.wav', title: 'a', durationSec: 1 }]); // it appears, and the watch scans it
	expect(lib.addedSinceLastLook()).toBe(1);
});
