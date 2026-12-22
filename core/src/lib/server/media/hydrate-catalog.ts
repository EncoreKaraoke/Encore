// The in-memory catalogue, filled from the stored rows. Kept out of the repository, so boot and the library route
// call it without reaching into it (#5852).
import type { Media } from '../../contract';

/** Runs BEFORE the first client syncs, or a queue entry can reference an unresolvable media. Existing
 *  runtime entries WIN: a durable row must never clobber a live object already referenced. */
export function hydrateMediaCatalog(rows: Media[], mediaById: Map<string, Media>): number {
	let added = 0;
	for (const m of rows) {
		if (mediaById.has(m.id)) continue;
		mediaById.set(m.id, m);
		added++;
	}
	return added;
}
