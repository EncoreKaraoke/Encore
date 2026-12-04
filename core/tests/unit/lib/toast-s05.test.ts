// S-05 Toast with Undo: where each Undo goes (§7), the stale check before tap (R3-01), and where the toast sits (§3).
import { test, expect } from 'bun:test';
import { undoSender } from '$lib/client/shell/undo-sender';
import { toasterPlace } from '$lib/components/enc/toast/place';
import type { UndoToken } from '$lib/contract/ops';

const TOKEN = 'tok' as unknown as UndoToken;

function harness(status = 200) {
	const sent: UndoToken[] = [];
	const calls: { url: string; method?: string; body?: unknown }[] = [];
	let stage: string | null = 't1';
	const send = undoSender({
		line: async (token) => (sent.push(token), { ok: true }),
		onStage: () => stage,
		fetch: async (url, init) => {
			calls.push({ url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined });
			return new Response('{}', { status });
		}
	});
	return { send, sent, calls, setStage: (s: string | null) => void (stage = s) };
}

test('S-05-AT-05: a line Undo goes through the socket while the same song is on stage; after a change, too late, and nothing is sent', async () => {
	const h = harness();
	expect(await h.send({ kind: 'line', token: TOKEN, onStage: 't1' })).toEqual({ ok: true });
	expect(h.sent).toEqual([TOKEN]);
	h.setStage('t2');
	expect(await h.send({ kind: 'line', token: TOKEN, onStage: 't1' })).toEqual({
		ok: false,
		why: 'the song has changed'
	});
	expect(h.sent).toHaveLength(1);
	// A toast made with nothing on stage is stale once a song starts; one that carries no stage is never checked.
	expect(await h.send({ kind: 'line', token: TOKEN, onStage: null })).toMatchObject({ ok: false });
	expect(await h.send({ kind: 'line', token: TOKEN })).toEqual({ ok: true });
});

test('S-05 §7: a playlist, crate, person or screen Undo posts its undo token to that thing’s restore', async () => {
	const h = harness();
	await h.send({ kind: 'playlist', id: 'pl-road', undo: 'u1' });
	await h.send({ kind: 'crate', id: 'cr 1', undo: 'u2' });
	await h.send({ kind: 'person', id: 's9', undo: 'u3' });
	await h.send({ kind: 'screen', id: 'tv1', undo: 'u4' });
	expect(h.calls).toEqual([
		{ url: '/api/me/playlists/pl-road/restore', method: 'POST', body: { undo: 'u1' } },
		{ url: '/api/room/crates/cr%201/restore', method: 'POST', body: { undo: 'u2' } },
		{ url: '/api/room/people/s9/restore', method: 'POST', body: { undo: 'u3' } },
		{ url: '/api/room/screens/tv1/restore', method: 'POST', body: { undo: 'u4' } }
	]);
});

test('S-05 §5: a restore past its window (410) is too late; any other failure is the toast’s Couldn’t save', async () => {
	expect(await harness(410).send({ kind: 'crate', id: 'c', undo: 'u' })).toEqual({
		ok: false,
		why: 'the song has changed'
	});
	expect(harness(500).send({ kind: 'crate', id: 'c', undo: 'u' })).rejects.toThrow();
	// The night's Undo is H-09's own button (D-23), never a toast's.
	expect(harness().send({ kind: 'night', undo: 'u' })).rejects.toThrow();
});

test('S-05-AT-01/AT-09: above the dock, above the drawer’s top edge while it is open, at the top in a moment', () => {
	expect(toasterPlace('dock', false)).toEqual({
		position: 'bottom-center',
		offset: {
			bottom: 'calc(var(--dock-h, 0px) + var(--enc-space-xs))',
			left: 'var(--enc-space-sm)',
			right: 'var(--enc-space-sm)'
		}
	});
	expect(toasterPlace('dock', true).offset.bottom).toBe('calc(88dvh + var(--enc-space-xs))');
	expect(toasterPlace('top', false)).toEqual({
		position: 'top-center',
		offset: { top: 'var(--enc-size-tap)', left: 'var(--enc-space-sm)', right: 'var(--enc-space-sm)' }
	});
});
