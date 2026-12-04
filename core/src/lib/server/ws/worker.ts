// role=worker sockets: the dial-home protocol, not room events. Workers are NOT room subscribers.

import type { WorkerCommand, WorkerMessage } from '../../contract';
import type { EncoreApp } from '../app';
import { HELLO_MAX_BYTES, WORKER_ID_MAX, validateWorkerMessage } from '../jobs/worker-hub';
import { releaseWorkerSocket } from '../jobs/worker-sockets';
import type { Ws } from './socket-data';

export function createWorkerChannel(app: EncoreApp) {
	const workerSockets = new Map<string, Ws>();
	// server.ts owns the transport: the WorkerHub calls app.toWorker(id, cmd).
	app.toWorker = (workerId: string, cmd: WorkerCommand) => {
		workerSockets.get(workerId)?.send(JSON.stringify(cmd));
	};

	// The frame is untrusted, so the log line carries the reason and at most a bounded id, never the frame.
	const refuse = (why: string, workerId?: string) =>
		console.warn(`[worker-ws] refused a frame${workerId ? ` from ${workerId.slice(0, WORKER_ID_MAX)}` : ''}: ${why}`);

	return {
		message(ws: Ws, raw: string | Buffer): void {
			let parsed: unknown;
			try {
				parsed = JSON.parse(String(raw));
			} catch {
				return;
			}
			// validateWorkerMessage MUST run before any field access: this family carries dispatch
			// authority and is reachable unauthenticated, so a malformed frame would throw out of here.
			const invalid = validateWorkerMessage(parsed);
			if (invalid !== null) return refuse(invalid);
			const msg = parsed as WorkerMessage;
			// DL-BLD-35: the first hello binds the socket to its id; nothing else may speak for a worker.
			const bound = ws.data.workerId;
			if (msg.type === 'worker:hello') {
				const bytes = typeof raw === 'string' ? Buffer.byteLength(raw) : raw.byteLength;
				if (bytes > HELLO_MAX_BYTES) return refuse(`hello of ${bytes} bytes, over ${HELLO_MAX_BYTES}`, msg.workerId);
				if (bound && bound !== msg.workerId) return refuse(`hello as ${msg.workerId} on a socket bound to ${bound}`);
				ws.data.workerId = msg.workerId;
				workerSockets.set(msg.workerId, ws);
			} else if (bound !== msg.workerId) {
				return refuse(
					bound ? `${msg.type} as ${msg.workerId} on a socket bound to ${bound}` : `${msg.type} before hello`
				);
			}
			app.workerHub.handle(msg);
		},

		close(ws: Ws): void {
			// In-flight jobs keep their lease and are reclaimed by the reaper at expiry, as for any worker
			// that silently died.
			// Only the CURRENT socket deregisters: a reconnect's hello can land before the old socket's close, and
			// that stale close must not forget the live worker (its heartbeats cannot bring it back).
			if (!ws.data.workerId) return;
			// Through the hub, so a worker taking the last copy of a capability with it re-tells "no maker".
			const workerId = ws.data.workerId;
			app.workerHub.workerLeft(() => releaseWorkerSocket(workerSockets, app.workers, workerId, ws));
			if (!app.workers.get(workerId)) app.savedWorkers.left(workerId, app.now());
		}
	};
}
