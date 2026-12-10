// #3809: the phone page redials on `visibilitychange` itself (shell/session.ts, since the session cookie can't be
// read), and PartyClient's own lifecycle listener runs right after it. One trip to the front must dial ONE socket:
// the client's listener sees the dial already in flight and leaves it, so nothing sent on it is dropped a second time.
import './svelte-module';
import { afterAll, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import type { PartySocket } from '$lib/party/client';
import type { RoomSnapshot } from '$lib/party/types';
import { at } from '$test';

// A DOM local to this file: PartyClient binds `visibilitychange`, `online` and `offline` only when one exists.
const win = new Window({ url: 'http://localhost/' });
const g = globalThis as unknown as Record<string, unknown>;
const before = { window: g.window, document: g.document };
g.window = win;
g.document = win.document;
afterAll(() => {
	for (const [k, v] of Object.entries(before)) {
		if (v === undefined) delete g[k];
		else g[k] = v;
	}
});

const { PartyStore } = await import('$lib/party/store.svelte');
const { PartyClient } = await import('$lib/party/client');

const S: RoomSnapshot = JSON.parse(readFileSync(at('tests/fixtures/party/arrive.json'), 'utf8')).snapshot;

class FakeSocket implements PartySocket {
	readyState = 0;
	onopen: (() => void) | null = null;
	onclose: ((ev?: { code?: number }) => void) | null = null;
	onmessage: ((ev: { data: string }) => void) | null = null;
	send() {}
	close() {
		this.readyState = 3;
	}
	open() {
		this.readyState = 1;
		this.onopen?.();
	}
}

test('one trip to the front dials one socket and drops the old one once, the page redialling first', () => {
	const store = new PartyStore();
	const sockets: FakeSocket[] = [];
	let drops = 0;
	const client = new PartyClient({
		role: 'phone',
		store,
		connect: () => {
			const s = new FakeSocket();
			sockets.push(s);
			return s;
		},
		onDrop: () => drops++,
		isVisible: () => true,
		isOnline: () => true,
		setTimeoutFn: () => 0,
		clearTimeoutFn: () => {}
	});
	// session.ts's listener is registered before the client opens and binds its own.
	const page = () => client.reconnectNow();
	win.document.addEventListener('visibilitychange', page);
	client.open();
	try {
		sockets.at(-1)!.open();
		sockets.at(-1)!.onmessage?.({ data: JSON.stringify({ t: 'snapshot', epoch: 'e1', rev: 1, room: S }) });
		expect(store.connection).toBe('online');
		const dialled = sockets.length;

		win.document.dispatchEvent(new win.Event('visibilitychange'));

		expect(sockets.length).toBe(dialled + 1);
		expect(drops).toBe(1);
	} finally {
		win.document.removeEventListener('visibilitychange', page);
		client.close();
	}
});

test("`online` on a socket still online tests it with a heartbeat, and doesn't redial it", () => {
	const store = new PartyStore();
	const sockets: FakeSocket[] = [];
	const sent: string[] = [];
	const client = new PartyClient({
		role: 'tv',
		store,
		connect: () => {
			const s = new FakeSocket();
			s.send = ((d: string) => void sent.push(d)) as never;
			sockets.push(s);
			return s;
		},
		isVisible: () => true,
		isOnline: () => true,
		setTimeoutFn: () => 0,
		clearTimeoutFn: () => {}
	});
	client.open();
	try {
		sockets.at(-1)!.open();
		sockets.at(-1)!.onmessage?.({ data: JSON.stringify({ t: 'snapshot', epoch: 'e1', rev: 1, room: S }) });
		const dialled = sockets.length;
		sent.length = 0;

		win.dispatchEvent(new win.Event('online'));
		expect(sockets.length).toBe(dialled);
		expect(sent.some((d) => JSON.parse(d).t === 'hb')).toBe(true);

		// Not online (the `offline` before it dropped the socket): the event redials.
		win.dispatchEvent(new win.Event('offline'));
		win.dispatchEvent(new win.Event('online'));
		expect(sockets.length).toBe(dialled + 1);
	} finally {
		client.close();
	}
});
