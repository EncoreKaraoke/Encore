// #1163: the words editor reads the document's own lines and sends back one line per row.
import { expect, test } from 'bun:test';
import { draftLines, editableLines, lineTime, timedLines } from '$lib/lyrics-words';

test('the box holds the raw lines in order, words joined when a line has no text, junk dropped', () => {
	const doc = {
		lines: [
			{ text: 'Sweet Caroline', words: [] },
			{ text: '', words: [{ word: 'Ba' }, { word: 'ba' }, { word: 'ba' }] },
			{ text: '   ' },
			null,
			{ text: ' Good times never seemed so good ' }
		]
	};
	expect(editableLines(doc)).toEqual(['Sweet Caroline', 'Ba ba ba', 'Good times never seemed so good']);
	expect(editableLines(null)).toEqual([]);
	expect(editableLines({ lines: 'x' })).toEqual([]);
});

test("the laptop preview's lines carry their start, untimed ones a dash", () => {
	const doc = {
		lines: [
			{ text: 'One', start: 65.4 },
			{ text: 'Two', start: null },
			{ text: 'Three', start: -1 }
		]
	};
	expect(timedLines(doc).map((l) => lineTime(l.start))).toEqual(['1:05', '–', '–']);
	expect(lineTime(0)).toBe('0:00');
});

test('a saved box is one line per row, blank rows dropped', () => {
	expect(draftLines('Sweet Caroline\n\n  Ba ba ba  \n')).toEqual([{ text: 'Sweet Caroline' }, { text: 'Ba ba ba' }]);
	expect(draftLines('  \n')).toEqual([]);
});
