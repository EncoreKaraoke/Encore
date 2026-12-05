// H-10 §3 (a), §5: whether a crate's item in Discover's shelf ⋯ is off, and why (#2782). Pure, so it is unit-tested;
// ShelfMenu draws it.
import type { CrateSummary } from '$lib/contract';
import { t } from '$lib/copy';

/** D-09: a crate needs 3 ready songs to be featured. */
const MIN_READY = 3;

/** Every item is off offline (the menu says so once, at its foot); a crate under 3 ready can't be featured, and says
 *  so on its own item (stopping one can always be done). */
export function shelfItemOff(
	c: Pick<CrateSummary, 'readyCount'>,
	featured: boolean,
	offline: boolean
): { disabled: boolean; reason?: string } {
	if (!featured && c.readyCount < MIN_READY) return { disabled: true, reason: t.crate.feature.needs3 };
	return { disabled: offline };
}
