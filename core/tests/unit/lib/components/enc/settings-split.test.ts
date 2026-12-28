// AT-SET-31 (ENC-NGSET-013): ↑ ↓ in the split's list move between its rows and controls and stop at the ends.
import { expect, test } from 'bun:test';
import { NARROW, ownsArrows, stepIn } from '$lib/components/enc/settings/settings-split';

const stops = ['last-call', 'fewer', 'more', 'screens', 'crates'];

test('AT-SET-31: down and up move one stop, held at the first and the last', () => {
	expect(stepIn(stops, 'fewer', 1)).toBe('more');
	expect(stepIn(stops, 'screens', -1)).toBe('more');
	expect(stepIn(stops, 'crates', 1)).toBe('crates');
	expect(stepIn(stops, 'last-call', -1)).toBe('last-call');
});

test('AT-SET-31: focus outside the list moves nothing', () => {
	expect(stepIn(stops, 'band', 1)).toBeNull();
	expect(stepIn(stops, null, -1)).toBeNull();
	expect(stepIn([], 'x', 1)).toBeNull();
});

const el = (tagName: string, attrs: Record<string, string> = {}, isContentEditable = false) => ({
	tagName,
	isContentEditable,
	getAttribute: (n: string) => attrs[n] ?? null
});

test('a text field, select, slider or radio keeps ↑ ↓; switches, buttons and links let the list move', () => {
	for (const owner of [
		el('INPUT'),
		el('INPUT', { type: 'search' }),
		el('INPUT', { type: 'number' }),
		el('INPUT', { type: 'range' }),
		el('TEXTAREA'),
		el('SELECT'),
		el('DIV', {}, true),
		el('BUTTON', { role: 'radio' })
	])
		expect(ownsArrows(owner)).toBe(true);
	for (const mover of [el('A'), el('BUTTON'), el('BUTTON', { role: 'switch' }), el('INPUT', { type: 'checkbox' })])
		expect(ownsArrows(mover)).toBe(false);
	expect(ownsArrows(null)).toBe(false);
});

test('the one-pane fallback starts under 64em (settings.md §1)', () => {
	expect(NARROW).toBe('(width < 64em)');
});
