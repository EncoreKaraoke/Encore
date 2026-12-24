// Crossing the canvas breakpoint swaps PhoneShell and WideShell (#6066), which remounts the page a frame or so after
// the resize. A handle, box or click taken in between lands on the outgoing shell's copy: detached, hidden, or gone.
// The (client) layout swaps on CANVAS_QUERY (37.5em, ENC-NGW-001), not WIDE_QUERY, so this waits on the same query.
import type { Page } from '@playwright/test';
import { CANVAS_QUERY } from '$lib/components/enc/layout-queries';

/** From now on, `page.setViewportSize` resolves only once the shell the new width asks for is the one drawn. A page
 *  with no phone shell (the TV, admin, a gallery) waits for nothing. */
export function settleShellOnResize(page: Page): void {
	const resize = page.setViewportSize.bind(page);
	page.setViewportSize = async (size) => {
		await resize(size);
		await page.waitForFunction(
			(query) => {
				const shells = document.querySelectorAll('[data-shell="phone"], [data-shell="wide"]');
				if (!shells.length) return true;
				const want = matchMedia(query).matches ? 'wide' : 'phone';
				return shells.length === 1 && shells[0]!.getAttribute('data-shell') === want;
			},
			CANVAS_QUERY,
			{ timeout: 10_000 }
		);
	};
}
