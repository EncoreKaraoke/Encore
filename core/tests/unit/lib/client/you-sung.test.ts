import { expect, test } from 'bun:test';
import { lastOn } from '$lib/client/you/sung';

const NOON = (d: string) => Date.parse(`${d}T12:00:00`);

test("you-song's last on: the weekday within the week, else the date", () => {
	const now = NOON('2026-12-15');
	expect(lastOn(NOON('2026-12-12'), now)).toBe('Sat');
	expect(lastOn(NOON('2026-12-15'), now)).toBe('Tue');
	expect(lastOn(NOON('2026-12-01'), now)).toBe('1\u00a0Dec');
});
