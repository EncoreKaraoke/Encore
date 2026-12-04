// ENC-ROOM-303 (H-03 §3, §7; H-04 §4, §6; D-13, D-14, D-39): Ready for tonight's view of each check, which next step
// shows before the party starts, and what each row action sends.
import { expect, test } from 'bun:test';
import type { Check } from '$lib/contract';
import type { ApiResult } from '$lib/party/api';
import {
	CHECK_ORDER,
	canHideForRoom,
	hhmm,
	listed,
	nextStep,
	toFix,
	toView,
	type CheckContext
} from '$lib/client/room/checks';
import { askAdmin, fixRequest, hideForRoom, runFix, startParty } from '$lib/client/room/check-actions';

const AT = '2026-12-05T21:40:00';
const check = (id: Check['id'], over: Partial<Check> = {}): Check => ({
	id,
	name: id,
	state: 'ready',
	line: `${id} line`,
	box: id === 'join' || id === 'make' || id === 'space',
	lastChecked: AT,
	...over
});
const ctx = (over: Partial<CheckContext> = {}): CheckContext => ({
	hiddenMine: () => false,
	tvDown: false,
	offline: false,
	nameOf: (id) => (id === 'sam' ? 'Sam' : 'Someone'),
	...over
});
const all = (over: Partial<Record<Check['id'], Partial<Check>>> = {}) =>
	(['test', 'screens', 'tv', 'make', 'join', 'space', 'sound'] as const).map((id) => check(id, over[id]));

test('H-04 §3: the phone lists six checks in its order and never screens', () => {
	expect(listed(all()).map((c) => c.id)).toEqual([...CHECK_ORDER]);
	expect(CHECK_ORDER).not.toContain('screens');
});

test('H-04 §4 toView: asked (by name, or the box’s admin), hidden here, skipped tonight, offline, TV down', () => {
	expect(hhmm(AT)).toBe('21:40');
	// The wire's `name` is a copy key; the row reads the phone's own words.
	expect(toView(check('join', { name: 'room.check.join.name' }), ctx()).name).toBe('Phones can join');
	const asked = toView(
		check('make', { state: 'not-ready', askedAdmin: { by: { singerId: 'sam' }, at: AT, admin: 'Ruth' } }),
		ctx()
	);
	expect(asked.line).toBe('make line Asked Ruth at 21:40.');
	expect(asked.askedAdmin).toEqual({ by: 'Sam', at: '21:40' });
	expect(asked.details).toBe("This is the box's job, so the box's admin fixes it.");
	const anon = toView(
		check('make', { state: 'not-ready', askedAdmin: { by: { singerId: 'sam' }, at: AT, admin: null } }),
		ctx({ boxAdmin: 'Ruth' })
	);
	expect(anon.line).toBe("make line Asked the box's admin at 21:40.");
	expect(anon.details).toBe("This is the box's job, so Ruth, the box's admin fixes it.");
	const mine = toView(check('test', { state: 'not-ready' }), ctx({ hiddenMine: () => true }));
	expect(mine).toMatchObject({ hiddenFor: 'me', line: 'Hidden on your phone. test line' });
	const skipped = toView(
		check('test', { state: 'not-ready', hiddenForRoom: { by: { singerId: 'sam' }, at: AT } }),
		ctx()
	);
	expect(skipped).toMatchObject({ hiddenFor: 'room', line: 'Skipped for tonight. test line' });
	expect(toView(check('sound'), ctx({ offline: true })).line).toBe('sound line Last checked 21:40.');
	const down = toView(check('tv'), ctx({ tvDown: true }));
	expect(down.state).toBe('not-ready');
	expect(down.line).toBe('The TV lost its connection. The line still works; reload the TV from Screens.');
});

test('H-03 §3: a hard blocker shows only the reason; soft problems offer Start anyway; none is Start the party', () => {
	const view = (over: Parameters<typeof all>[0]) => listed(all(over)).map((c) => toView(c, ctx()));
	expect(nextStep(view({ join: { state: 'not-ready' }, make: { state: 'not-ready' } }))).toEqual({
		kind: 'blocked',
		n: 2
	});
	expect(nextStep(view({ make: { state: 'not-ready' } }))).toEqual({ kind: 'soft', n: 1 });
	expect(nextStep(view({ sound: { state: 'needs-you' } }))).toEqual({ kind: 'soft', n: 1 });
	expect(nextStep(view({}))).toEqual({ kind: 'ready' });
	// Skipped tonight, or hidden on this phone, isn't "to fix" here.
	const hidden = listed(all({ make: { state: 'not-ready' }, test: { state: 'not-ready' } })).map((c) =>
		toView(c, ctx({ hiddenMine: (id) => id === 'make' }))
	);
	expect(toFix(hidden).map((v) => v.id)).toEqual(['test']);
});

test('H-04 §4: Skip for tonight is never a hard check; a box check takes the host or an admin; others anyone', () => {
	const guest = { isHost: false, isAdmin: false };
	expect(canHideForRoom({ id: 'join', box: true }, { isHost: true, isAdmin: true })).toBe(false);
	expect(canHideForRoom({ id: 'tv', box: false }, guest)).toBe(false);
	expect(canHideForRoom({ id: 'make', box: true }, guest)).toBe(false);
	expect(canHideForRoom({ id: 'make', box: true }, { isHost: true, isAdmin: false })).toBe(true);
	expect(canHideForRoom({ id: 'make', box: true }, { isHost: false, isAdmin: true })).toBe(true);
	expect(canHideForRoom({ id: 'test', box: false }, guest)).toBe(true);
});

function fake<T>(reply: ApiResult<T>) {
	const seen: [string, unknown][] = [];
	const send = async <U>(path: string, body?: unknown) => {
		seen.push([path, body]);
		return reply as unknown as ApiResult<U>;
	};
	return { seen, send };
}
const ok = { ok: true as const, data: {} };

test('H-04 §6: each fix is its request; Skip, its Undo and Ask go to the check', async () => {
	expect(fixRequest('tv', 'tv.pair')).toEqual({ path: '/api/room/checks/tv/recheck' });
	expect(fixRequest('test', 'test.play')).toEqual({ path: '/api/room/checks/test/recheck' });
	expect(fixRequest('sound', 'sound.test')).toEqual({ path: '/api/room/checks/sound/test' });
	expect(fixRequest('sound', 'sound.heard')).toEqual({ path: '/api/room/checks/sound/heard', body: { heard: true } });
	expect(fixRequest('tv', 'screens.fix')).toBeNull();
	const post = fake(ok);
	expect(await runFix('sound', 'sound.heard', post.send)).toBe(true);
	expect(post.seen).toEqual([['/api/room/checks/sound/heard', { heard: true }]]);
	const put = fake(ok);
	expect(await hideForRoom('make', true, put.send)).toBe(true);
	expect(await hideForRoom('make', false, put.send)).toBe(true);
	expect(put.seen).toEqual([
		['/api/room/checks/make/hidden', { hidden: true }],
		['/api/room/checks/make/hidden', { hidden: false }]
	]);
	const ask = fake(ok);
	expect(await askAdmin('make', ask.send)).toBe(true);
	expect(ask.seen).toEqual([['/api/room/checks/make/ask', {}]]);
	expect(await askAdmin('make', fake({ ok: false, code: 'forbidden', retryable: false }).send)).toBe(false);
});

test('D-39: Start the party; someone else starting first (409 stale) counts as started', async () => {
	const post = fake(ok);
	expect(await startParty(post.send)).toBe('started');
	expect(post.seen).toEqual([['/api/room/start', {}]]);
	expect(await startParty(fake({ ok: false, code: 'stale', retryable: false }).send)).toBe('started');
	expect(await startParty(fake({ ok: false, code: 'room_ended', retryable: false }).send)).toBe('ended');
	expect(await startParty(fake({ ok: false, code: 'network', retryable: true }).send)).toBe('failed');
});
