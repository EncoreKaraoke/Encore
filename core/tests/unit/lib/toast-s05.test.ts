// S-05 Toast with Undo: where each Undo goes (§7), the stale check before tap (R3-01), and where the toast sits (§3).
import { test, expect } from 'bun:test';
import { undoSender } from '$lib/client/shell/undo-sender';
import { toasterPlace, type ToasterPlace } from '$lib/components/enc/toast/place';
import type { UndoToken } from '$lib/contract/ops';
import type { UndoResult } from '$lib/components/enc/toast/undo';
import { read } from '$test';

const TOKEN = 'tok' as unknown as UndoToken;

// `body` null: a page that isn't an API answer (a proxy's, while core starts); 'offline': no network at all.
function harness(status = 200, body: unknown = status < 300 ? { ok: true, data: {} } : null) {
	const sent: UndoToken[] = [];
	const calls: { url: string; method?: string; body?: unknown }[] = [];
	const locked: string[] = [];
	const line = new Set(['t1', 't2']);
	let stage: string | null = 't1';
	let reply: UndoResult = { ok: true };
	const send = undoSender({
		line: async (token) => (sent.push(token), reply),
		onStage: () => stage,
		inLine: (id) => line.has(id),
		locked: (control) => void locked.push(control),
		fetch: (async (url: string, init: RequestInit) => {
			calls.push({ url, method: init.method, body: init.body ? JSON.parse(String(init.body)) : undefined });
			if (body === 'offline') throw new TypeError('Failed to fetch');
			return new Response(body === null ? '<html>' : JSON.stringify(body), { status });
		}) as unknown as typeof fetch
	});
	return {
		send,
		sent,
		calls,
		locked,
		line,
		setStage: (s: string | null) => void (stage = s),
		setReply: (r: UndoResult) => void (reply = r)
	};
}

const tok = (kind: UndoToken['kind'], turnId: string) => ({ ...TOKEN, kind, turnId }) as UndoToken;

test('#5138 (G-21-AT-06): a Mine move undone says "Order put back"; other line Undos say nothing more', async () => {
	const h = harness();
	expect(await h.send({ kind: 'line', token: tok('move-mine', 't2') })).toEqual({ ok: true, said: 'Order put back' });
	expect(await h.send({ kind: 'line', token: tok('move', 't2') })).toEqual({ ok: true });
	h.setReply({ ok: false, why: 'that song has changed' });
	expect(await h.send({ kind: 'line', token: tok('move-mine', 't2') })).toEqual({
		ok: false,
		why: 'that song has changed'
	});
});

test('#4986: a line Undo for a song that left the line, or a step-out already back in it, is too late and never sent', async () => {
	const h = harness();
	expect(await h.send({ kind: 'line', token: tok('move', 'gone') })).toEqual({
		ok: false,
		why: 'that song has left the line'
	});
	expect(await h.send({ kind: 'line', token: tok('step-out', 't2') })).toEqual({
		ok: false,
		why: "you're back in the line"
	});
	expect(h.sent).toEqual([]);
	// A remove's turn is meant to be gone, and a step-out's still out: both go.
	expect(await h.send({ kind: 'line', token: tok('remove', 'gone') })).toEqual({ ok: true });
	expect(await h.send({ kind: 'line', token: tok('step-out', 'out') })).toEqual({ ok: true });
	expect(await h.send({ kind: 'line', token: tok('move', 't1') })).toEqual({ ok: true });
	expect(h.sent).toHaveLength(3);
});

test('#5311 (H-06 §11): a remove the server finds too late, the stage unchanged, says the song has left the line', async () => {
	const h = harness();
	h.setReply({ ok: false, why: 'the song has changed' });
	expect(await h.send({ kind: 'line', token: tok('remove', 'gone') })).toEqual({
		ok: false,
		why: 'that song has left the line'
	});
	expect(await h.send({ kind: 'line', token: tok('move', 't1') })).toEqual({ ok: false, why: 'the song has changed' });
});

test('#4985: an Undo the host locked opens C-24 for that control, and the toast just closes', async () => {
	const line = harness();
	line.setReply({ ok: false, locked: true });
	expect(await line.send({ kind: 'line', token: tok('remove', 'gone') })).toEqual({ ok: false, locked: true });
	expect(line.locked).toEqual(['line']);
	const locked = { ok: false, code: 'locked', retryable: false, detail: { host: 's1' } };
	for (const [kind, control] of [
		['crate', 'crates'],
		['person', 'people'],
		['screen', 'screens']
	] as const) {
		const h = harness(403, locked);
		expect(await h.send({ kind, id: 'x', undo: 'u' })).toEqual({ ok: false, locked: true });
		expect(h.locked).toEqual([control]);
	}
	const phase = harness(403, locked);
	expect(await phase.send({ kind: 'phase', phase: 'peak' })).toEqual({ ok: false, locked: true });
	expect(phase.locked).toEqual(['phases']);
});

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

test("H-08-AT-07: a phase switch's Undo puts the phase it left and Auto back in one PUT; a refusal throws", async () => {
	const h = harness();
	expect(await h.send({ kind: 'phase', phase: 'peak' })).toEqual({ ok: true });
	expect(h.calls).toEqual([
		{ url: '/api/room/phase', method: 'PUT', body: { phase: 'peak', mode: 'auto', hold: true } }
	]);
	const refused = harness(403);
	await expect(refused.send({ kind: 'phase', phase: 'peak' })).rejects.toThrow();
	expect(refused.calls).toHaveLength(1);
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
	const expired = { ok: false, code: 'undo_expired', retryable: false };
	expect(await harness(410, expired).send({ kind: 'crate', id: 'c', undo: 'u' })).toEqual({
		ok: false,
		why: 'the song has changed'
	});
	// H-07 §5 (#4821): a removed person's Undo past its window says their songs have left the line.
	expect(await harness(410, expired).send({ kind: 'person', id: 's9', undo: 'u' })).toEqual({
		ok: false,
		why: 'their songs have left the line'
	});
	expect(harness(500).send({ kind: 'crate', id: 'c', undo: 'u' })).rejects.toThrow();
	// #3979: no network, or a page that isn't an API answer while core starts, is Couldn't save too.
	for (const h of [harness(200, 'offline'), harness(503)]) {
		await expect(h.send({ kind: 'playlist', id: 'p', undo: 'u' })).rejects.toThrow();
		await expect(h.send({ kind: 'phase', phase: 'peak' })).rejects.toThrow();
	}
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
		},
		// #5381: the room above the dock, down from space.3xs under the safe area, so a tall toast never leaves the top.
		room: 'calc(100dvh - var(--dock-h, 0px) - var(--enc-space-xs) - var(--enc-space-3xs) - env(safe-area-inset-top, 0px))'
	});
	expect(toasterPlace('dock', true).offset.bottom).toBe('calc(88dvh + var(--enc-space-xs))');
	// #4480: the room a toast fits in above the drawer, down from space.3xs.
	expect(toasterPlace('dock', true).room).toBe('calc(12dvh - var(--enc-space-xs) - var(--enc-space-3xs))');
	// A sheet still up: at the top, clear of its footer button; over the drawer's Room sheet too. Wide keeps its place.
	expect(toasterPlace('dock', false, false, true)).toEqual(toasterPlace('top', false));
	expect(toasterPlace('dock', true, false, true).position).toBe('top-center');
	expect(toasterPlace('dock', false, true, true).position).toBe('bottom-left');
	expect(toasterPlace('top', false)).toEqual({
		position: 'top-center',
		// #2792: under the moment's top row (8 px padding, 56 px row), so the toast never covers Back or the title; #5194:
		// lower still by the moment's own drop (G-02's code field).
		offset: {
			top: 'calc(env(safe-area-inset-top, 0px) + var(--enc-space-xs) * 2 + var(--enc-size-action) + var(--enc-toast-drop, 0px))',
			left: 'var(--enc-space-sm)',
			right: 'var(--enc-space-sm)'
		}
	});
});

test('ENC-NGW-002 (AT-W-06): the canvas puts the toast just above the band at the centre’s left edge, at most 24rem', () => {
	const slot: ToasterPlace = {
		position: 'bottom-left',
		offset: {
			bottom: 'calc(var(--dock-h, 0px) + var(--conn-h, 0px) + var(--enc-space-xs))',
			left: 'var(--enc-space-base)',
			right: 'var(--enc-space-sm)'
		},
		width: 'min(100% - var(--enc-space-base) * 2, 24rem)'
	};
	expect(toasterPlace('canvas', false, true)).toEqual(slot);
	// No drawer and no bottom sheet on the canvas move it.
	expect(toasterPlace('canvas', true, true, true)).toEqual(slot);
	// Under 37.5em (client) is the phone shell, and its toast is the dock's.
	expect(toasterPlace('canvas', true, false)).toEqual(toasterPlace('dock', true, false));
	expect(toasterPlace('canvas', false, false, true)).toEqual(toasterPlace('top', false));
	// A full-screen moment keeps its toast at the top at every size.
	expect(toasterPlace('top', false, true).position).toBe('top-center');
	// ENC-NGW-001: neither shell has a rail any more (the canvas has none, and the phone shell stops at 37.5em), so the
	// shells' sheet sets no rail width and the toast's falls back to 0.
	expect(read('src/lib/client/shell/shell.css')).not.toContain('--enc-rail-w');
});

test('C-TST-01: the admin (`dock`) puts a wide toast at the page content’s lead past its rail, 1.3 phones wide', () => {
	// The content's column, not the window: `100%` of the fixed toaster leaves out a scrollbar `100vw` would count.
	const col = '(100% - var(--enc-rail-w, 0px))';
	expect(toasterPlace('dock', false, true)).toEqual({
		position: 'bottom-left',
		offset: {
			bottom: 'calc(var(--dock-h, 0px) + var(--enc-space-xs))',
			left: `calc(var(--enc-rail-w, 0px) + max(var(--enc-space-xl), (${col} - var(--enc-size-content)) / 2))`,
			right: 'var(--enc-space-sm)'
		},
		width: `min(${col} - var(--enc-space-sm) * 2, var(--enc-size-phone) * 1.3)`
	});
	// The side panel narrows the page column, so the content's lead (and the toast's room) leaves it out too.
	const sided = toasterPlace('dock', true, true);
	expect(sided.offset.left).toContain('(100% - var(--enc-rail-w, 0px) - var(--enc-size-panel))');
	expect(sided.width).toContain('(100% - var(--enc-rail-w, 0px) - var(--enc-size-panel))');
});
