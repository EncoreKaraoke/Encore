// A-13 Storage's pure parts: the sub line in its three shapes, sizes and the meter.
import { expect, test } from 'bun:test';
import { bytesText, gbOf, meterPct, sizeText, subText } from '$lib/admin/storage';
import { SEP } from '$lib/copy/sep';

const box = { capGb: 150, usedGb: 127.2, freeGb: 22.8, songsRoom: 400, diskFreeGb: 214, stopGb: 1, low: false };

test('A-13 §5: the sub line reads the same numbers as the phone check', () => {
	expect(subText(box)).toBe(`22.8 GB left (about 400 songs)${SEP}127.2 of 150 GB cap used${SEP}disk 214 GB free`);
});

test('A-13 §11 / #5202: no cap drops the cap and the disk figure (it is what is left); a small disk says it fills first', () => {
	expect(subText({ ...box, capGb: null, freeGb: 214 })).toBe(`214 GB left (about 400 songs)${SEP}127.2 GB used`);
	expect(subText({ ...box, diskFreeGb: 10, freeGb: 10 })).toEndWith(`${SEP}the disk fills before the cap`);
});

test('sizes under a gigabyte are MB; the meter is a share of the cap, none without one', () => {
	expect(sizeText(52.2)).toBe('52.2 GB');
	expect(sizeText(0.32)).toBe('320 MB');
	expect(meterPct(box)).toBe(85);
	expect(meterPct({ ...box, capGb: null })).toBeNull();
	// #5202: a part is sent in bytes, so a 30 MB one is not a GB figure rounded to nothing.
	expect(bytesText(30_000_000)).toBe('30 MB');
	expect(bytesText(52_200_000_000)).toBe('52.2 GB');
	expect(gbOf(4_300_000_000)).toBe('4.3');
	expect(gbOf(150_000_000)).toBe('0.2');
});
