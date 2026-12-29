// A snapshot's facts for a test (#5852). Every `RoomFacts` field is required, so production cannot leave one out.
// Here the facts that are truly "nothing here" are filled in: no host, no hand-over, nothing failed, late or unmade,
// no checks, no screens, no account. Every fact whose value is a choice about the room, such as whether the party
// started, whether the TV can key, the cap, the phase and the recap, is named by the test itself.
import type { RoomFacts } from '$lib/server/realtime/room-snapshot';
import type { PhaseView } from '$lib/server/realtime/phases';
import type { RecapTotals } from '$lib/contract/state';
import { recapOf } from '$lib/party/derive';

/** The facts each test names: what the room is, and every fact whose value is a choice about it. */
type Named = Pick<
	RoomFacts,
	'roomId' | 'code' | 'viewer' | 'tvStatus' | 'now' | 'cheers' | 'started' | 'canKey' | 'cap' | 'phase' | 'recap'
>;

/** The facts that mean "nothing here", so a test that leaves one out still reads the room as it is. */
const NEUTRAL: Omit<RoomFacts, keyof Named> = {
	nightId: '',
	screens: [],
	positionAt: null,
	headRev: 0,
	awaySince: () => undefined,
	sungTonight: () => 0,
	keyUnmade: () => false,
	leadIn: false,
	calling: false,
	host: null,
	handover: {},
	featuredCrateId: null,
	featuredShelf: null,
	cratesRev: 0,
	boxAdmin: null,
	beat: () => undefined,
	checks: [],
	boxWarnings: [],
	tonight: () => [],
	ended: null,
	account: () => undefined,
	endAfter: null,
	songFailed: () => false,
	songOverdue: () => false,
	songReadySec: () => null,
	upAfter: null
};

export function factsFor(named: Named & Partial<RoomFacts>): RoomFacts {
	return { ...NEUTRAL, ...named };
}

/** A room in warm-up on the clock, as a night starts (D-22). */
export const WARMUP: PhaseView = {
	phase: 'warmup',
	mode: 'auto',
	lastCall: false,
	since: 0,
	pending: null,
	heldUntil: null
};

/** Tonight's recap with nothing sung yet, for `here` people in the room (D-17). */
export const nothingSung = (here: number): RecapTotals => recapOf([], here, () => []);
