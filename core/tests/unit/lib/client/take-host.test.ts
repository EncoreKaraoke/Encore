// ENC-HOST-422 (C-22 §5, §7, D-02, D-40): Take host's views and its writes as outcomes.
import { expect, test } from 'bun:test';
import { ROOM_CONTROLS, type HostState } from '$lib/contract/roles';
import { askHost, lockCount, sinceTime, takeHost, takeHostView, undoTakeHost } from '$lib/client/host/take-host';

const host = (singerId: string, over: Partial<HostState> = {}): HostState => ({
	by: { singerId },
	since: '2026-12-05T22:35:00',
	locks: [],
	all: false,
	...over
});

test('C-22 §5: no host, someone else (away past grace too), or you', () => {
	expect(takeHostView(null, 's-sam')).toBe('none');
	expect(takeHostView(host('s-alex'), 's-sam')).toBe('other');
	expect(takeHostView(host('s-alex', { away: { since: '', opensAt: '' } }), 's-sam')).toBe('other');
	expect(takeHostView(host('s-sam'), 's-sam')).toBe('you');
	expect(takeHostView(host('s-sam'), null)).toBe('other');
});

test('C-22 §3: the locks counted, Lock everything as every switch C-23 shows', () => {
	expect(lockCount(host('a', { locks: ['skip', 'line'] }))).toBe(2);
	expect(lockCount(host('a', { locks: ['skip'], all: true }))).toBe(9);
	// `sound` has no switch yet (#5674's UI part), so it is not counted.
	expect(lockCount(host('a', { locks: ['skip', 'sound'] }))).toBe(1);
	expect(ROOM_CONTROLS).toContain('sound');
	expect(sinceTime('2026-12-05T09:05:00')).toBe('09:05');
});

test('#3024: a missing or unreadable time is no time, never "NaN:NaN" (C-07 with no phase picked)', () => {
	expect(sinceTime('')).toBe('');
	expect(sinceTime(undefined)).toBe('');
	expect(sinceTime('not a time')).toBe('');
	// A room with no phase picked sends the epoch (`iso(0)`).
	expect(sinceTime(new Date(0).toISOString())).toBe('');
});

test('C-22 §7: Take host is ok, 409 host_taken names the winner, anything else is a failure', async () => {
	const me = host('s-sam');
	const seen: [string, unknown][] = [];
	const ok = async <T>(path: string, body?: unknown) =>
		(seen.push([path, body]), { ok: true, data: { host: me } as T }) as never;
	expect(await takeHost(ok)).toEqual({ kind: 'took', host: me });
	expect(seen).toEqual([['/api/room/host', {}]]);
	const taken = async () => ({ ok: false, code: 'host_taken', detail: { host: 's-alex' }, retryable: false }) as never;
	expect(await takeHost(taken)).toEqual({ kind: 'taken', hostId: 's-alex' });
	const net = async () => ({ ok: false, code: 'network', retryable: true }) as never;
	expect(await takeHost(net)).toEqual({ kind: 'failed' });
});

test('D-40: Ask sends control host; a cooldown reads as asked; Undo is the DELETE', async () => {
	const seen: [string, unknown][] = [];
	const ok = async (path: string, body?: unknown) => (seen.push([path, body]), { ok: true, data: {} }) as never;
	expect(await askHost(ok)).toBe('asked');
	expect(seen).toEqual([['/api/room/host/ask', { control: 'host' }]]);
	expect(await askHost(async () => ({ ok: false, code: 'cooldown', retryable: false }) as never)).toBe('asked');
	expect(await askHost(async () => ({ ok: false, code: 'internal', retryable: true }) as never)).toBe('failed');
	expect(await undoTakeHost(ok)).toBe(true);
	expect(seen.at(-1)).toEqual(['/api/room/host', {}]);
});

test('#5311: a second Ask while one is out sends nothing and is busy; once it answers, Ask sends again', async () => {
	let sent = 0;
	let answer: () => void = () => {};
	const slow = (() => (sent++, new Promise((r) => (answer = () => r({ ok: true, data: {} }))))) as never;
	const first = askHost(slow);
	expect(await askHost(slow)).toBe('busy');
	answer();
	expect(await first).toBe('asked');
	expect(sent).toBe(1);
	expect(await askHost(async () => (sent++, { ok: true, data: {} }) as never)).toBe('asked');
	expect(sent).toBe(2);
});
