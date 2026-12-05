// S-05 §7: where each toast's Undo goes. The line's through the socket (D-04 `line.undo`); a playlist, crate, person
// or screen through its HTTP restore (D-08, D-09, D-24, D-28); the night's is H-09's own button (D-23), not a toast.
import { t } from '$lib/copy';
import type { UndoResult, UndoSender } from '$lib/components/enc/toast/undo';
import type { UndoToken } from '$lib/contract/ops';

export interface UndoSenderDeps {
	line: (token: UndoToken) => Promise<UndoResult>;
	/** The turn on stage now: a line Undo made under another one is too late (R3-01). */
	onStage: () => string | null;
	fetch: (url: string, init: RequestInit) => Promise<Response>;
}

const RESTORE: Record<'playlist' | 'crate' | 'person' | 'screen', (id: string) => string> = {
	playlist: (id) => `/api/me/playlists/${encodeURIComponent(id)}/restore`,
	crate: (id) => `/api/room/crates/${encodeURIComponent(id)}/restore`,
	person: (id) => `/api/room/people/${encodeURIComponent(id)}/restore`,
	screen: (id) => `/api/room/screens/${encodeURIComponent(id)}/restore`
};

const tooLate = (): UndoResult => ({ ok: false, why: t.toast.why.songChanged });

export function undoSender(d: UndoSenderDeps): UndoSender {
	return async (op) => {
		if (op.kind === 'line') {
			if (op.onStage !== undefined && op.onStage !== d.onStage()) return tooLate();
			return d.line(op.token);
		}
		if (op.kind === 'phase') {
			// As C-07's Undo: the phase it left, then Auto again, since a pick turns it off and the prompt was Auto's.
			for (const body of [{ phase: op.phase }, { mode: 'auto' }]) {
				const res = await d.fetch('/api/room/phase', {
					method: 'PUT',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify(body)
				});
				if (!res.ok) throw new Error(`phase ${res.status}`);
			}
			return { ok: true };
		}
		if (!('id' in op)) throw new Error(`no ${op.kind} undo`);
		const res = await d.fetch(RESTORE[op.kind](op.id), {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ undo: op.undo })
		});
		if (res.ok) return { ok: true };
		// errors.undo_expired is the songChanged form (S-05 §5); anything else is the toast's Couldn't save.
		if (res.status === 410) return tooLate();
		throw new Error(`restore ${res.status}`);
	};
}
