// S-01 §6: a tap on a soft-disabled control while offline toasts "Reconnecting… try again in a moment". `reason.ts`
// is loaded on the tap, as C8's Button does, so a control that only might toast keeps the toaster out of its imports
// (and out of the SSR unit tests that render it). EncToaster fetches it as the page mounts, so a first visit that goes
// offline before the service worker holds it still has it for the tap.

/** KitWords' `tapOffline`, held here by `setKitWords`: these run on a tap, outside any component's context. */
let line: string | null = null;
export const setOfflineLine = (s: string): void => void (line = s);

/** The connection's reason. Throws with no shell above to set it, rather than toasting a made-up line. */
export function offlineLine(): string {
	if (line === null) throw new Error('tap-offline needs KitWords: set them with setKitWords in the shell');
	return line;
}

/** `reason.ts`'s REASON_GAP_MS, held here too: the fallback runs exactly when that chunk failed to load. */
const GAP_MS = 1500;
let fellBackAt = -Infinity;

/** A dimmed control's reason as a toast: `reason`, or the connection's when there is none. A failed import stays
 *  failed, so offline before the chunk came the toast goes out without it (#5757), from the page's own toast module,
 *  as `tapReason` would: at most one each 1.5 s, the connection's with its Wifi icon when that loads. */
export function tapReasonSoon(reason?: string): void {
	const now = Date.now();
	void import('./reason').then(
		(r) => (reason ? r.tapReason(reason, undefined, now) : r.tapOffline(now)),
		() => {
			if (now - fellBackAt < GAP_MS) return;
			fellBackAt = now;
			const icon = reason ? Promise.resolve(null) : import('../icons/Wifi.svelte').catch(() => null);
			return Promise.all([import('../toast/toast'), icon]).then(([{ toast }, wifi]) =>
				toast.info(reason ?? offlineLine(), wifi ? { icon: wifi.default } : {})
			);
		}
	);
}

export const tapOfflineSoon = (): void => tapReasonSoon();
