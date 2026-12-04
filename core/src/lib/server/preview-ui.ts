// The new phone screens before their switch PRs (DL-BLD-58): built into every bundle, but served only in a dev build
// or on a box started with ENCORE_PREVIEW_UI=1, so the owner can try them on a real box while guests get a 404. Each
// switch PR drops the guard for its routes. See docs/FRONTEND.md#route-groups.
import { error } from '@sveltejs/kit';

/** Read once, at start. Vite sets DEV in `vite dev`; a build, and the unit tests, read it as not dev. */
const PREVIEW = import.meta.env.DEV === true || process.env.ENCORE_PREVIEW_UI?.trim() === '1';

/** Are the new screens being previewed? `/tv?ui=next` serves the new TV only then (ENC-TVF-001), and the admin gate
 *  sends a signed-out browser to the new sign-in only then (ENC-ADMA-001). */
export const previewUi = (): boolean => PREVIEW;

/** 404 unless the new screens are being previewed. */
export function requirePreviewUi(preview = PREVIEW): void {
	if (!preview) error(404, 'Not found');
}
