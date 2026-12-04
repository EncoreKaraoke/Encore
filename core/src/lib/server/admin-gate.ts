// ADM-SH-10: the admin session gate, behind the preview guard (DL-BLD-58). Previewed, a signed-out browser goes to the
// new /admin/sign-in. Not previewed, the old flow stands until A-04's switch PR: the gate lets it through, the old
// pages' `requireHost` sends it to /host?next=…, and the new doors and the catch-all 404 as on main.
import { redirect } from '@sveltejs/kit';
import { previewUi, requirePreviewUi } from './preview-ui';
import { isAdminDoor, safeAdminNext, signInHref } from '../admin/next';

export function adminGate(signedIn: boolean, url: URL, preview = previewUi()): void {
	if (preview && !signedIn && !isAdminDoor(url.pathname)) redirect(303, signInHref(url.pathname, url.search));
}

/** A-04 §1 on a previewed box: signed in, sign-in has nothing to ask, so it goes straight on to `next` (or A-06),
 *  except the guest panel (`?guest`), which shows signed in too (§6.4). Not previewed, the new door is a 404 and
 *  /host stays the way in. */
export function signInOnward(signedIn: boolean, url: URL, preview = previewUi()): void {
	requirePreviewUi(preview);
	if (signedIn && !url.searchParams.has('guest')) redirect(303, safeAdminNext(url.searchParams.get('next')));
}
