// #5430 slice 1: what routes and domain code may ask of the room's sockets. `ws/room.ts` implements it once the room
// channel is up; until then (and in unit harnesses) the app holds `quietOutbox()`, so a caller never checks for a hook.

import type { PersonRef } from '../../contract/roles';
import type { RoomNotice, ServerFrame } from '../../contract/socket';
import type { Cheers, TvSnapshot } from '../../contract/state';
import type { FixtureTv } from '../fixture-tv';
import type { PhaseStep } from '../realtime/phases';

export interface RoomOutbox {
	/** Re-derives the membership the per-socket replies are built from and re-broadcasts `singer:presence`. Call it
	 *  after anything that changes who is in the room outside a socket edge. */
	refreshMembership(): void;
	/** Unbinds and closes every socket of a singer who left (`realtime/singer-sockets.ts`). */
	releaseSinger(singerId: string): void;
	/** A D-01 frame to one singer's phones only (a host invite, D-02). */
	toSinger(singerId: string, frame: ServerFrame): void;
	/** `room.removed-you {by}` to a removed singer's phones, at once and ahead of the removal's own deltas (D-24). */
	removedYou(singerId: string, by: PersonRef): void;
	/** Delete me mid-song: the song on now's cheers stop naming these person keys at once (D-06). */
	forgetCheerer(keys: string[]): void;
	/** D-37: does one of these singers have a phone that shows Start (its `hello` said so)? No room reads as no. */
	showsStart(singerIds: string[]): boolean;
	/** #5161: does some TV show T-03? No room reads as no. */
	tvShowsIntro(): boolean;
	/** TV-41: the `/tv` page's first paint, the `TvSnapshot` this screen's socket would be sent, with its epoch and rev
	 *  so the socket's own snapshot replaces it only when newer. Undefined with no room. */
	tvPageSnapshot(q: {
		tvId?: string;
		joinOrigin: string;
		fixture?: FixtureTv;
	}): { epoch: string; rev: number; tv: TvSnapshot } | undefined;
	/** D-32: a fixture room to every socket of the served room, each as its channel reads it. */
	publishFixture(f: FixtureTv): void;
	/** D-32: a fixture room's reaction ticker (`?reactions=`), one `cheers` delta to every socket of the served room. */
	publishFixtureCheers(epoch: string, rev: number, cheers: Cheers): void;
	/** Fixture builds only (#5184): hold the night's end back from one singer's phones (`held`), or let it through. */
	holdEnd(singerId: string, held: boolean): void;
	/** The room changed in a way only the D-01 wire carries (the opt-in host, D-02): the deltas once, then each notice. */
	roomChanged(...notices: RoomNotice[]): void;
	/** D-11: the song on stage couldn't play; the TV's `fail.tv` band names its singer (T-06). */
	songFailed(singer: PersonRef): void;
	/** A night-phase step (D-22) out: its deltas, `notice.phase` when `by` switched it, the prompt to its one person. */
	phaseChanged(step: PhaseStep, by?: PersonRef): void;
	/** The song on stage ended (#5264): a phase switch held for it applies now, and asks its cards. */
	songEnded(): void;
	/** D-21: ask the TV for a between-songs card (T-10, T-11); it shows once the stage is clear. Call `roomChanged`
	 *  after. */
	tvHold(card: { kind: 'featured' | 'so-far' }): void;
	/** The night closed: drop every card on show or waiting. */
	tvHoldsClear(): void;
	/** The gap's between-songs card is on show (#5264): the next turn starts once it ends. No room reads as no. */
	tvCardsDue(): boolean;
	/** End the card on show, for a person's Play; others keep waiting (#5264). */
	tvCardEnd(): void;
}

const quiet = () => {};
const no = () => false;

/** The outbox with no room behind it: every send is dropped and every question answers no. */
export function quietOutbox(): RoomOutbox {
	return {
		refreshMembership: quiet,
		releaseSinger: quiet,
		toSinger: quiet,
		removedYou: quiet,
		forgetCheerer: quiet,
		showsStart: no,
		tvShowsIntro: no,
		tvPageSnapshot: () => undefined,
		publishFixture: quiet,
		publishFixtureCheers: quiet,
		holdEnd: quiet,
		roomChanged: quiet,
		songFailed: quiet,
		phaseChanged: quiet,
		songEnded: quiet,
		tvHold: quiet,
		tvHoldsClear: quiet,
		tvCardsDue: no,
		tvCardEnd: quiet
	};
}
