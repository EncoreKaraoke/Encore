// role=worker sockets: the dial-home protocol, not room events. Workers are NOT room subscribers.

import type { WorkerCommand, WorkerMessage } from '../../contract';
import type { EncoreApp } from '../app';
import { guarded } from '../guarded';
import { HELLO_MAX_BYTES, WORKER_ID_MAX, validateWorkerMessage } from '../jobs/worker-wire';
import { releaseWorkerSocket } from '../jobs/worker-sockets';
import type { Ws } from './socket-data';

export function createWorkerChannel(app: EncoreApp) {
	const workerSockets = new Map<string, Ws>();
	// server.ts owns the transport: the WorkerHub calls app.toWorker(id, cmd).
	app.toWorker = (workerId: string, cmd: WorkerCommand) => {
		workerSockets.get(workerId)?.send(JSON.stringify(cmd));
	};

	// The frame is untrusted, so a log line carries the reason and bounded, quoted ids (one line each), never the frame.
	const id = (workerId: string) => JSON.stringify(workerId.slice(0, WORKER_ID_MAX));
	const refuse = (why: string) => console.warn(`[worker-ws] refused a frame: ${why}`);
	// #3808: a hub that throws applying a frame (SQLITE_BUSY) is logged; the socket and the server carry on.
	const handle = guarded('worker-ws', (msg: WorkerMessage) => app.workerHub.handle(msg));

	return {
		message(ws: Ws, raw: string | Buffer): void {
			// A socket's first frame must be its hello, so an oversize one is refused before it is parsed.
			const bytes = typeof raw === 'string' ? Buffer.byteLength(raw) : raw.byteLength;
			if (!ws.data.workerId && bytes > HELLO_MAX_BYTES)
				return refuse(`first frame of ${bytes} bytes, over the ${HELLO_MAX_BYTES} a hello may be`);
			let parsed: unknown;
			try {
				parsed = JSON.parse(String(raw));
			} catch {
				return refuse('not JSON');
			}
			// validateWorkerMessage MUST run before any field access: this family carries dispatch
			// authority and is reachable unauthenticated, so a malformed frame would throw out of here.
			const invalid = validateWorkerMessage(parsed);
			if (invalid !== null) return refuse(invalid);
			const msg = parsed as WorkerMessage;
			// DL-BLD-35: the first hello binds the socket to its id; nothing else may speak for a worker.
			const bound = ws.data.workerId;
			if (msg.type === 'worker:hello') {
				if (bytes > HELLO_MAX_BYTES)
					return refuse(`hello from ${id(msg.workerId)} of ${bytes} bytes, over ${HELLO_MAX_BYTES}`);
				if (bound && bound !== msg.workerId)
					return refuse(`hello as ${id(msg.workerId)} on a socket bound to ${id(bound)}`);
				ws.data.workerId = msg.workerId;
				workerSockets.set(msg.workerId, ws);
			} else if (!bound) {
				return refuse(`${msg.type} before hello`);
			} else if (bound !== msg.workerId) {
				return refuse(`${msg.type} as ${id(msg.workerId)} on a socket bound to ${id(bound)}`);
			} else if (workerSockets.get(bound) !== ws) {
				// A newer socket said hello as this id: only that one speaks for it now.
				return refuse(`${msg.type} as ${id(bound)} from a socket a newer hello replaced`);
			}
			handle(msg);
		},

		close(ws: Ws): void {
			// In-flight jobs keep their lease and are reclaimed by the reaper at expiry, as for any worker
			// that silently died.
			// Only the CURRENT socket deregisters: a reconnect's hello can land before the old socket's close, and
			// that stale close must not forget the live worker (its heartbeats cannot bring it back).
			if (!ws.data.workerId) return;
			// Through the hub, so a worker taking the last copy of a capability with it re-tells "no maker".
			const workerId = ws.data.workerId;
			app.workerHub.workerLeft(() => releaseWorkerSocket(workerSockets, app.workers, workerId, ws), workerId);
			if (!app.workers.get(workerId)) app.savedWorkers.left(workerId, app.now());
		}
	};
}
