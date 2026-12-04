// C-23 §7, D-40: the inviter's phone hears a declined or expired hand-over as `event host.invite-answer`, on any page.
// Declined offers Ask someone else, which opens Hand over host on /room/host. An accept needs no event: the room's
// host changes, and /room/host says so (C-23 §7).
import type { ServerFrame } from '$lib/contract/socket';
import { t } from '$lib/copy';
import { toast } from '$lib/components/enc/toast/toast';

export const HAND_OVER_SHEET = 'hand-over';

export function inviteAnswerToast(f: ServerFrame, nameOf: (singerId: string) => string, askElse: () => void): boolean {
	if (f.t !== 'event' || f.e.kind !== 'host.invite-answer') return false;
	const name = nameOf(f.e.by.singerId);
	if (f.e.answer === 'expired') toast.info(t.toast.host.expired(name));
	else toast.action(t.toast.host.declined(name), { label: t.toast.host.askElse, onaction: askElse });
	return true;
}
