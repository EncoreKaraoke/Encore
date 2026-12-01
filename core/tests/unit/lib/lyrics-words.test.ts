// #1163: the words editor reads the document's own lines and sends back one line per row.
import { expect, test } from 'bun:test';
import { draftLines, editableLines } from '$lib/lyrics-words';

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

test('a saved box is one line per row, blank rows dropped', () => {
	expect(draftLines('Sweet Caroline\n\n  Ba ba ba  \n')).toEqual([{ text: 'Sweet Caroline' }, { text: 'Ba ba ba' }]);
	expect(draftLines('  \n')).toEqual([]);
});
