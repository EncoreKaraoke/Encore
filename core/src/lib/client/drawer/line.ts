// G-20 The line's pure parts (H-06 §4 canFor, G-20 §4, §5), unit-tested (QA-15): who may do what to a row, which turns
// each view lists, a Mine row's sub-line, whether Wait a turn has anyone to let by (G-21), and the optimistic
// reorder of the whole line for a move, and where the drawer scrolls to show your row.
import {
	controlNeeded,
	DEFAULT_QUEUE_ORDER,
	fairRoundsOf,
	type ControlledOp,
	type Ordering,
	type Turn
} from '$lib/contract';
import type { Capability, TurnId } from '$lib/party/types';
import { t } from '$lib/copy';
import type { RunOptions } from '$lib/party/ops';

export interface RowCan {
	reorder: Capability;
	remove: Capability;
	playNext: Capability;
	removePerson: Capability;
}

type Caps = { line: 'yes' | 'locked'; people: 'yes' | 'locked' };

/** H-06 §4: the server's `canRoom` per control, offline on top. Your own song can always come out; offline that is
 *  queued (AR-23). The Everyone order is the room's, so your own rows reorder only where the line is open. `held`:
 *  the On deck row (`heldEntryId`, proposal 14) is its singer's alone to move, so nobody else gets its grip. `own`:
 *  the turn is your own, not a duet you joined, which the server gates by `line` as anyone else's (OD-09, #5311). */
export function canFor(mine: boolean, caps: Caps, online: boolean, held = false, own = mine): RowCan {
	const off = !online;
	// The server's rule for which ops a `line` lock reaches (contract/controls.ts); none is always yours, offline too.
	const can = (op: ControlledOp): Capability =>
		!controlNeeded(op, { mine: own }) ? 'yes' : off ? 'offline' : caps.line;
	return {
		reorder: held && !mine && !off ? 'none' : can('line.move'),
		remove: can('line.remove'),
		playNext: can('line.play-next'),
		removePerson: mine ? 'none' : off ? 'offline' : caps.people
	};
}

/** Mine: your own turns can always move among themselves while online (G-20 §4, D-38). A stepped-out one has no place
 *  among them until you get back in: the server moves only turns in the line (#4739). Nor does a duet you joined:
 *  its place is its singer's (`line.move-mine`, own turns only, #5339). */
export function canMine(online: boolean, out = false, partner = false): RowCan {
	const reorder = out || partner ? 'none' : online ? 'yes' : 'offline';
	return { reorder, remove: 'yes', playNext: 'none', removePerson: 'none' };
}

type Row = Pick<Turn, 'place' | 'out' | 'mine'>;

/** Everyone: every turn waiting in the line, in play order, later rounds included (G-20 §4, #5675, DL-OWN-27). A
 *  stepped-out turn isn't waiting. */
export function fullLineOf(order: readonly TurnId[], turns: ReadonlyMap<TurnId, Row>): TurnId[] {
	return order.filter((id) => turns.has(id) && !turns.get(id)!.out);
}

/** G-20 §8 `line.sr.inRound`: the round marker the row at `at` sits under in `line`, the line as it would be with the
 *  held row there; none above it is none. */
export function roundAt(markers: ReadonlyMap<number, number>, at: number): number | null {
	let k: number | null = null;
	for (const [i, m] of markers) if (i <= at && (k === null || m > k)) k = m;
	return k;
}

/** Mine: your own turns in line order, then the ones you stepped out with, which are not in the line order (D-37). */
export function mineIdsOf(order: readonly TurnId[], turns: ReadonlyMap<TurnId, Row>): TurnId[] {
	const inLine = order.filter((id) => turns.get(id)?.mine);
	const seen = new Set(inLine);
	const out = [...turns].filter(([id, r]) => r.mine && r.out && !seen.has(id)).map(([id]) => id);
	return [...inLine, ...out];
}

/** Out of the line (G-20 §5): any of your songs is stepped out, so Get back in has something to bring back, even with
 *  a song added since that waits in the line (#4727). */
export function isOut(mineIds: readonly TurnId[], turns: ReadonlyMap<TurnId, Row>): boolean {
	return outCount(mineIds, turns) > 0;
}

/** Every one of your songs is stepped out, none waiting in the line: Now's now-left-line strip (#5906). */
export function allOut(mineIds: readonly TurnId[], turns: ReadonlyMap<TurnId, Row>): boolean {
	return mineIds.length > 0 && outCount(mineIds, turns) === mineIds.length;
}

/** How many of your songs are stepped out; they come last in `mineIdsOf`, after the ones in the line. */
export function outCount(mineIds: readonly TurnId[], turns: ReadonlyMap<TurnId, Row>): number {
	return mineIds.filter((id) => turns.get(id)?.out).length;
}

type Sub = Pick<Turn, 'status' | 'place' | 'etaMin' | 'round' | 'out' | 'duet' | 'overdue' | 'readyMin'>;

/** A Mine row's sub-line (G-20 §5): only the next song is numbered; later ones say which round and when. `firstRound`
 *  is the round of your next song. A failed row's line is C6's own; a song past its making estimate says so. */
/** ENC-NGNOW-003 (now.md §1): past this round, Now's line labels every later song "Later". */
export const LATER_AFTER = 5;

/** ENC-NGNOW-003: Now's labels over Everyone, by the index of the row each heads. "This round" over the first row
 *  when the order has rounds (`rounds`, each row's `fairRoundsOf`; null for the orders `roundMarkersOf` gives none),
 *  "Round k" at each round marker, and "Later" over the first row past round 5, which the markers stop at (ROUND_CAP).
 *  `from`: the first index a label may sit at, under the held On deck row as the markers are. */
export function nowLabelsOf(
	markers: ReadonlyMap<number, number>,
	rounds: readonly number[] | null,
	from = 1
): Map<number, string> {
	if (!rounds) return new Map();
	const out = new Map<number, string>([[0, t.wide.thisRound]]);
	for (const [at, k] of markers) out.set(at, t.line.round(k));
	const later = rounds.findIndex((r, i) => i >= from && r > LATER_AFTER);
	if (later > 0) {
		for (const at of [...out.keys()]) if (at > later) out.delete(at);
		out.set(later, t.line.later);
	}
	return out;
}

/** Each row's fair round, for the orders that place by round (as `roundMarkersOf` judges them); null for the rest. */
export function roundsOf(
	line: readonly { singerId: string; partnerId: string | null }[],
	ordering: Ordering
): number[] | null {
	const order = ordering.order ?? DEFAULT_QUEUE_ORDER;
	return order === 'fair' || order === 'least-recently-sung' ? fairRoundsOf(line, ordering) : null;
}

/** ENC-NGNOW-003: the label over the row at `i`, the one its stretch of Everyone sits under. */
export function nowLabelAt(labels: ReadonlyMap<number, string>, i: number): string | undefined {
	let at = -1;
	for (const k of labels.keys()) if (k <= i && k > at) at = k;
	return labels.get(at);
}

/** ENC-NGNOW-003 (now.md §5): how far off the row at `i` is, in songs before it: "next", "in 2 songs", and "~" once a
 *  round marker is passed, since a new singer can still go ahead of it. */
export function awayOf(i: number, markers: ReadonlyMap<number, number>): string {
	if (i === 0) return t.line.next;
	const passed = [...markers.keys()].some((at) => at <= i);
	return t.line.away(i, passed);
}

export function mineSubOf(turn: Sub, firstRound: number, partnerName: string | null): string | undefined {
	// Your `picking` turn's song failed on stage: it is the Failed row, with C6's own line (#5328).
	if (turn.status === 'failed' || turn.status === 'picking') return undefined;
	if (turn.status === 'preparing') return turn.overdue ? t.line.mineSlow : t.line.minePrep(turn.readyMin);
	if (turn.status === 'held') return t.nowbar.held;
	if (turn.out) return t.line.mineOut;
	if (turn.duet?.state === 'invited' && partnerName) return t.line.mineWaitingFor(partnerName);
	let when: string;
	const min = turn.etaMin ?? 0;
	if (turn.place != null) when = turn.place === 1 ? t.nowbar.youreNext : t.line.mineAbout(min);
	else {
		const k = turn.round - firstRound;
		when = k <= 1 ? t.line.mineNextRound(min) : t.line.mineRounds(k, min);
	}
	return turn.duet?.state === 'open' ? when + t.line.mineOpen : when;
}

/** G-21 Wait a turn: someone else's turn waits behind `id`, so there is a turn to let go first. With none, the phone
 *  says so and sends nothing (G-21 §6); the server still judges which of them can play. */
export function someoneBehind(waiting: readonly TurnId[], turns: ReadonlyMap<TurnId, Row>, id: TurnId): boolean {
	const at = waiting.indexOf(id);
	return at >= 0 && waiting.slice(at + 1).some((w) => turns.get(w)?.mine === false);
}

/** #5342: Wait a turn's `stale` is the server finding nobody behind who can play yet, not a song that moved on. */
export const nobodyBehindCopy = (code: string): string | undefined =>
	code === 'stale' ? t.toast.mineLaterNobody : undefined;

type Line = { lineOrder: readonly TurnId[]; turns: ReadonlyMap<TurnId, Row> };
type Run = (op: { op: 'line.let-others-first'; turnId: TurnId }, o: RunOptions) => unknown;

/** G-21 Wait a turn, for Mine's ⋯ and /turn alike (#5463): behind the next someone else's turn that can play, the
 *  server judging which. Nobody behind says so and sends nothing (§6). Not optimistic: the toast reads the new place
 *  once it lands. Whether it was sent. */
export function letOthersFirst(
	id: TurnId,
	line: Line,
	run: Run,
	say: (s: string) => void,
	onSettled?: (ok: boolean) => void
): boolean {
	if (!someoneBehind(fullLineOf(line.lineOrder, line.turns), line.turns, id)) {
		say(t.toast.mineLaterNobody);
		return false;
	}
	const before = line.turns.get(id)?.place ?? null;
	const sent = run(
		{ op: 'line.let-others-first', turnId: id },
		{
			message: () => {
				const place = line.turns.get(id)?.place ?? null;
				return place === before || place === null ? t.toast.mineLaterNobody : t.toast.mineLater(place);
			},
			// The server judged nobody behind could play yet: your place stayed, and the toast says so.
			refusalCopy: nobodyBehindCopy,
			onSettled
		}
	);
	return !!sent;
}

/** The whole line after moving `id` to `to` among the waiting turns (`toIndex`, D-04): the waiting turns keep their
 *  slots in `order` and are dealt back into them in the new order; anything else stays where it was. */
export function movedLine(order: readonly TurnId[], waiting: readonly TurnId[], id: TurnId, to: number): TurnId[] {
	const from = waiting.indexOf(id);
	if (from < 0 || to < 0 || to >= waiting.length || from === to) return [...order];
	const next = waiting.filter((w) => w !== id);
	next.splice(to, 0, id);
	const set = new Set(waiting);
	let i = 0;
	return order.map((o) => (set.has(o) ? next[i++]! : o));
}

/** A refused op's undo (#4026): `ids`, the turns it moved or took out (`before` → `next`), go back to their places in
 *  `before` among the line as it is `now`, so a turn another phone added meanwhile stays. One it took out comes back
 *  only while it still exists; one it moved that has since left the line stays gone. */
export function undoneLine(
	now: readonly TurnId[],
	before: readonly TurnId[],
	next: readonly TurnId[],
	ids: readonly TurnId[],
	exists: (id: TurnId) => boolean
): TurnId[] {
	const takenOut = (id: TurnId) => !next.includes(id) && exists(id);
	const back = new Set(ids.filter((id) => before.includes(id) && (now.includes(id) || takenOut(id))));
	const out = now.filter((id) => !back.has(id));
	for (const [i, id] of before.entries()) {
		if (!back.has(id)) continue;
		// Right behind the nearest turn ahead of it in `before` that is still in the line; first if none is.
		const ahead = before.slice(0, i).findLast((b) => out.includes(b));
		out.splice(ahead === undefined ? 0 : out.indexOf(ahead) + 1, 0, id);
	}
	return out;
}

/** A change to the line order, applied at once; the rollback puts back only `ids`, the turns it moved or took out,
 *  so another phone's change that landed meanwhile stays (#4026). An op's `apply`. A turn stepped out meanwhile
 *  (D-37) is still in `turns` but not in the line, so it stays out (#5600). */
export function reorderLine(
	party: { lineOrder: TurnId[]; turns: ReadonlyMap<TurnId, Pick<Turn, 'out'>> },
	next: TurnId[],
	ids: readonly TurnId[]
): () => () => void {
	return () => {
		const before = party.lineOrder;
		party.lineOrder = next;
		const inLine = (id: TurnId) => party.turns.has(id) && !party.turns.get(id)!.out;
		return () => (party.lineOrder = undoneLine(party.lineOrder, before, next, ids, inLine));
	};
}

/** The drawer opened at the line puts your row in view (the prototype's `scrollPart`, DRAWER-V2): where to scroll
 *  its body to, or null when the row already shows with a row's height to spare. `top` is the row's offset in the
 *  body's content; the target puts it mid-sheet. A row already whole on screen, short only of the spare row, moves
 *  just that far, so the card and the line's top stay in view at 320 (H-06-AT-01, #5385). */
export function yourRowScroll(top: number, rowHeight: number, scrollTop: number, viewHeight: number): number | null {
	const bottom = scrollTop + viewHeight;
	if (top + rowHeight <= bottom - rowHeight) return null;
	if (top >= scrollTop && top + rowHeight <= bottom)
		return Math.max(0, Math.min(top, top + 2 * rowHeight - viewHeight));
	return Math.max(0, top - viewHeight / 2);
}

/** Opened at the line (the wide side panel, and on a phone Now from "See it in the line"): puts your row in view once
 *  it is there. The panel may still be rising and the line filling in, so this waits on their sizes; `done` runs at
 *  your row, or as soon as you scroll. `box` may be the page's own scroller (`document.scrollingElement`). Returns
 *  the cleanup. */
export function followYourRow(box: HTMLElement, line: HTMLElement, done: () => void): () => void {
	const look = () => {
		const row = line.querySelector<HTMLElement>('[data-mine]');
		if (!row) return;
		// The page's scroller moves its own rect with the scroll, so its content starts at the viewport's top.
		const boxTop = box === document.scrollingElement ? 0 : box.getBoundingClientRect().top;
		const top = row.getBoundingClientRect().top - boxTop + box.scrollTop;
		const to = yourRowScroll(top, row.offsetHeight, box.scrollTop, box.clientHeight);
		if (to !== null) box.scrollTop = to;
		if (to === null || box.scrollTop >= to - 1) done();
	};
	const sizes = new ResizeObserver(look);
	sizes.observe(box);
	sizes.observe(line);
	const input = ['pointerdown', 'wheel', 'keydown'] as const;
	for (const k of input) box.addEventListener(k, done, { once: true });
	return () => {
		sizes.disconnect();
		for (const k of input) box.removeEventListener(k, done);
	};
}
