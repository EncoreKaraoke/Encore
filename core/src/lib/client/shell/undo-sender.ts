// S-05 §7: where each toast's Undo goes. The line's through the socket (D-04 `line.undo`); a playlist, crate, person
// or screen through its HTTP restore (D-08, D-09, D-24, D-28); the night's is H-09's own button (D-23), not a toast.
import { t } from '$lib/copy';
import type { UndoResult, UndoSender } from '$lib/components/enc/toast/undo';
import type { UndoKind, UndoToken } from '$lib/contract/ops';
import type { RoomControl } from '$lib/contract/roles';
import { api } from '$lib/party/api';

export interface UndoSenderDeps {
	line: (token: UndoToken) => Promise<UndoResult>;
	/** The turn on stage now: a line Undo made under another one is too late (R3-01). */
	onStage: () => string | null;
	/** Whether the turn is in `party.lineOrder` now: an Undo for a song that left it is too late (S-05 §7, #4986). */
	inLine: (turnId: string) => boolean;
	/** C-24: the host locked that control under the Undo; it opens the locked sheet (S-05 §11, #4985). */
	locked: (control: RoomControl) => void;
	fetch: (url: string, init: RequestInit) => Promise<Response>;
}

const RESTORE: Record<'playlist' | 'crate' | 'person' | 'screen', (id: string) => string> = {
	playlist: (id) => `/api/me/playlists/${encodeURIComponent(id)}/restore`,
	crate: (id) => `/api/room/crates/${encodeURIComponent(id)}/restore`,
	person: (id) => `/api/room/people/${encodeURIComponent(id)}/restore`,
	screen: (id) => `/api/room/screens/${encodeURIComponent(id)}/restore`
};

// The room control each restore's lock is; a playlist is your own, never locked.
const CONTROL: Partial<Record<'playlist' | 'crate' | 'person' | 'screen', RoomControl>> = {
	crate: 'crates',
	person: 'people',
	screen: 'screens'
};

// A remove's turn is meant to be gone, and a skip's is checked by the stage; the rest touch a turn still waiting.
const IN_LINE_KINDS: readonly UndoKind[] = ['move', 'play-next', 'move-mine', 'swap'];

const tooLate = (why: string = t.toast.why.songChanged): UndoResult => ({ ok: false, why });

/** R3-01's check before anything is sent: the turn the Undo touches has left the line, or is back in it by hand. A
 *  stepped-out turn is out of the line order, so one in it again needs no Undo. */
function staleLine(token: UndoToken, inLine: (turnId: string) => boolean): UndoResult | null {
	if (token.kind === 'step-out') return inLine(token.turnId) ? tooLate(t.toast.why.backInLine) : null;
	if (IN_LINE_KINDS.includes(token.kind) && !inLine(token.turnId)) return tooLate(t.toast.why.leftLine);
	return null;
}

export function undoSender(d: UndoSenderDeps): UndoSender {
	// The typed client only ever calls it with a path and an init (#3979).
	const fetchFn = d.fetch as typeof fetch;
	const lockedOut = (control: RoomControl): UndoResult => (d.locked(control), { ok: false, locked: true });
	return async (op) => {
		if (op.kind === 'line') {
			if (op.onStage !== undefined && op.onStage !== d.onStage()) return tooLate();
			const stale = staleLine(op.token, d.inLine);
			if (stale) return stale;
			const res = await d.line(op.token);
			if ('locked' in res) return lockedOut('line');
			// The stage hasn't moved (checked above), so a remove too late to put back left with its singer (H-06 §11).
			if (!res.ok && 'why' in res && op.token.kind === 'remove') return tooLate(t.toast.why.leftLine);
			// G-21-AT-06 (#5138): your songs back in their order is read out, as the toast goes.
			return res.ok && op.token.kind === 'move-mine' ? { ok: true, said: t.line.sr.orderBack } : res;
		}
		if (op.kind === 'phase') {
			// The phase it left and Auto again, held as Not yet holds, or the clock asks again within seconds (#4929); one
			// request, so a drop can't leave it on manual (#5455).
			const res = await api.put('/api/room/phase', { phase: op.phase, mode: 'auto', hold: true }, fetchFn);
			if (!res.ok && res.code === 'locked') return lockedOut('phases');
			if (!res.ok) throw new Error(`phase ${res.code}`);
			return { ok: true };
		}
		if (op.kind === 'add-all') {
			// Your own picks, so never locked; one that went on stage stays, which the server checks (#5298).
			const url = `/api/me/playlists/${encodeURIComponent(op.id)}/add-all/undo`;
			const res = await api.post(url, { turnIds: op.turnIds }, fetchFn);
			if (!res.ok) throw new Error(`add-all undo ${res.code}`);
			return { ok: true };
		}
		if (!('id' in op)) throw new Error(`no ${op.kind} undo`);
		const res = await api.post(RESTORE[op.kind](op.id), { undo: op.undo }, fetchFn);
		if (res.ok) return { ok: true };
		// errors.undo_expired is the songChanged form (S-05 §5), but a removed person's songs have left the line
		// (H-07 §5); `locked` is C-24's sheet; anything else is the toast's Couldn't save.
		if (res.code === 'undo_expired') return tooLate(op.kind === 'person' ? t.toast.why.theirSongsLeft : undefined);
		const control = CONTROL[op.kind];
		if (res.code === 'locked' && control) return lockedOut(control);
		throw new Error(`restore ${res.code}`);
	};
}
