// The page's one ops queue, held apart from session.ts so a module session.ts imports (build-reload, duet toasts)
// can read it without importing session.ts back: a value import cycle (#5852).
import type { OpQueue } from '$lib/party/ops';

let queue: OpQueue | null = null;

/** The page's ops queue, once connectParty() has run. */
export const ops = (): OpQueue | null => queue;

/** session.ts's connectParty(), once per page. */
export function setOps(q: OpQueue): void {
	queue = q;
}
