// A-09 Model profile's pure parts: a line's usage words, the Rooms ceiling's options, and whether any online worker
// has a model. The counts come from the server (`GET /api/admin/profile`), never from the browser (AR-12).
import { t } from '$lib/copy/en-admin';
import { SEPARATOR_ENGINES } from '$lib/contract';
import type { ProfileUsage } from '$lib/contract/admin-http';
import type { Worker } from '$lib/contract/state';

const p = t.admin.profile;

/** R5-105: a line's usage shows only when the workers differ (some use another, or changed it). */
export const usageDiffers = (u: ProfileUsage | undefined): u is ProfileUsage =>
	Boolean(u && u.of > 0 && (u.using !== u.of || u.changed > 0));

/** "2 of 3", " workers use this" (for screen readers only) and " · 1 changed", the three parts the line draws. */
export const usageParts = (u: ProfileUsage): [string, string, string] => [
	p.uses(u.using, u.of),
	p.usesTail,
	u.changed ? p.changed(u.changed) : ''
];

const rankOf = (model: string) => SEPARATOR_ENGINES.flatMap((e) => e.models).find((m) => m.id === model)?.rank ?? null;

/** A-09 §7's three Rooms choices, `maxQualityRank` for each: No limit, then the two Demucs ranks.
 *  shortcut: the default set; one "Up to {label}" per catalogue model when the catalogue grows past it (A-09 §8). */
export const CEILINGS: readonly { rank: number | null; label: string }[] = [
	{ rank: null, label: p.rooms.none },
	{ rank: rankOf('htdemucs_ft'), label: p.rooms.ft },
	{ rank: rankOf('htdemucs'), label: p.rooms.fast }
];

type List = 'stems' | 'aligners' | 'asr';

/** True when an online worker reported that list and none of them has `model` on disk. With no online worker, or none
 *  that reported the list yet, nothing is known, so nothing is flagged. */
export function noneHave(workers: readonly Worker[], list: List, model: string): boolean {
	const lists = workers
		.filter((w) => w.status !== 'offline' && w.catalogue?.[list].length)
		.map((w) => w.catalogue![list]);
	return lists.length > 0 && !lists.some((l) => l.some((m) => m.id === model && m.downloaded));
}
