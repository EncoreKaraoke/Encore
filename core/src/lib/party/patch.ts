// The stores' field-wise writes, apart from `store.svelte.ts`: the TV's store uses them too, and that module makes the
// phone's PartyStore on import (~2.5 KB gz the TV never reads).
export const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Writes only the fields that changed, so a row's other readers don't rerun. True when anything changed. */
export function patch<T extends object>(row: T, next: Partial<T>, drop = false): boolean {
	const r = row as Record<string, unknown>;
	let changed = false;
	for (const [k, v] of Object.entries(next))
		if (!same(r[k], v)) {
			r[k] = v;
			changed = true;
		}
	if (drop)
		for (const k of Object.keys(r))
			if (!(k in next)) {
				delete r[k];
				changed = true;
			}
	return changed;
}
