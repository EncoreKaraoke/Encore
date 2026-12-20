// What a shared part needs of the room (#5852 layers: a part never reads $lib/party's store): the phone's connection,
// the turn on stage, whether this phone hosts and who is who. The phone's shell sets it from the store; anywhere else (admin, a
// gallery) a part sees the store's state before any room socket opens.
import { getContext, setContext } from 'svelte';
import type { Connection } from '$lib/party/store.svelte';

export interface RoomStatus {
	readonly connection: Connection;
	/** S-01's own offline (`offlineNow`): connecting at boot isn't. */
	readonly offline: boolean;
	readonly onStage: string | null;
	readonly isHost: boolean;
	/** This phone is in the room (the store's `me` has landed), so what it shows of "yours" is the room's. */
	readonly joined: boolean;
	/** A person's first name by id, for an error that names someone (a lock's host, #5127); unknown is `undefined`. */
	nameOf(pid: string): string | undefined;
}

const KEY = Symbol('room-status');
const NO_ROOM: RoomStatus = {
	connection: 'connecting',
	get offline() {
		return typeof navigator !== 'undefined' && navigator.onLine === false;
	},
	onStage: null,
	isHost: false,
	joined: false,
	nameOf: () => undefined
};

/** Called at init by a shell or a gallery; pass getters so the parts follow the live values. */
export function setRoomStatus(status: RoomStatus): void {
	setContext(KEY, status);
}

/** At component init: the room as the shell above reads it. */
export function roomStatus(): RoomStatus {
	return getContext<RoomStatus | undefined>(KEY) ?? NO_ROOM;
}
