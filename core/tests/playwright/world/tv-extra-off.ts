// D-48 (TV-66): what the TV says when it turns an extra off for its frame rate. Shared by the specs that watch for it.
import type { Page } from '@playwright/test';

/** An init script: every `tv:extra-off` the page sends is recorded as it goes out (the socket opens before a test
 *  could listen). Pass it to `addInitScript`. */
export function recordSent() {
	const send = WebSocket.prototype.send;
	WebSocket.prototype.send = function (this: WebSocket, data) {
		if (typeof data === 'string' && data.includes('"tv:extra-off"'))
			((window as unknown as { extraOff?: string[] }).extraOff ??= []).push(data);
		return send.call(this, data);
	};
}

/** The `tv:extra-off` frames the page has sent so far. */
export const sentOf = (page: Page) =>
	page.evaluate(() =>
		((window as unknown as { extraOff?: string[] }).extraOff ?? []).map((s) => JSON.parse(s) as Record<string, unknown>)
	);
