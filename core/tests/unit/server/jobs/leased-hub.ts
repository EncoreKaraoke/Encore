// A hub whose test worker stamps its frames the way a real one does (#3986): each job frame carries the lease of
// the `job:assign` that worker was sent, and a claim names each job's. Core refuses a lease-less frame for a job
// with an open attempt, so a test that speaks for a worker without stamping would only test that refusal. A hello
// that names no protocol is sent as core's, since core dispatches only to a worker that leases.
// Stale-run cases stay in attempt-lease.test.ts on a plain hub: this one stamps the latest lease, hiding stale ones.
import { WorkerHub, type WorkerHubDeps } from '$lib/server/jobs/worker-hub';
import { PROTOCOL, type WorkerMessage } from '$lib/contract';

/** A `WorkerHub` built from `deps` whose `handle` stamps an unstamped frame with its worker's last-assigned lease. */
export function leasedHub(deps: WorkerHubDeps): WorkerHub {
	const leases = new Map<string, string>();
	const hub = new WorkerHub({
		...deps,
		toWorker: (workerId, cmd) => {
			if (cmd.type === 'job:assign' && cmd.lease !== undefined) leases.set(`${workerId} ${cmd.jobId}`, cmd.lease);
			deps.toWorker(workerId, cmd);
		}
	});
	const handle = hub.handle.bind(hub);
	hub.handle = (msg) => handle(stamped(msg, (jobId) => leases.get(`${msg.workerId} ${jobId}`)));
	return hub;
}

function stamped(msg: WorkerMessage, leaseOf: (jobId: string) => string | undefined): WorkerMessage {
	if (msg.type === 'worker:hello') return msg.protocol === undefined ? { ...msg, protocol: PROTOCOL } : msg;
	if (msg.type === 'job:claim') {
		if (msg.leases !== undefined) return msg;
		const known = msg.jobIds.flatMap((id) => {
			const lease = leaseOf(id);
			return lease === undefined ? [] : [[id, lease] as const];
		});
		return { ...msg, leases: Object.fromEntries(known) };
	}
	if (!('jobId' in msg) || !msg.type.startsWith('job:') || ('lease' in msg && msg.lease !== undefined)) return msg;
	const lease = leaseOf(msg.jobId);
	return lease === undefined ? msg : ({ ...msg, lease } as WorkerMessage);
}
