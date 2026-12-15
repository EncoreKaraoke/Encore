// S-01 §6: a tap on a soft-disabled control while offline toasts "Reconnecting… try again in a moment". `reason.ts`
// is loaded on the tap, as C8's Button does, so a control that only might toast keeps the toaster out of its imports
// (and out of the SSR unit tests that render it). EncToaster fetches it as the page mounts, so a first visit that goes
// offline before the service worker holds it still has it for the tap.
import { t } from '$lib/copy';

/** A dimmed control's reason as a toast: `reason`, or the connection's when there is none. A failed import stays
 *  failed, so offline before the chunk came the toast goes out without it (#5757), from the page's own toast module. */
export function tapReasonSoon(reason?: string): void {
	const now = Date.now();
	void import('./reason').then(
		(r) => (reason ? r.tapReason(reason, undefined, now) : r.tapOffline(now)),
		() => import('../toast/toast').then(({ toast }) => toast.info(reason ?? t.state.conn.tapToast))
	);
}

export const tapOfflineSoon = (): void => tapReasonSoon();
