// role=phone sockets' own frames: queue and player commands. Today's shapes until their D-items replace them
// (ENC-API-020, ENC-API-025). Reactions are a `cmd` (D-06, ws/room.ts).

import type { ClientEvent, ServerEvent } from '../../contract';
import type { EncoreApp } from '../app';
import { can } from '../capabilities';
import { handleQueueCommand, type HubDeps } from '../realtime/hub';
import { handlePlayerCommand, playSwapped, reconcileOnReady } from '../realtime/player';
import type { RoomChannel } from './room';
import type { Ws } from './socket-data';

export function createPhoneChannel(app: EncoreApp, room: RoomChannel) {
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
					break;
				}
				case 'player:command':
					// player:control requires only being IN the room; see src/lib/server/capabilities.ts.
					if (!can({ singerId: ws.data.singerId }, 'player:control')) break;
					handlePlayerCommand(evt.command, deps, sendToOrigin);
					break;
			}
		}
	};
}
