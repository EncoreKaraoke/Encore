// ENC-TVS-604 slice 1: T-04's views of the TV snapshot, the LyricDoc as the engine's doc, the server-anchored song
// clock, and the fixture's lyrics.
import { expect, test } from 'bun:test';
import type { LyricDoc, TvSnapshot } from '$lib/contract';
import { lyricsOfDoc, nowViewOf, playheadClock, stageRoomOf, turnViewOf } from '$lib/tv/screens/t04';
import { fixtureLyricDoc } from '$lib/server/dev/fixture-tv-states';
import { buildLines, splitRows } from '$lib/tv/stage/lyricsEngine';
import { lyricDocFor } from '$lib/server/tv/lyric-doc';

type TvNow = NonNullable<TvSnapshot['now']>;
const people: TvSnapshot['people'] = { theo: { firstName: 'Theo', slot: 3 }, jo: { firstName: 'Jo', slot: 2 } };
const now = (over: Partial<TvNow> = {}): TvNow => ({
	turnId: 't1',
	singer: { singerId: 'theo' },
	partner: null,
	songId: 's1',
	state: 'playing',
	startedAt: null,
	positionSec: 83,
	positionAt: '2026-12-05T21:00:00.000Z',
	durationSec: 222,
	keyShift: 0,
	guideLevel: null,
	lyricsUrl: '/api/tv/turns/t1/lyrics',
	canKey: true,
	audio: { stemsUrl: '' },
	song: { title: 'Mr Brightside', artist: 'The Killers' },
	...over
});

test('nowViewOf: the singer, the song from the snapshot, a duet flag; no singer known, no view', () => {
	const v = nowViewOf(now({ partner: { singerId: 'jo' } }), people)!;
	expect(v.singer.firstName).toBe('Theo');
	expect(v.partner?.firstName).toBe('Jo');
	expect(v.song).toMatchObject({ title: 'Mr Brightside', artist: 'The Killers', durationSec: 222, duet: true });
	expect(nowViewOf(now({ singer: { singerId: 'nobody' } }), people)).toBeNull();
});

test('turnViewOf: Next up with its song; null for nobody next', () => {
	const turn = {
		id: 'n',
		singer: { singerId: 'jo' },
		partner: null,
		songId: 's2',
		place: 1,
		round: 1 as const,
		song: { title: 'Dancing Queen', artist: 'ABBA' }
	};
	const t = turnViewOf(turn, people);
	expect(t).toMatchObject({ singer: { firstName: 'Jo' }, song: { title: 'Dancing Queen' } });
	expect(turnViewOf(null, people)).toBeNull();
});

test("stageRoomOf: the join mark's path and viewBox from the server's one-path QR", () => {
	const svg =
		'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 29 29" shape-rendering="crispEdges"><path d="M0 0h1v1h-1z"/></svg>';
	expect(stageRoomOf({ code: 'PINE42', qrSvg: svg } as TvSnapshot['room'])).toMatchObject({
		code: 'PINE42',
		qrPath: 'M0 0h1v1h-1z',
		viewBox: '-4 -4 29 29'
	});
});

test('lyricsOfDoc: ms to seconds, words kept, the part carried', () => {
	const doc: LyricDoc = {
		songId: 's',
		version: 1,
		lines: [
			{
				startMs: 1000,
				endMs: 2500,
				text: 'a b',
				part: 'b',
				words: [
					{ startMs: 1000, endMs: 1400, text: 'a' },
					{ startMs: 1500, endMs: 2500, text: 'b' }
				]
			}
		]
	};
	expect(lyricsOfDoc(doc).lines[0]).toEqual({
		start: 1,
		end: 2.5,
		text: 'a b',
		words: [
			{ word: 'a', start: 1, end: 1.4 },
			{ word: 'b', start: 1.5, end: 2.5 }
		],
		part: 'b'
	});
});

test('playheadClock: runs from the playhead while playing, holds paused, never past the song', () => {
	let n: TvNow | null = now();
	let wall = Date.parse('2026-12-05T21:00:10.000Z');
	const clock = playheadClock(
		() => n,
		() => wall
	);
	expect([clock.songSec(), clock.playing]).toEqual([93, true]);
	n = now({ state: 'paused' });
	expect([clock.songSec(), clock.playing]).toEqual([83, false]);
	n = now({ positionSec: 220 });
	expect(clock.songSec()).toBe(222);
	wall = Date.parse('2026-12-05T20:59:00.000Z');
	n = now();
	expect(clock.songSec(), 'an anchor in the future runs from it, not back').toBe(83);
	n = null;
	expect([clock.songSec(), clock.playing]).toEqual([0, false]);
});

test("the fixture's lyrics: party.js's lines through the song, duet parts in order, one two-row line (#6272)", () => {
	const doc = fixtureLyricDoc({ songId: 's', durationSec: 30, partner: { singerId: 'jo' } });
	expect(doc.lines.map((l) => l.startMs)).toEqual([0, 4500, 9000, 13500, 18000, 22500]);
	expect(doc.lines.map((l) => l.part)).toEqual(['a', 'b', 'both', 'a', 'b', 'both']);
	expect(doc.lines[0]!.words[0]).toEqual({ startMs: 0, endMs: 394.44444444444446, text: 'Every' });
	// The second line (53 characters) is two rows; the rest (40 or fewer) are one, beside T-04's voice marks and Both
	// chip, and beside T-14's chips.
	for (const marks of [true, false])
		expect(buildLines(lyricsOfDoc(doc), true, { marks }).map((l) => l.rows.length)).toEqual([1, 2, 1, 1, 1, 1]);
	const solo = fixtureLyricDoc({ songId: 's', durationSec: 30, partner: null });
	expect(solo.lines.every((l) => l.part === null)).toBe(true);
});

test('a line-timed song (no word times) still has lines on T-04, swept across each line like the phone', () => {
	// The worker's line-sync rung writes lines with a start and an end and no words; the route serves them as is.
	const raw = {
		lines: [
			{ start: 20, end: 26, text: "Hey Jude, don't make it bad" },
			{ start: 26, end: 32, text: 'Take a sad song and make it better, remember to let her' },
			{ text: 'no time at all' }
		]
	};
	const doc = lyricDocFor(raw, { singer: { singerId: 'theo' }, partner: null }, { id: 's', version: 1 })!;
	const built = buildLines(lyricsOfDoc(doc), false);
	expect(built.map((l) => [l.start, l.end])).toEqual([
		[20, 26],
		[26, 32]
	]);
	expect(built[0]!.rows).toEqual(["Hey Jude, don't make it bad"]);
	// A long one splits as a worded line does (TV-08), and its sweep runs the line's span start to end, in order.
	expect(built[1]!.rows).toHaveLength(2);
	const words = built[1]!.timing!.flatMap((r) => r.words);
	expect(words[0]!.start).toBe(26);
	expect(words.at(-1)!.end).toBe(32);
	expect(words.every((w, i) => i === 0 || w.start === words[i - 1]!.end)).toBe(true);
	// A line-timed line's reading (#5492) is kept, and its fill sweeps the same span whole.
	const read = lyricDocFor(
		{ lines: [{ start: 4, end: 8, text: '月亮代表我的心', romanization: 'yuè liàng dài biǎo wǒ de xīn' }] },
		{ singer: { singerId: 'theo' }, partner: null },
		{ id: 's', version: 1 }
	)!;
	const [moon] = buildLines(lyricsOfDoc(read), false);
	expect(moon).toMatchObject({ start: 4, end: 8, reading: 'yuè liàng dài biǎo wǒ de xīn' });
	expect(moon!.readingTiming).toEqual({ start: 4, end: 8, words: [{ start: 4, end: 8, from: 0, to: 28 }] });
});

/** Line-timed lines (no word times), each over its own 4 s, through the route and the TV's doc reader. */
const sweptLines = (...texts: string[]) =>
	buildLines(
		lyricsOfDoc(
			lyricDocFor(
				{ lines: texts.map((text, i) => ({ start: 5 + 4 * i, end: 9 + 4 * i, text })) },
				{ singer: { singerId: 'theo' }, partner: null },
				{ id: 's', version: 1 }
			)!
		),
		false
	);

test('T-04 AT-21 (TV-79, DL-BLD-182): a line-timed line sweeps by unit, a CJK run one character each, and splits by width', () => {
	const [latin, cjk] = sweptLines(
		'We sang it loud under the paper lanterns until dawn',
		'夜空に光る星たちと、今夜も一緒に歌おう'
	);
	expect(latin!.rows).toEqual(['We sang it loud under the', 'paper lanterns until dawn']);
	// 19 characters, width 57 of 46: one unit each, two rows, the split past the comma, never before it.
	expect(cjk!.rows).toEqual(['夜空に光る星たちと、', '今夜も一緒に歌おう']);
	const units = cjk!.timing!.flatMap((r) => r.words);
	expect(units).toHaveLength(19);
	expect(units[0]!.start).toBe(9);
	expect(units.at(-1)!.end).toBe(13);
	expect(units.every((w, i) => i === 0 || w.start === units[i - 1]!.end)).toBe(true);
	expect(units[0]!.end - units[0]!.start).toBeCloseTo(4 / 19);
	// 15 full-width characters are 45 of 46 and stay one row; a 16th splits the line.
	const [fifteen, sixteen] = sweptLines('一二三四五六七八九十百千万億兆', '一二三四五六七八九十百千万億兆京');
	expect(fifteen!.rows).toHaveLength(1);
	expect(sixteen!.rows).toHaveLength(2);
	// DL-BLD-183: Hangul splits at its spaces, a word per unit, each syllable 3 wide (18 syllables and 7 spaces, 61 > 46).
	const [hangul] = sweptLines('우리는 오늘 밤 함께 노래해요 다시 또 노래해');
	expect(hangul!.timing!.flatMap((r) => r.words.length)).toEqual([4, 4]);
	expect(hangul!.rows).toEqual(['우리는 오늘 밤 함께', '노래해요 다시 또 노래해']);
	// A character outside the BMP (𠮷, a surrogate pair) is one unit with one share of the time, not two.
	const [astral] = sweptLines('𠮷野家で歌う');
	const shares = astral!.timing!.flatMap((r) => r.words.map((w) => w.end - w.start));
	expect(shares).toHaveLength(6);
	for (const s of shares) expect(s).toBeCloseTo(4 / 6);
});

test('TV-79: a worded line splits by the same width rule; a 46-character Latin line stays one row', () => {
	const w = (word: string, i: number) => ({ word, start: i * 0.4 + 0.3, end: i * 0.4 + 0.7 });
	const kana = [...'夜空に光る星たちと、今夜も一緒に歌おう'].map(w);
	expect(splitRows(kana).map((r) => r.text)).toEqual(['夜空に光る星たちと、', '今夜も一緒に歌おう']);
	// Each worded unit keeps its own time.
	const fourth = splitRows(kana)[0]!.timing.words[3]!;
	expect([fourth.start, fourth.end].map((t) => t.toFixed(2))).toEqual(['1.50', '1.90']);
	expect(splitRows('We sang so loud under the paper lights all day'.split(' ').map(w))).toHaveLength(1);
});
