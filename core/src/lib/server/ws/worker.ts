// role=worker sockets: the dial-home protocol, not room events. Workers are NOT room subscribers.

import type { WorkerCommand, WorkerMessage } from '../../contract';
import type { EncoreApp } from '../app';
import { validateWorkerMessage } from '../jobs/worker-hub';
import { releaseWorkerSocket } from '../jobs/worker-sockets';
import type { Ws } from './socket-data';

export function createWorkerChannel(app: EncoreApp) {
	const workerSockets = new Map<string, Ws>();
	// server.ts owns the transport: the WorkerHub calls app.toWorker(id, cmd).
	app.toWorker = (workerId: string, cmd: WorkerCommand) => {
		workerSockets.get(workerId)?.send(JSON.stringify(cmd));
	};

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
			if (validateWorkerMessage(parsed) !== null) return;
			const msg = parsed as WorkerMessage;
			// Remembered so disconnect can deregister and free its slots.
			if ('workerId' in msg && msg.workerId) {
				ws.data.workerId = msg.workerId;
				workerSockets.set(msg.workerId, ws);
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
