// A-23 §8 `admin.common.dur.*`: the prototype's duration words (admin.js:37-44).
import { expect, test } from 'bun:test';
import { dur } from '$lib/admin/format';

test('seconds, minutes, minutes and seconds, hours and minutes; nothing to show is a dash', () => {
	expect(dur(0)).toBe('0 s');
	expect(dur(42.4)).toBe('42 s');
	expect(dur(59.6)).toBe('1 min');
	expect(dur(180)).toBe('3 min');
	expect(dur(185)).toBe('3 min 5 s');
	expect(dur(3720)).toBe('1 h 2 min');
	expect(dur(3600)).toBe('1 h 0 min');
	for (const none of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) expect(dur(none)).toBe('–');
});
