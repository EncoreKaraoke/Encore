// ENC-NGSET-010 AT-SET-25: This box's doors, in the mock's order, with a value only once its read is in.
import { expect, test } from 'bun:test';
import { boxDoorsOf, type BoxFacts, type BoxRules } from '$lib/client/room/this-box';

const rules = { upgradeModel: { label: 'High' } } as unknown as BoxRules;
const facts = {
	box: { joinUrl: 'http://192.168.1.20:3000/' },
	workers: [{ status: 'idle' }, { status: 'working' }, { status: 'offline' }]
} as unknown as BoxFacts;

test('AT-SET-25: the doors read as the mock lists them, each into its admin page', () => {
	const [models, box, rest] = boxDoorsOf(rules, facts);
	expect(models.map((d) => [d.label, d.value])).toEqual([
		['Stem splitter', undefined],
		['Lyrics reader', undefined],
		['Lyric timing', undefined],
		['Quality ceiling', 'High']
	]);
	expect(box.map((d) => [d.label, d.value])).toEqual([
		['Audio source', undefined],
		['Workers', '2 connected']
	]);
	expect(rest.map((d) => [d.label, d.value])).toEqual([
		['Join address', '192.168.1.20:3000'],
		['Library', undefined],
		['Accounts', undefined],
		['Processing stats', undefined],
		['Song logs', undefined]
	]);
	expect([...models, ...box, ...rest].every((d) => d.href.startsWith('/admin/'))).toBe(true);
});

test('before the reads land the doors show no values, so nothing reads wrong', () => {
	const doors = boxDoorsOf(null, null).flat();
	expect(doors.every((d) => d.value === undefined)).toBe(true);
	expect(doors).toHaveLength(11);
});
