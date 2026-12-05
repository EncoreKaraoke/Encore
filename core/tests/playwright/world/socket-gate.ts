// A phone's socket with its messages to the phone held back on demand, so a probe can make a room update land late,
// or alone, in a chosen order. Route it BEFORE the page connects (before `goto`): only new sockets are routed.
import type { Page } from '@playwright/test';

export interface SocketGate {
	/** Queue the server's messages from now on. */
	hold(): void;
	/** How many messages are queued. */
	readonly count: number;
	/** Send the first `n` queued messages, still holding the rest and any new ones. */
	release(n: number): void;
	/** Send everything queued and stop holding. */
	open(): void;
}

export async function gateSocket(page: Page): Promise<SocketGate> {
	const queue: (string | Buffer)[] = [];
	let holding = false;
	let toPhone: (m: string | Buffer) => void = () => {};
	await page.routeWebSocket(/\/ws/, (ws) => {
		const server = ws.connectToServer();
		ws.onMessage((m) => server.send(m));
		toPhone = (m) => ws.send(m);
		server.onMessage((m) => {
			if (holding) queue.push(m);
			else ws.send(m);
		});
	});
	return {
		hold: () => void (holding = true),
		get count() {
			return queue.length;
		},
		release: (n) => {
			for (const m of queue.splice(0, n)) toPhone(m);
		},
		open: () => {
			holding = false;
			for (const m of queue.splice(0)) toPhone(m);
		}
	};
}

/** Starts recording which button under `selector` is pressed (`aria-pressed`), by its `data-value`, on every change. */
export async function recordPressed(page: Page, selector: string): Promise<() => Promise<string[]>> {
	await page.evaluate((sel) => {
		const w = window as unknown as { pressed: string[] };
		w.pressed = [];
		const root = document.querySelector(sel)!;
		new MutationObserver(() => {
			const on = root.querySelector('[aria-pressed="true"]')?.getAttribute('data-value') ?? '';
			if (w.pressed.at(-1) !== on) w.pressed.push(on);
		}).observe(root, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
	}, selector);
	return () => page.evaluate(() => (window as unknown as { pressed: string[] }).pressed);
}

/**
 * Two quick picks whose room updates land apart: tap `first`, wait until its update is queued (past the server's
 * 250 ms coalescing, so it's its own message), tap `second`, then let the first update land alone and the second
 * 400 ms later. Resolves once both PUTs have answered and both updates are delivered.
 */
export async function doubleTapWithLateUpdates(
	page: Page,
	gate: SocketGate,
	first: () => Promise<void>,
	second: () => Promise<void>
): Promise<void> {
	const answered: Promise<unknown>[] = [];
	page.on('response', (r) => {
		if (r.url().endsWith('/api/room/settings') && r.request().method() === 'PUT') answered.push(r.finished());
	});
	const poll = async (ok: () => boolean, what: string) => {
		for (let t = 0; t < 100 && !ok(); t++) await page.waitForTimeout(50);
		if (!ok()) throw new Error(`doubleTapWithLateUpdates: ${what} within 5 s`);
	};
	gate.hold();
	await first();
	await poll(() => answered.length === 1, 'no answer to the first PUT');
	await Promise.all(answered);
	await poll(() => gate.count > 0, 'no room update for the first pick');
	const firstUpdate = gate.count;
	await second();
	await poll(() => answered.length === 2, 'no answer to the second PUT');
	await Promise.all(answered);
	await poll(() => gate.count > firstUpdate, 'no room update for the second pick');
	gate.release(firstUpdate);
	await page.waitForTimeout(400);
	gate.open();
	await page.waitForTimeout(800);
}
