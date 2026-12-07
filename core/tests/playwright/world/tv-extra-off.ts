// D-48 (TV-66): what the TV says when it turns an extra off for its frame rate. Shared by the specs that watch for it.
import type { Page } from '@playwright/test';

/** An init script: every `tv:extra-off` the page sends is recorded as it goes out (the socket opens before a test
 *  could listen), and so is every frame carrying a `tv.extras` delta the socket then receives. Pass it to
 *  `addInitScript`. */
export function recordSent() {
	const w = window as unknown as { extraOff?: string[]; extrasIn?: string[] };
	const send = WebSocket.prototype.send;
	const heard = new WeakSet<WebSocket>();
	WebSocket.prototype.send = function (this: WebSocket, data) {
		if (typeof data === 'string' && data.includes('"tv:extra-off"')) (w.extraOff ??= []).push(data);
		// A socket sends before the server answers an extra-off, so listening from its first send catches the answer.
		if (!heard.has(this)) {
			heard.add(this);
			this.addEventListener('message', (e) => {
				if (typeof e.data === 'string' && e.data.includes('"tv.extras"')) (w.extrasIn ??= []).push(e.data);
			});
		}
		return send.call(this, data);
	};
}

/** Whether the TV has received a `tv.extras` delta with `key` off: the room's broadcast after its extra-off. */
export const heardOff = (page: Page, key: string) =>
	page.evaluate((key) => {
		const find = (v: unknown): boolean =>
			Array.isArray(v)
				? v.some(find)
				: !!v &&
					typeof v === 'object' &&
					((v as { type?: string }).type === 'tv.extras'
						? !(v as { extras: Record<string, boolean> }).extras[key]
						: Object.values(v).some(find));
		return ((window as unknown as { extrasIn?: string[] }).extrasIn ?? []).some((s) => find(JSON.parse(s)));
	}, key);

/** The `tv:extra-off` frames the page has sent so far. */
export const sentOf = (page: Page) =>
	page.evaluate(() =>
		((window as unknown as { extraOff?: string[] }).extraOff ?? []).map((s) => JSON.parse(s) as Record<string, unknown>)
	);
