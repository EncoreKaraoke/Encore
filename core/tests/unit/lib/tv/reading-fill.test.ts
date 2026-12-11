// #5492: the reading under a lyric line fills with its words. Each word's slice of the reading comes from the worker
// (`readings`), or, for a document written before those, from the TV's own one-to-one guess; a reading that doesn't
// line up gets no slices, so it stays still rather than fill out of step.
import { test, expect } from 'bun:test';
import { guessReadings, parseLyricsDoc } from '$lib/tv/lyrics';
import { buildLines, readingRow } from '$lib/tv/stage/lyricsEngine';

const w = (...words: string[]) => words.map((word) => ({ word }));
const cut = (reading: string, slices: [number, number][] | undefined) => slices?.map(([a, b]) => reading.slice(a, b));

test('zh: one toned syllable per character, the tone marks kept', () => {
	const r = 'wǒ de qíng bù yí';
	expect(cut(r, guessReadings(w('我', '的', '情', '不', '移'), r))).toEqual(['wǒ', 'de', 'qíng', 'bù', 'yí']);
	// A word of two characters owns both syllables.
	expect(cut('yuè liàng', guessReadings(w('月亮'), 'yuè liàng'))).toEqual(['yuè liàng']);
});

test('zh: punctuation goes to no word, and a Latin word reads only as itself', () => {
	const r = 'wǒ ài nǐ ， baby';
	expect(cut(r, guessReadings(w('我', '爱', '你，', 'baby'), r))).toEqual(['wǒ', 'ài', 'nǐ', 'baby']);
	// A word that is only punctuation owns an empty slice.
	expect(guessReadings(w('我', '，', '你'), 'wǒ ， nǐ')).toEqual([
		[0, 2],
		[2, 2],
		[5, 7]
	]);
	expect(guessReadings(w('我', 'love', '你'), 'wǒ ài nǐ')).toBeUndefined();
});

test('a reading that does not line up with the words gets no slices', () => {
	expect(guessReadings(w('月', '亮'), 'yuè liàng guāng')).toBeUndefined(); // a syllable too many
	expect(guessReadings(w('月', '亮', '光'), 'yuè liàng')).toBeUndefined(); // one too few
	expect(guessReadings([], 'yuè')).toBeUndefined();
});

test('ko: one romanized word per eojeol', () => {
	const r = 'saranghae neoreul';
	expect(cut(r, guessReadings(w('사랑해', '너를'), r))).toEqual(['saranghae', 'neoreul']);
});

test("ja: kana have no one-to-one rule, so only the worker's slices fill", () => {
	expect(guessReadings(w('夜明け', 'の', '空'), 'yoake no sora')).toBeUndefined();
	const doc = parseLyricsDoc({
		language: 'ja',
		lines: [
			{
				text: '夜明けの空',
				words: [
					{ word: '夜明け', start: 0, end: 0.5 },
					{ word: 'の', start: 0.5, end: 0.7 },
					{ word: '空', start: 0.7, end: 1.2 }
				],
				romanization: 'Yoake no sora',
				readings: [
					[0, 5],
					[6, 8],
					[9, 13]
				]
			}
		]
	})!;
	const row = readingRow(doc.lines[0]!)!;
	expect(row.words.map((x) => [x.start, 'Yoake no sora'.slice(x.from, x.to)])).toEqual([
		[0, 'Yoake'],
		[0.5, 'no'],
		[0.7, 'sora']
	]);
});

test("parse: only a document with no readings gets the TV's guess; broken worker slices stay still", () => {
	const line = (extra: object) => ({
		text: '月亮',
		words: [
			{ word: '月', start: 0, end: 0.3 },
			{ word: '亮', start: 0.4, end: 0.7 }
		],
		romanization: 'yuè liàng',
		...extra
	});
	const doc = parseLyricsDoc({ lines: [line({}), line({ readings: [[0, 3]] })] })!;
	expect(doc.lines.map((l) => l.readings)).toEqual([
		[
			[0, 3],
			[4, 9]
		],
		undefined
	]);
});

test("the built line's reading wipe has each word's time and slice; a line without slices has none", () => {
	const doc = parseLyricsDoc({
		lines: [
			{
				text: '我爱你，baby',
				words: [
					{ word: '我', start: 1, end: 1.5 },
					{ word: '爱', start: 1.6, end: 2.1 },
					{ word: '你，', start: 2.2, end: 2.7 },
					{ word: 'baby', start: 2.8, end: 3.6 }
				],
				romanization: 'wǒ ài nǐ ， baby'
			},
			{ text: '月亮', words: [{ word: '月亮', start: 4, end: 5 }], romanization: 'yuè liàng guāng ya' }
		]
	})!;
	const [sung, still] = buildLines(doc, false);
	expect(sung!.readingTiming).toEqual({
		start: 1,
		end: 3.6,
		words: [
			{ start: 1, end: 1.5, from: 0, to: 2 },
			{ start: 1.6, end: 2.1, from: 3, to: 5 },
			{ start: 2.2, end: 2.7, from: 6, to: 8 },
			{ start: 2.8, end: 3.6, from: 11, to: 15 }
		]
	});
	expect(still!.reading).toBe('yuè liàng guāng ya');
	expect(still!.readingTiming).toBeUndefined();
});
