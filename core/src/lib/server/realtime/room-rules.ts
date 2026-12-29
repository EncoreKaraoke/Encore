// The room's rules the socket handler used to hold (#5460): who is on stage, who counts tonight, who is told "You're
// up", what a cheer is capped at and when the quiet host's locks lift. Plain data in, plain data out; `ws/room.ts`
// reads the room, calls these and sends.
import { isWaiting } from '../../contract';
import type { PlaybackState, QueueEntry } from '../../contract/core/types';
import type { HostState, PersonRef } from '../../contract/roles';
import type { RoomNotice } from '../../contract/socket';
import type { Cheerer } from './cheers';
import { makingOverdue } from '../tv/making';

/** The turn on stage and who sings it: a joined duet partner is on stage too (D-07). */
export function onStageOf(
	entries: readonly QueueEntry[],
	playback: PlaybackState
): { turnId: string; singerIds: string[] } | null {
	const current = entries.find((e) => e.id === playback.currentEntryId);
	if (!current) return null;
	const partner = current.duet?.state === 'joined' ? current.partnerId : null;
	return { turnId: current.id, singerIds: partner ? [current.singerId, partner] : [current.singerId] };
}

/** A cheer counts up to the people here who are not singing (party.js `cap()`). */
export function cheerCap(here: readonly string[], onStage: { singerIds: string[] } | null): number {
	return here.filter((id) => !onStage?.singerIds.includes(id)).length;
}

/** A singer holds a stake in the room while any turn of theirs is still waiting or playing. */
export function hasPendingSongs(entries: readonly QueueEntry[], singerId: string): boolean {
	return entries.some((e) => e.singerId === singerId && (isWaiting(e) || e.status === 'playing'));
}

export interface Membership {
	here: string[];
	away: string[];
}

/** #4811: who counts tonight. A phone online through End the night's close is not one of tonight's, as
 *  `roomMembership` reads it; `closedAt` null is a night that never closed. */
export function tonightOf(
	all: Membership,
	closedAt: number | null,
	joinedAt: (id: string) => number | null
): Membership {
	const tonight = (id: string) => closedAt === null || (joinedAt(id) ?? closedAt) >= closedAt;
	return { here: all.here.filter(tonight), away: all.away.filter(tonight) };
}

export const sameMembership = (a: Membership, b: Membership): boolean =>
	a.here.join() === b.here.join() && a.away.join() === b.away.join();

/** The turn whose start is told "You're up" (D-37): in its intro, or started by the TV. */
export function youUpTurnOf(entries: readonly QueueEntry[], playback: PlaybackState): QueueEntry | undefined {
	const { introUntil, currentEntryId, startedId } = playback;
	const id = introUntil || startedId === currentEntryId ? currentEntryId : null;
	return id ? entries.find((x) => x.id === id) : undefined;
}

/** D-37's "You're up" in a broadcast: told when the turn's intro begins (its phone shows Start), or else when the TV
 *  starts the song (`startedId`), once per start. `intro` is the turn in its intro, the lead-in path included
 *  (DL-OWN-22). `sent` is the start last told; a song a skip's Undo put back (`resumed`) was told when it first
 *  started. `sentNow` holds from here even when the broadcast sends nothing; `sentAfter` once it has sent. */
export function youUpStart(
	entries: readonly QueueEntry[],
	playback: PlaybackState,
	o: { intro: boolean; resumed: boolean; sent: string | null }
): { turn: QueueEntry | undefined; sentNow: string | null; sentAfter: string | null } {
	const started = (o.intro ? playback.currentEntryId : playback.startedId) ?? null;
	const sentNow = started && o.resumed ? started : o.sent;
	const turn = started && started !== sentNow ? entries.find((x) => x.id === started) : undefined;
	// Kept through the gap between an intro's end and the TV's confirm; forgotten once another turn is on stage.
	const sentAfter = started ?? (playback.currentEntryId !== sentNow ? null : sentNow);
	return { turn, sentNow, sentAfter };
}

/** The waiting turn on a song: the one T-02's "Couldn't play" names when the song's making fails (#5005). */
export const waitingTurnOf = (entries: readonly QueueEntry[], songId: string): QueueEntry | undefined =>
	entries.find((e) => e.mediaId === songId && isWaiting(e));

/** When the room next broadcasts on its own: the card on show ends, or T-08's test window closes (null: neither). */
export function nextHoldWake(cardEndsAt: number | null, testEndsAt: number | null, now: number): number | null {
	const ends = [cardEndsAt, testEndsAt !== null && testEndsAt > now ? testEndsAt : null].filter((e) => e !== null);
	return ends.length ? Math.min(...ends) : null;
}

/** The people a turn's "You're up" goes to: its singer and a partner who accepted (`partnerId` is set only then). */
export const youUpPeople = (turn: QueueEntry): string[] => [turn.singerId, ...(turn.partnerId ? [turn.partnerId] : [])];

/** A phone of the turn's singer or joined partner that (re)connected while the turn waits in its intro (#4628), or
 *  once it plays (#5347): the frame that takes it to /turn went to a socket now gone, so this one is told, once per
 *  start (`youUpFor`). Never a TV. */
export function youUpMissedOf(
	entries: readonly QueueEntry[],
	playback: PlaybackState,
	sock: { singerId?: string; role?: string; youUpFor?: string }
): QueueEntry | undefined {
	const turn = youUpTurnOf(entries, playback);
	if (!turn || !sock.singerId || sock.role === 'tv' || sock.youUpFor === turn.id) return undefined;
	return youUpPeople(turn).includes(sock.singerId) ? turn : undefined;
}

/** #6237: the turn that starts once the song on stage ends (`nextId`, the room's next playable turn), told to its
 *  singer and joined partner (`to`) before that song ends. None in an idle room, when the song on stage is the night's
 *  last (`lastTurnId`, D-39) or the night is ending (D-23), and none to whoever sings the song on stage now. */
export function upAfterOf(
	entries: readonly QueueEntry[],
	playback: PlaybackState,
	nextId: string | null,
	night: { lastTurnId: string | null; ending: boolean }
): { turnId: string; afterTurnId: string; to: string[] } | null {
	const stage = onStageOf(entries, playback);
	const next = nextId ? entries.find((e) => e.id === nextId) : undefined;
	if (!stage || !next || next.id === stage.turnId || night.ending || night.lastTurnId === stage.turnId) return null;
	const to = youUpPeople(next).filter((id) => !stage.singerIds.includes(id));
	return to.length ? { turnId: next.id, afterTurnId: stage.turnId, to } : null;
}

/** D-37's "remembered per song": the newest finished performance of the song, its key and guide; undefined: none. */
export const lastFinishedOf = <T extends { mediaId: string; end: string | null }>(
	turns: readonly T[],
	songId: string
) => turns.findLast((t) => t.mediaId === songId && t.end === 'finished');

/** A song past its time: a live step past its estimate, or the box's line says its turn is late (#5160). */
export const songOverdueOf = (
	live: readonly ({ etaSec: number | null } | null | undefined)[],
	ready: { overdue: boolean } | undefined
): boolean => makingOverdue(live) || ready?.overdue === true;

/** A singer as a notice names them: their person id too once kept. */
export const personRefOf = (s: { id: string; personId?: string | null }): PersonRef =>
	s.personId ? { singerId: s.id, personId: s.personId } : { singerId: s.id };

/** Who a cheer is from: one key per person (their person id once kept), whichever device taps, and a first name. */
export function cheererOf(s: { id: string; personId?: string | null; displayName: string }): Cheerer {
	return { key: s.personId ?? s.id, by: personRefOf(s), firstName: s.displayName.split(/\s+/)[0] ?? s.displayName };
}

/** D-02: the quiet host's locks lifting or coming back with their phone. `undefined` while nothing moved; else the
 *  notice to send, which is "Room controls are open." only when something was locked. */
export function locksEdge(
	host: HostState | null,
	open: boolean,
	wasOpen: boolean,
	now: number
): { notice: RoomNotice | null } | undefined {
	if (open === wasOpen) return undefined;
	const locked = !!host && (host.all || host.locks.length > 0);
	return {
		notice: open && locked && host ? { key: 'notice.open', by: host.by, at: new Date(now).toISOString() } : null
	};
}
