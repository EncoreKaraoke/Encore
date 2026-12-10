// ENC-ROOM-303, ENC-ROOM-304 (H-03 §3, §7; H-04 §3, §4, §6; D-13, D-14, D-39): Ready for tonight's view of each
// check, which next step shows before the party starts, who may skip a check, and what Start and each fix send.
import { expect, test } from 'bun:test';
import type { Check } from '$lib/contract';
import type { ApiResult } from '$lib/party/api';
import { t } from '$lib/copy';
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
import { fixRequest, startParty } from '$lib/client/room/check-actions';
import { SEP } from '$lib/copy/sep';

const AT = '2026-12-05T21:40:00';
const p = t.room.check;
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
	nameOf: (id) => (id === 'sam' ? 'Sam' : 'Someone'),
	...over
});
const all = (over: Partial<Record<Check['id'], Partial<Check>>> = {}) =>
	(['test', 'screens', 'tv', 'make', 'join', 'space', 'sound'] as const).map((id) => check(id, over[id]));

test('H-04 §3: the phone lists six checks in its order and never screens', () => {
	expect(listed(all()).map((c) => c.id)).toEqual([...CHECK_ORDER]);
	expect(CHECK_ORDER).not.toContain('screens');
});

test('H-04 §4 toView: asked (by name, or the box’s admin), hidden here, skipped tonight, TV down', () => {
	expect(hhmm(AT)).toBe('21:40');
	// The wire's `name` is a copy key; the row reads the phone's own words.
	expect(toView(check('join', { name: 'room.check.join.name' }), ctx()).name).toBe('Phones joining');
	const asked = toView(
		check('make', { state: 'not-ready', askedAdmin: { by: { singerId: 'sam' }, at: AT, admin: 'Ruth' } }),
		ctx()
	);
	// Lean (R5-71): the pill is the status, the line only what's wrong, and the reason opens under the row.
	expect(asked.line).toBe(`make line${SEP}Asked Ruth 21:40`);
	expect(asked.askedAdmin).toEqual({ by: 'Sam', at: '21:40' });
	expect(asked.details).toBe(p.make.detail);
	const anon = toView(
		check('make', { state: 'not-ready', askedAdmin: { by: { singerId: 'sam' }, at: AT, admin: null } }),
		ctx({ boxAdmin: 'Ruth' })
	);
	expect(anon.line).toBe(`make line${SEP}Asked the box's admin 21:40`);
	const mine = toView(check('test', { state: 'not-ready' }), ctx({ hiddenMine: () => true }));
	expect(mine).toMatchObject({ hiddenFor: 'me', line: `Hidden here${SEP}test line` });
	const skipped = toView(
		check('test', { state: 'not-ready', hiddenForRoom: { by: { singerId: 'sam' }, at: AT } }),
		ctx({ hiddenMine: () => true })
	);
	// Skipped for the room wins over this phone's own hide; the Skipped pill says it.
	expect(skipped).toMatchObject({ hiddenFor: 'room', line: '' });
	// A Ready row has no line, and the TV's pairing sentence is its details.
	expect(toView(check('sound'), ctx()).line).toBe('');
	expect(toView(check('tv', { state: 'not-ready' }), ctx())).toMatchObject({ line: '', details: 'tv line' });
	const down = toView(check('tv', { fix: { label: 'Pair', action: 'tv.pair' } }), ctx({ tvDown: true }));
	expect(down).toMatchObject({ state: 'not-ready', line: p.tv.down });
	expect(down.fix).toBeUndefined();
});

test('H-04 §4: a box check’s one fix is Ask its admin, by name when known', () => {
	const make = check('make', { state: 'not-ready', fix: { label: 'Fix', action: 'tv.pair' } });
	expect(toView(make, ctx({ boxAdmin: 'Ruth' })).fix).toEqual({ label: 'Ask Ruth', action: 'admin.ask' });
	expect(toView(make, ctx()).fix).toEqual({ label: "Ask the box's admin", action: 'admin.ask' });
	expect(toView(check('make'), ctx()).details).toBeUndefined();
});

test('#5274: on the admin’s own phone a box check opens its Admin page, never Ask', () => {
	const admin = ctx({ admin: true, boxAdmin: 'Ruth' });
	for (const [id, href] of [
		['join', '/admin/network'],
		['make', '/admin/workers'],
		['space', '/admin/storage']
	] as const)
		expect(toView(check(id, { state: 'not-ready' }), admin).fix).toEqual({
			label: 'Open in Admin',
			action: 'admin.open',
			href
		});
	expect(toView(check('join', { state: 'not-ready' }), admin).details).toContain('ENCORE_PUBLIC_ORIGIN');
	expect(toView(check('join', { state: 'not-ready' }), ctx()).details).not.toContain('ENCORE_PUBLIC_ORIGIN');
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
	// #5083 ruling: a soft check still Checking isn't to fix (Start the party, no badge); a hard one still Checking
	// blocks, as it isn't Ready yet.
	expect(nextStep(view({ space: { state: 'checking' } }))).toEqual({ kind: 'ready' });
	expect(nextStep(view({ join: { state: 'checking' } }))).toEqual({ kind: 'blocked', n: 1 });
	expect(nextStep(view({ tv: { state: 'checking' } }))).toEqual({ kind: 'blocked', n: 1 });
	// Skipped tonight, or hidden on this phone, isn't "to fix" here.
	const hidden = listed(all({ make: { state: 'not-ready' }, test: { state: 'not-ready' } })).map((c) =>
		toView(c, ctx({ hiddenMine: (id) => id === 'make' }))
	);
	expect(toFix(hidden).map((v) => v.id)).toEqual(['test']);
	// #5127: a check still checking isn't to fix yet, the same as the Now bar's count.
	expect(nextStep(view({ make: { state: 'checking' } }))).toEqual({ kind: 'ready' });
});

test('H-04 §4: Skip for tonight is never a hard check; a box check takes the host or an admin; others anyone', () => {
	const guest = { isHost: false, isAdmin: false };
	expect(canHideForRoom('tv', { isHost: true, isAdmin: true })).toBe(false);
	expect(canHideForRoom('join', { isHost: true, isAdmin: false })).toBe(false);
	expect(canHideForRoom('make', guest)).toBe(false);
	expect(canHideForRoom('make', { isHost: true, isAdmin: false })).toBe(true);
	expect(canHideForRoom('space', { isHost: false, isAdmin: true })).toBe(true);
	expect(canHideForRoom('test', guest)).toBe(true);
	expect(canHideForRoom('sound', null)).toBe(true);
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

test('H-04 §6: each fix is its request; Open Screens is a link, not a request', () => {
	expect(fixRequest('tv', 'tv.pair')).toEqual({ path: '/api/room/checks/tv/recheck' });
	// #5275: the test song has no fix, so no request.
	expect(fixRequest('test', 'test.play')).toBeNull();
	expect(fixRequest('sound', 'sound.test')).toEqual({ path: '/api/room/checks/sound/test' });
	expect(fixRequest('sound', 'sound.heard')).toEqual({ path: '/api/room/checks/sound/heard', body: { heard: true } });
	expect(fixRequest('tv', 'screens.fix')).toBeNull();
});

test('D-39: Start the party; someone else starting first (409 stale) counts as started; 410 is /ended', async () => {
	const post = fake(ok);
	expect(await startParty(post.send)).toBe('started');
	expect(post.seen).toEqual([['/api/room/start', {}]]);
	expect(await startParty(fake({ ok: false, code: 'stale', retryable: false }).send)).toBe('started');
	expect(await startParty(fake({ ok: false, code: 'room_ended', retryable: false }).send)).toBe('ended');
	expect(await startParty(fake({ ok: false, code: 'network', retryable: true }).send)).toBe('failed');
});
