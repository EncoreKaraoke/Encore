// What the rest of the server reads of the realtime room, in one place (#5852): `ws/`, the domains that act on a room
// (singers, nights, media, playlists, tv) and the routes. Only what they import is listed; a realtime module's other
// exports stay its own. Outside realtime/, a deep `realtime/<module>` import is a lint error (eslint-surfaces.mjs).

export { BEAT_REFRESH_MS, StageBeat } from './beat';
export { CHEER_TICK_MS, cheerOnce, createCheers } from './cheers';
export { turnRole } from './duet-op';
export { createFrameCoalescer } from './frame-coalescer';
export { QUEUE_CHANGED, handleQueueCommand, syncEvent, type HubDeps } from './hub';
export { warmLeadIn } from './lead-in';
export { isLineOp, runLineCmd, type LineOp } from './line-cmd';
export { createLineUndo, neighboursOf, undoIndex, undoPlanOf } from './line-undo';
export { AckMemo, OpLedger } from './op-ledger';
export { openOpStores } from './op-store';
export { phaseState, type PhaseStep } from './phases';
export { phoneRoomOf, withoutEnd } from './phone-view';
export { jumped } from './playhead-jump';
export { createPlayback, type StageBreaks } from './playback-cmd';
export {
	callingNow,
	emitNowPlaying,
	endStage,
	handlePlayerCommand,
	handleTelemetry,
	isResumed,
	leadInEndsAt,
	onTvHello,
	publishQueue,
	reconcileOnReady,
	resumeWait
} from './player';
export { AWAY_AFTER_MS, type PresenceTracker } from './presence';
export { DeltaRing, SnapshotPacer } from './ring';
export { deltasFor, diffSnapshots, phoneCheers } from './room-diff';
export {
	cheerCap,
	cheererOf,
	hasPendingSongs,
	lastFinishedOf,
	locksEdge,
	nextHoldWake,
	onStageOf,
	personRefOf,
	sameMembership,
	songOverdueOf,
	tonightOf,
	upAfterOf,
	waitingTurnOf,
	youUpMissedOf,
	youUpPeople,
	youUpStart,
	type Membership
} from './room-rules';
export { broadcastTopicFor, isForeignRoom, subscribeTopicFor, tvTopicFor } from './room-scope';
export { buildRoomSnapshot, meViewOf, type Sync } from './room-snapshot';
export { lyricsVersionOf, tvLyricsUrl } from './room-turns';
export { SingerSockets } from './singer-sockets';
export { inIntro } from './stage-room';
export { StageLyrics } from './stage-lyrics';
export { hiddenFrom, maskLibrary, redactFor, secretMediaFor } from './surprise';
export { clockFrame, pongFrame, serverNow } from './tv-clock';
