// ENC-API-135 (D-35) old-UI shims: the old You page's leave cost, Leave, Log out, Keep and Delete my history reach
// the D-35 endpoints through legacy-adapter.ts, and nothing it calls is a deleted path.
import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { at } from '$test';
import {
	legacyDeleteHistory,
	legacyLeave,
	legacyLeaveCost,
	legacyLogOut,
	legacyPhoneZone,
	legacySetRecording,
	legacyYourSongs,
	type LegacyEntry
} from '$lib/ws/legacy-adapter';

const realFetch = globalThis.fetch;
afterEach(() => {
	globalThis.fetch = realFetch;
});

function record(reply: (url: string) => unknown = () => ({ ok: true, data: {} })) {
	const calls: { url: string; method: string; body?: string }[] = [];
	globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
		calls.push({ url, method: init.method ?? 'GET', ...(init.body ? { body: String(init.body) } : {}) });
		return new Response(JSON.stringify(reply(url)));
	}) as unknown as typeof fetch;
	return calls;
}

const entry = (id: string, singerId: string, status: LegacyEntry['status']) =>
	({ id, singerId, status, mediaId: 'm', rotationSeq: 0, addedAt: 0 }) as LegacyEntry;

test('the old Your songs list takes each song’s last key and guide from the page load’s prefs (#2476)', async () => {
	const song = (id: string) => ({ id, title: id, artist: 'A', signColour: 'pink' });
	record((url) =>
		url.endsWith('/tonight')
			? { ok: true, data: { mine: [{ song: song('m1') }, { song: song('m2') }] } }
			: { ok: true, data: { keep: true, count: 0, nights: [] } }
	);
	const songs = await legacyYourSongs({ m1: { keyShift: -2, guideLevel: 0.5 } });
	expect(songs?.find((s) => s.mediaId === 'm1')).toMatchObject({ keyShift: -2, guideLevel: 0.5 });
	expect(songs?.find((s) => s.mediaId === 'm2')).toMatchObject({ keyShift: null, guideLevel: null });
});

test('the leave cost is removableOnLeave’s count from the line the phone holds; no singer is unknown', () => {
	const line = [
		entry('a', 'maya', 'playing'),
		entry('b', 'maya', 'queued'),
		entry('c', 'maya', 'done'),
		entry('d', 'theo', 'queued'),
		entry('e', 'maya', 'held')
	];
	expect(legacyLeaveCost(line, 'maya', true)).toEqual({ queuedCount: 2, hasPlaying: true });
	expect(legacyLeaveCost(line, 'theo', true)).toEqual({ queuedCount: 1, hasPlaying: false });
	expect(legacyLeaveCost(line, undefined, true)).toBeNull();
	// Before the socket's first line lands, an empty line is unknown, not zero.
	expect(legacyLeaveCost([], 'maya', false)).toBeNull();
});

test('Leave, Log out and Delete my history go to the D-35 paths', async () => {
	const calls = record();
	await legacyLeave();
	await legacyLogOut();
	await legacyDeleteHistory();
	expect(calls).toEqual([
		{ url: '/api/room/leave', method: 'POST' },
		{ url: '/api/me/session', method: 'DELETE' },
		{ url: '/api/me/history', method: 'DELETE' }
	]);
});

test('"Don\'t keep my nights" is PUT …/keep with keep = recording, read back as the stored value or null', async () => {
	const calls = record(() => ({ ok: true, data: { keep: false } }));
	expect(await legacySetRecording(false)).toBe(false);
	expect(calls).toEqual([{ url: '/api/me/nights/keep', method: 'PUT', body: '{"keep":false}' }]);
	globalThis.fetch = (async () => new Response('{}', { status: 429 })) as unknown as typeof fetch;
	expect(await legacySetRecording(true)).toBeNull();
});

test('the phone zone is told with ?tz= on the list, the only way core learns encore_tz', async () => {
	const calls = record();
	expect(await legacyPhoneZone('Pacific/Kiritimati')).toBe(true);
	expect(calls).toEqual([{ url: '/api/me/nights?tz=Pacific%2FKiritimati', method: 'GET' }]);
});

test('the old You page calls no endpoint D-35 deleted, and marks each call it moved', () => {
	const page = readFileSync(at('src/routes/(phone)/settings/you/+page.svelte'), 'utf8');
	for (const gone of ["'/api/leave'", '/api/account/session', "fetch('/api/me/nights'", 'recording: want'])
		expect(page).not.toContain(gone);
	for (const call of ['legacyLeave()', 'legacyLogOut()', 'legacyDeleteHistory()', 'legacySetRecording(want)'])
		expect(page).toMatch(new RegExp(`${call.replace(/[()]/g, '\\$&')}.*// shim: legacy-adapter`));
});
