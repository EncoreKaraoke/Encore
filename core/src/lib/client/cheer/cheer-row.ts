// NEW-01 (ENC-NGBE-009): Now's cheers row, your last 4 different cheers, newest first, seeded with the built-ins until
// you have sent 4. Pure.
import { t } from '$lib/copy';
import type { SentCheer } from '$lib/party/types';

export const ROW_MAX = 4;

/** A built-in's name, or the emoji itself. */
export const cheerLabel = (c: SentCheer): string => (c.kind === 'emoji' ? c.emoji : t.cheer[c.kind]);
/** The seed, in the prototype's order. Again! lives in the picker. */
const SEED: SentCheer[] = [{ kind: 'clap' }, { kind: 'love' }, { kind: 'fire' }, { kind: 'star' }];

/** NEW-08: the cheer's combo key, the same on every button that sends it (`useCheerStream`). */
export const cheerKey = (c: SentCheer): string => (c.kind === 'emoji' ? `emoji:${c.emoji}` : c.kind);

export const sameCheer = (a: SentCheer, b: SentCheer) =>
	a.kind === b.kind && (a.kind !== 'emoji' || (b.kind === 'emoji' && a.emoji === b.emoji));

/** The row as Now shows it: `recent` (the server's `me.recentCheers`), then the seed, each cheer once. */
export function cheerRow(recent: readonly SentCheer[] = []): SentCheer[] {
	const row: SentCheer[] = [];
	for (const c of [...recent, ...SEED]) if (!row.some((r) => sameCheer(r, c))) row.push(c);
	return row.slice(0, ROW_MAX);
}
