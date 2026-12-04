// H-04 §4: toView's composed sentence and fix, canHideForRoom's rule, and the phone's fixed order.
import { expect, test } from 'bun:test';
import type { Check } from '$lib/contract';
import { t } from '$lib/copy';
import { canHideForRoom, hhmm, phoneChecks, toView, type CheckCtx } from '$lib/client/room/checks';

const AT = new Date(2026, 11, 4, 21, 40).toISOString();
const check = (o: Partial<Check> & Pick<Check, 'id'>): Check => ({
	name: `room.check.${o.id}.name`,
	state: 'not-ready',
	line: 'Base.',
	box: false,
	lastChecked: AT,
	...o
});
const ctx = (o: Partial<CheckCtx> = {}): CheckCtx => ({
	admin: 'Ruth',
	tvDown: false,
	offline: false,
	hiddenMine: () => false,
	nameOf: () => 'Bo',
	...o
});
const p = t.room.check;

test('a box check asks its admin, says whose job it is, and keeps Not ready with the Asked line', () => {
	const make = check({ id: 'make', box: true, line: p.make.not });
	const v = toView(make, ctx());
	expect(v.name).toBe(p.make.name);
	expect(v.fix).toEqual({ label: 'Ask Ruth', action: 'admin.ask' });
	expect(v.details).toBe("This is the box's job, so Ruth, the box's admin, fixes it.");
	const asked = toView({ ...make, askedAdmin: { by: { singerId: 'bo' }, at: AT, admin: 'Ruth' } }, ctx());
	expect(asked.state).toBe('not-ready');
	expect(asked.line).toBe(`${p.make.not} Asked Ruth at 21:40.`);
	expect(asked.askedAdmin).toEqual({ by: 'Bo', at: '21:40' });
	const anon = toView(
		{ ...make, askedAdmin: { by: { singerId: 'bo' }, at: AT, admin: null } },
		ctx({ admin: undefined })
	);
	expect(anon.line).toBe(`${p.make.not} Asked the box's admin at 21:40.`);
	expect(anon.fix?.label).toBe("Ask the box's admin");
});

test('skipped, hidden on this phone, offline and a dropped TV each change the line', () => {
	const space = check({ id: 'space', box: true, line: 'Only 1.9 GB free.' });
	expect(toView({ ...space, hiddenForRoom: { by: { singerId: 'a' }, at: AT } }, ctx())).toMatchObject({
		hiddenFor: 'room',
		line: 'Skipped for tonight. Only 1.9 GB free.'
	});
	expect(toView(space, ctx({ hiddenMine: (id) => id === 'space' }))).toMatchObject({
		hiddenFor: 'me',
		line: 'Hidden on your phone. Only 1.9 GB free.'
	});
	expect(toView(space, ctx({ offline: true })).line).toBe('Only 1.9 GB free. Last checked 21:40.');
	const tv = toView(
		check({ id: 'tv', state: 'ready', line: 'Living room TV is showing the party.' }),
		ctx({ tvDown: true })
	);
	expect(tv).toMatchObject({ state: 'not-ready', line: p.tv.down });
	expect(tv.fix).toBeUndefined();
	expect(hhmm(AT)).toBe('21:40');
});

test('Skip for tonight: never tv or join; box checks need the host or an admin; sound and test anyone', () => {
	const guest = { isHost: false, isAdmin: false };
	expect(canHideForRoom('tv', { isHost: true, isAdmin: true })).toBe(false);
	expect(canHideForRoom('join', { isHost: true, isAdmin: false })).toBe(false);
	expect(canHideForRoom('make', guest)).toBe(false);
	expect(canHideForRoom('make', { isHost: true, isAdmin: false })).toBe(true);
	expect(canHideForRoom('space', { isHost: false, isAdmin: true })).toBe(true);
	expect(canHideForRoom('test', guest)).toBe(true);
	expect(canHideForRoom('sound', null)).toBe(true);
});

test('the phone lists six checks in a fixed order, never screens', () => {
	const ids = ['screens', 'test', 'space', 'make', 'join', 'sound', 'tv'] as const;
	expect(phoneChecks(ids.map((id) => check({ id }))).map((c) => c.id)).toEqual([
		'tv',
		'sound',
		'join',
		'make',
		'space',
		'test'
	]);
});
