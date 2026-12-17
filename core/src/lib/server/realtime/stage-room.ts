// One room's stage state, for player.ts, and the intro check the duet ops read too. Its own module so duet-op.ts need
// not import player.ts, which imports the hub, which imports duet-op.ts (#5430: no runtime import cycle).
import type { RoomRead } from './hub';
import type { AuthoritativeState } from '../state/store';
import { perApp } from '../per-app';

/** The song `id`'s playhead as the room knows it: `pos` (a TV's report, a seek, the start) plus `runMs` played since,
 *  and `quietMs` since the TV's last frame for it. */
export interface EndWatch {
	id: string;
	n: number;
	pos: number;
	runMs: number;
	quietMs: number;
}

/** One room's stage, keyed by its state; a field is absent while the room has none. */
interface RoomStage {
	awaiting?: { id: string; n: number };
	heldForNotice?: { id: string; hold: number; failedId: string };
	/** The fallback came while NO TV was connected: the song stays paused (nobody could hear it, and no phone is told
	 *  "You're up" for it) until a TV says hello, and then starts from 0 with that TV's card. */
	fallbackDue?: boolean;
	/** `call`: the intro is a #5161 call (no Start to tap when it began). */
	introFor?: { id: string; n: number; call?: true };
	/** The song on the lead-in path (DL-OWN-22) and when T-03 hands it to T-04; `headRev`: the playhead it started on. */
	leadIn?: { id: string; until: number; headRev: number };
	/** The turn a pause took out of its intro (#4641). */
	pausedIntro?: string;
	/** #3586: where the room's TV playhead was last told to it, and when. */
	anchor?: { entryId: string; sec: number; at: number };
	endWatch?: EndWatch;
	/** The song a skip's Undo put back, by its `startedAt`: its start was already told (#4639 lane). */
	resumed?: { id: string; at: number | null };
	/** #5674: the turn's own key and guide once someone else changed one live. Only these are remembered for the
	 *  singer's next time. shortcut: in memory, so a restart mid-song remembers the live values; persist if it bites. */
	ownSound?: { id: string; keyShift: number; guideLevel: number | null };
}
/** `savedIn`: the last command whose throw puts `room` back. */
const stageOf = perApp('player.room', () => ({ room: {} as RoomStage, savedIn: null as number | null }));

/** The room's stage, to read or change. Inside a command, as it was when the command first reached it comes back if
 *  the command throws (#5727). A timer the command armed then finds its count gone and does nothing. */
export function roomOf(state: Pick<AuthoritativeState, 'command' | 'onRollback'>): RoomStage {
	const slot = stageOf(state);
	const { room } = slot;
	const command = state.command;
	if (command !== null && slot.savedIn !== command) {
		slot.savedIn = command;
		const was = structuredClone(room);
		state.onRollback(() => {
			for (const key of Object.keys(room) as (keyof RoomStage)[]) delete room[key];
			Object.assign(room, was);
		});
	}
	return room;
}

/** The room's stage, to read only: a rule reads it from plain rows. */
export const stageRead = (state: object): Readonly<RoomStage> => stageOf(state).room;

/** Is the song on stage `id` still in its intro? */
export function inIntro(deps: Pick<RoomRead, 'state'>, id: string | null): boolean {
	return !!id && stageRead(deps.state).introFor?.id === id && deps.state.playback.currentEntryId === id;
}
