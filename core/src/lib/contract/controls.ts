// What each room control (D-02) covers: the request a lock holds, whose own turn it never reaches, and Who can skip.
// The server's gates (hub.ts, player.ts, decide.ts, line-undo.ts) and the phone's locks (C-24, H-05)
// read these, so a new control or op is one row here (#5852). Whether a control is locked is `canRoom` (roles.ts).
import type { RoomControl } from './roles';
import type { WhoCanSkip } from './core/settings';

/** The control each request asks for. `line.move` and `line.play-next` reorder the whole line, so their lock holds on
 *  your own turn too (D-04); every other lock leaves your own song or turn alone. */
const COVERS = {
	'play.skip': 'skip',
	'play.pause': 'playback',
	'play.resume': 'playback',
	'play.restart': 'playback',
	'play.seek': 'playback',
	'play.key': 'sound',
	'play.guide': 'sound',
	'line.remove': 'line',
	'line.swap': 'line',
	'line.move': 'line',
	'line.play-next': 'line',
	'line.undo': 'line'
} as const satisfies Record<string, RoomControl>;

export type ControlledOp = keyof typeof COVERS;

const WHOLE_LINE: ReadonlySet<string> = new Set<ControlledOp>(['line.move', 'line.play-next']);

/** How a request lands: `gap`, a seek that skips the intro or a solo (#5676); `onStage`, it names the turn playing now,
 *  whose removal ends the song (#1571). Either is a skip. */
export type Landing = { gap?: boolean; onStage?: boolean };

/** The control `op` asks for, or null when no room lock reaches it (`play.end-mine`, `line.move-mine`, …). */
export function controlOf(op: string, at: Landing = {}): RoomControl | null {
	if ((op === 'play.seek' && at.gap) || (op === 'line.remove' && at.onStage)) return 'skip';
	return Object.hasOwn(COVERS, op) ? COVERS[op as ControlledOp] : null;
}

/** The control the sender needs for `op`, or null when none does. `mine`: it is on the sender's own song or turn,
 *  which is always theirs (D-02), but for a reorder of the whole line. */
export function controlNeeded(op: string, at: Landing & { mine: boolean }): RoomControl | null {
	return at.mine && !WHOLE_LINE.has(op) ? null : controlOf(op, at);
}

/** The controls of the song on stage. */
export const SONG_CONTROLS: readonly RoomControl[] = ['playback', 'skip', 'sound'];

/** The sender's part in a turn: its singer, its joined duet partner, or nobody. */
export type TurnPart = 'singer' | 'partner' | null;

/** Is the song-on-stage `control` the sender's own, so no lock reaches it? Its singer's, every one; a joined partner's,
 *  the key and guide (DL-BLD-188) and a skip that lands in a gap, the intro or a solo, not the outro (#5676,
 *  DL-OWN-11). Start is the partner's too, by D-37's own rule. */
export const ownsControl = (control: RoomControl, part: TurnPart, at: Landing = {}): boolean =>
	SONG_CONTROLS.includes(control) &&
	(part === 'singer' || (part === 'partner' && (control === 'sound' || (control === 'skip' && !!at.gap))));

/** D-31 Who can skip: under "Only the singer", someone else's song is skipped by the room's host alone (#1571,
 *  #4930). The singer's own is always theirs to end. */
export const othersMaySkip = (whoCanSkip: WhoCanSkip | undefined, isHost: boolean): boolean =>
	whoCanSkip !== 'singer' || isHost;
