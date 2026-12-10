// H-10 §6-§7: feature a crate on every phone, or stop (`crateId: null`). Applied at once (AR-22) and rolled back on a
// refusal; the toast's Undo puts the one before back, and the TV's line names who did it. Offline it isn't offered.
import { t } from '$lib/copy';
import { api } from '$lib/party/api';
import { party } from '$lib/party/store.svelte';
import { toast } from '$lib/components/enc/toast/toast';
import { openLocked } from '$lib/client/host/locked.svelte';
import { refusalOf } from './feature-refusal';

/** `restore`: the toast's Undo puts the crate before back; the server skips its 3-ready check when that is the
 *  room's last one off (#5020). */
const put = (crateId: string | null, restore = false) =>
	api.put('/api/room/featured-crate', { crateId, ...(restore && { restore: true }) });

/** A refused put, said as H-10 §7 names it (`refusalOf`). */
function refused(res: { code: string; detail?: Record<string, unknown> }): void {
	const why = refusalOf(res);
	if (why === 'locked') openLocked('crates');
	else if (why === 'gone') toast.info(t.crate.feature.gone);
	else if (why === 'needs3') toast.info(t.crate.feature.needs3);
	else toast.fail(t.state.couldntSave);
}

/** Resolves `false` on a refusal, after rolling back and saying so; `not_found` means the crate is gone. */
export async function featureCrate(crate: { id: string; name: string } | null, me: string): Promise<boolean> {
	const room = party.room;
	if (!room) return false;
	const before = room.featuredCrateId;
	room.featuredCrateId = crate?.id ?? null;
	const res = await put(crate?.id ?? null);
	if (!res.ok) {
		room.featuredCrateId = before;
		refused(res);
		return false;
	}
	const after = crate?.id ?? null;
	// Undo is applied at once too, and a refusal puts the new crate back and says so.
	const undo = async (): Promise<void> => {
		if (party.room) party.room.featuredCrateId = before;
		const r = await put(before, true);
		if (r.ok) return;
		if (party.room) party.room.featuredCrateId = after;
		// Says why as featuring it would: locked (C-24), gone, or under 3 ready songs now and not the room's last one off
		// (#4981 review, #5020, #5088).
		refused(r);
	};
	const tv = t.notice.crate({ by: me, what: crate ? 'feature' : 'unfeature', name: crate?.name ?? '' });
	toast.undo(
		crate ? t.toast.crateFeatured(crate.name) : t.toast.crateStopped,
		{ kind: 'local', run: () => void undo() },
		{ tv }
	);
	return true;
}
