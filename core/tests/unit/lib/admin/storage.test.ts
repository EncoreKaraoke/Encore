// A-13 Storage's pure parts: the sub line in its three shapes, sizes and the meter.
import { expect, test } from 'bun:test';
import { gbOf, meterPct, sizeText, subText } from '$lib/admin/storage';

const box = { capGb: 150, usedGb: 127.2, freeGb: 22.8, songsRoom: 400, diskFreeGb: 214, stopGb: 1, low: false };

test('A-13 §5: the sub line reads the same numbers as the phone check', () => {
	expect(subText(box)).toBe(
		'22.8 GB left for new songs (about 400 songs). Songs use 127.2 of the 150 GB cap; the disk has 214.0 GB free.'
	);
});

test('A-13 §11: no cap drops the cap; a disk smaller than what the cap leaves says it fills first', () => {
	expect(subText({ ...box, capGb: null })).toBe(
		'22.8 GB left for new songs (about 400 songs). Songs use 127.2 GB; the disk has 214.0 GB free.'
	);
	expect(subText({ ...box, diskFreeGb: 10, freeGb: 10 })).toEndWith('The disk fills before the cap.');
});

test('sizes under a gigabyte are MB; the meter is a share of the cap, none without one', () => {
	expect(sizeText(52.2)).toBe('52.2 GB');
	expect(sizeText(0.32)).toBe('320 MB');
	expect(meterPct(box)).toBe(85);
	expect(meterPct({ ...box, capGb: null })).toBeNull();
	expect(gbOf(4_300_000_000)).toBe('4.3');
	expect(gbOf(150_000_000)).toBe('0.2');
});
