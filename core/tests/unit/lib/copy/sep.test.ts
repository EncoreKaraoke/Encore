// #3732: a "·" separator keeps to the item before it, so a wrapped line never starts or ends on a lone dot.
import { expect, test } from 'bun:test';
import { en } from '$lib/copy/en';
import { t as admin } from '$lib/copy/en-admin';
import { SEP, dots, keepDots, splitDots } from '$lib/copy/sep';

const NBSP = String.fromCharCode(0xa0);
const DOT = String.fromCharCode(0xb7);
const spaced = ` ${DOT} `;

test('SEP is a no-break space, the dot, then a breakable space', () => {
	expect(SEP).toBe(`${NBSP}${DOT} `);
	expect(dots('Amy Winehouse', '', '2007', null, '3:53')).toBe(`Amy Winehouse${SEP}2007${SEP}3:53`);
});

test('keepDots rewrites strings, arrays and what functions return, and leaves the rest alone', () => {
	const c = keepDots({
		a: `x${spaced}y`,
		f: (n: number) => ({ lead: 'L', text: `${spaced}${n}${spaced}` }),
		list: [`p${spaced}q`],
		n: 3
	});
	expect(c.a).toBe(`x${SEP}y`);
	expect(c.f(2)).toEqual({ lead: 'L', text: `${SEP}2${SEP}` });
	expect(c.list).toEqual([`p${SEP}q`]);
	expect(c.n).toBe(3);
});

test('splitDots gives DotLine its items, from SEP or a spaced dot, with no empty ones (DL-BLD-78)', () => {
	expect(splitDots(`You're the host${en.host.ctl.youAre('22:07').text}Nothing locked`)).toEqual([
		"You're the host",
		'since 22:07',
		'Nothing locked'
	]);
	expect(splitDots(`a${spaced}b`)).toEqual(['a', 'b']);
	expect(splitDots('Got it')).toEqual(['Got it']);
	expect(splitDots('')).toEqual([]);
});

test("the issue's three lines, and no spaced dot left in either catalogue", () => {
	expect(en.song.sub('Amy Winehouse', 2007, '3:53')).toBe(`Amy Winehouse${SEP}2007${SEP}3:53`);
	expect(en.host.ctl.youAre('07:14').text).toBe(`${SEP}since 07:14${SEP}`);
	expect(en.toast.phase.soon('Late night')).toBe(`Late night in 1 min${SEP}changes between songs`);
	const strings = (v: unknown): string[] =>
		typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : [];
	for (const s of [...strings(en), ...strings(admin)]) expect(s.includes(spaced), s).toBe(false);
});
