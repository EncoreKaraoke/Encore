// role=phone sockets' own frames: queue commands, player commands and reactions. Today's shapes until their D-items
// replace them (ENC-API-020, ENC-API-025, ENC-API-030).

import type { ClientEvent, ServerEvent } from '../../contract';
import type { EncoreApp } from '../app';
import { can } from '../capabilities';
import { handleQueueCommand, type HubDeps } from '../realtime/hub';
import { handlePlayerCommand, reconcileOnReady } from '../realtime/player';
import { createReactionLimiter, handleReaction } from '../realtime/reactions';
import type { RoomChannel } from './room';
import type { Ws } from './socket-data';

export function createPhoneChannel(app: EncoreApp, room: RoomChannel) {
	const state = app.state;
	// One bucket per singer for `room:react`, shared across that singer's sockets so a second tab buys no extra taps.
	const reactionLimiter = createReactionLimiter(() => app.now());

	return {
		message(ws: Ws, evt: ClientEvent, deps: HubDeps): void {
			const sendToOrigin = (e: ServerEvent) => room.sendTo(ws, e);
			switch (evt.type) {
				case 'queue:command':
					handleQueueCommand(evt.command, deps, sendToOrigin);
					// reconcileOnReady owns the decision. Its tail emitNowPlaying fires exactly once per
					// command, so this call site must never also emit one.
					reconcileOnReady(deps);
					// A queue change can move membership exactly as a socket can (see AWAY_GRACE).
					room.refreshMembership();
					break;
				case 'player:command':
					// player:control requires only being IN the room; see src/lib/server/capabilities.ts.
					if (!can({ singerId: ws.data.singerId }, 'player:control')) break;
					handlePlayerCommand(evt.command, deps, sendToOrigin);
					break;
				case 'room:react': {
					const current = state.entries.find((e) => e.id === state.playback.currentEntryId);
					const sent = handleReaction(evt.kind, {
						actorSingerId: ws.data.singerId,
						currentSingerId: current?.singerId ?? null,
						isEnabled: () => app.settings.getRoom(app.activeRoomId).tvReactions,
						colorOf: (id) => app.singers.byId(id)?.color ?? null,
						limiter: reactionLimiter,
						publishToTv: room.publishToTv
					});
					// A count for the singer's night, never who cheered.
					if (sent && current) app.nights.cheered(current.id);
					break;
				}
			}
		}
	};
}
