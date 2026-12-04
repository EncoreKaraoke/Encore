// ADM-SH-18: the admin channel's deltas land through the party's coalescer at 250 ms, so at most 4 applies a second.
// A worker's add and remove share a key, so the later wins; patches in one window merge; nothing skips the wait.
import type { AdminDelta } from '$lib/contract';
import { createKeyedCoalescer } from '$lib/party/coalesce';

/** motion.coalesce (01 §4.4), the same window as the phone's. */
export const ADMIN_COALESCE_MS = 250;

function keyOf(d: AdminDelta): string {
	switch (d.type) {
		case 'admin.worker':
			return `worker:${d.worker.id}`;
		case 'admin.worker-remove':
			return `worker:${d.id}`;
		case 'admin.test':
			return `test:${d.testId}:${d.step.job}`;
		default:
			return d.type;
	}
}

function merge(prev: AdminDelta | undefined, d: AdminDelta): AdminDelta {
	if (prev?.type === 'admin.patch' && d.type === 'admin.patch') return { ...d, patch: { ...prev.patch, ...d.patch } };
	return d;
}

export function createAdminCoalescer(apply: (batch: AdminDelta[]) => void, flushMs = ADMIN_COALESCE_MS) {
	return createKeyedCoalescer(flushMs, apply, { keyOf, merge });
}
