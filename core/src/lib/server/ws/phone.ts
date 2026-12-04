// role=phone sockets' own frames: queue commands. Today's shape until D-04 replaces it (ENC-API-020). Reactions and the
// playback ops are `cmd`s (D-06, D-05, ws/room.ts).

import type { ClientEvent, ServerEvent } from '../../contract';
import type { EncoreApp } from '../app';
import { handleQueueCommand, type HubDeps } from '../realtime/hub';
import { playSwapped, reconcileOnReady } from '../realtime/player';
import type { RoomChannel } from './room';
import type { Ws } from './socket-data';

export function createPhoneChannel(_app: EncoreApp, room: RoomChannel) {
	return {
		message(ws: Ws, evt: ClientEvent, deps: HubDeps): void {
			const sendToOrigin = (e: ServerEvent) => room.sendTo(ws, e);
			switch (evt.type) {
				case 'queue:command': {
					const applied = handleQueueCommand(evt.command, deps, sendToOrigin);
					// D-11: a failed turn's new song plays at once while its failure still holds the stage.
					if (applied && evt.command.op.op === 'line.swap') playSwapped(deps, evt.command.op.id);
					// reconcileOnReady owns the decision. Its tail emitNowPlaying fires exactly once per
					// command, so this call site must never also emit one.
					reconcileOnReady(deps);
					// A queue change can move membership exactly as a socket can (see AWAY_GRACE).
					room.refreshMembership();
					// The burst is published: the sender's ack goes out now, everyone else's frame still waits its window.
					room.flushTo(ws);
					break;
				}
			}
		}
	};
}
