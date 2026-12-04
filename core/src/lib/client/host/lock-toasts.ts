// C-24 §5 and §7 on any page: the host hears an ask as `event host.asked` ("Sam asked about skip."), and a guest hears
// the locks lift (`notice.open`, D-02: the host's phone stayed quiet past the grace). A lock coming back says nothing.
import type { RoomNotice, ServerFrame } from '$lib/contract/socket';
import { t } from '$lib/copy';
import { toast } from '$lib/components/enc/toast/toast';

export function askedToast(f: ServerFrame, nameOf: (singerId: string) => string): boolean {
	if (f.t !== 'event' || f.e.kind !== 'host.asked') return false;
	const what = f.e.control === 'host' ? t.host.take.beingHost : t.room.hostCard.what(f.e.control);
	toast.info(t.toast.host.askedYou(nameOf(f.e.by.singerId), what));
	return true;
}

/** True when it was the lift; the host, whose own locks they are, gets no toast. */
export function openToast(n: RoomNotice, me: string | undefined, nameOf: (singerId: string) => string): boolean {
	if (n.key !== 'notice.open') return false;
	if (n.by.singerId !== me) toast.info(t.toast.host.open(nameOf(n.by.singerId)));
	return true;
}
