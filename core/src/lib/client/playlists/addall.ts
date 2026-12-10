// G-16 (D-08): what Add all will do, and the toast once it has. Pure, so it is unit-tested apart from the sheet.
import type { AddAllReport } from '$lib/contract';
import { t } from '$lib/copy';

/** What the button adds: ready and prep, less what doesn't fit your picks (D-08). Held songs count with ready. */
export const fitsOf = (r: AddAllReport): number => Math.max(0, r.ready + r.needPrep - r.dontFit);

/** The summary's rows: only those that count something (§3). `text` is the bold part, then the rest. */
export type SummaryRow = {
	kind: 'ready' | 'prep' | 'cant' | 'already' | 'dontFit';
	text: readonly [bold: string, rest: string];
};
export function rowsOf(r: AddAllReport): SummaryRow[] {
	const a = t.playlist.addAll;
	const rows: SummaryRow[] = [];
	if (r.ready) rows.push({ kind: 'ready', text: a.ready(r.ready) });
	if (r.needPrep) rows.push({ kind: 'prep', text: a.prep(r.needPrep) });
	if (r.cantMake) rows.push({ kind: 'cant', text: a.cant(r.cantMake) });
	if (r.already) rows.push({ kind: 'already', text: a.already(r.already) });
	// "Only 0 fit" says nothing useful: with none fitting, the button's reason says why instead (nothingWhyOf).
	if (r.dontFit && fitsOf(r)) rows.push({ kind: 'dontFit', text: a.dontFit(fitsOf(r)) });
	return rows;
}

/** Why there's nothing to add: your picks are full, or every song is already yours or can't be made. */
export const nothingWhyOf = (r: AddAllReport): string =>
	r.dontFit ? t.errors.pick_limit : t.playlist.addAll.nothingWhy;

/** The new turns the Undo may take out: those still waiting in the line. One that went on stage (`nowTurnId`) stays,
 *  since removing it would end the song (§7, #5298). */
export const stillWaiting = (
	added: string[],
	inLine: (turnId: string) => boolean,
	nowTurnId: string | null
): string[] => added.filter((turnId) => turnId !== nowTurnId && inLine(turnId));

/** The toast after the add (§6): "{n} added from {name} · {cant} can't be made tonight. You're {ord}.", or, with
 *  nothing added, why: your picks filled since the preview, all-in, or none-made. */
export function toastOf(r: AddAllReport, listName: string, place: number | null): string {
	const p = t.playlist.toast;
	// The list's own read failed: its name is not known, so the toast says "your playlist" (#5299).
	const name = listName || p.yourPlaylist;
	const n = r.added?.length ?? 0;
	if (!n && r.dontFit) return t.errors.pick_limit;
	if (!n) return r.already && !r.cantMake ? p.allIn(name) : p.noneMade;
	return p.added(n, name, r.cantMake ? p.addedCant(r.cantMake) : '', place ? p.addedPlace(place) : '');
}
