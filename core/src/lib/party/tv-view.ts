// The TV's view of the room (#5852 layers: contract -> view -> parts -> screens). /tv screens read these names from
// here, never from $lib/contract, so a wire change lands in this one file. Today each is the wire shape as it is.
export type {
	CheerSender,
	ClientEvent,
	Phase,
	ReactionBurst,
	RecapSong,
	Slot,
	Song,
	TvLyricsSettings,
	TvMaking,
	TvOnScreenSettings,
	TvSnapshot,
	TvTicker,
	TvTurn
} from '$lib/contract';
export type { RoomControl } from '$lib/contract/roles';
export { roundMarkersOf, type Ordering } from '$lib/contract/queue/queue-order';
