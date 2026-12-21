// #4133: a phone left open on an older build moves to the one core serves now, at a quiet moment: its next tap on a
// link (a full load in place of SvelteKit's), or when it comes back from the background with nothing open. Each move
// counts against #3927's reload cap, so a core whose build keeps changing can't loop a phone.
import { onMount } from 'svelte';
import { version } from '$app/environment';
import { beforeNavigate } from '$app/navigation';
import { page } from '$app/state';
import { heldSheets } from '$lib/components/enc/sheet/back-hold';
import { onceCap } from '$lib/reload-cap';
import { phoneBusy } from './phone-busy';
import { ops } from './ops-queue';

/** A snapshot this long after the page shows again still counts as its coming back (the socket reopens first). */
const RETURN_MS = 15_000;

/** Core serves another build than this page's. */
let stale = false;
/** When the page last showed again after being hidden; 0 once that return is spent. */
let shownAt = 0;

/** #3927's cap, spent for the page's life once it refuses (#4151 review). */
const mayReload = onceCap();
/** An op is sent and not yet answered: a reload now would lose its ack and its toast (#4151 review). */
const sending = () => ops()?.sending ?? false;

/** A return's reload waited on ops in flight: asked once more when the last is answered (#4158 review). */
let afterOps = false;

function reloadIfQuiet(): void {
	shownAt = 0;
	afterOps = stale && sending();
	if (stale && !afterOps && !phoneBusy(page.state, heldSheets.open, document.activeElement) && mayReload())
		location.reload();
}

/** session.ts, after each frame the ops queue reads: the last op in flight may be answered now. Never on a drop: the
 *  phone is offline then, so a reload would load the cached old build and spend a cap slot (#4165 review). */
export function opsSettled(): void {
	if (afterOps && !sending()) reloadIfQuiet();
}

/** session.ts's `onBuild`: each snapshot's build. A phone back from the background hears it once its socket reopens. */
export function noteBuild(served: string): void {
	stale = served !== version;
	if (shownAt && Date.now() - shownAt < RETURN_MS) reloadIfQuiet();
}

/** Both phone shells, (client) and (moment), call this once as they mount. */
export function useBuildReload(): void {
	beforeNavigate((nav) => {
		if (!stale || nav.type !== 'link' || nav.willUnload || !nav.to || sending() || !mayReload()) return;
		nav.cancel();
		location.href = nav.to.url.href;
	});
	onMount(() => {
		const seen = () => {
			if (document.visibilityState === 'hidden') {
				shownAt = 0;
				afterOps = false;
			} else if (stale) reloadIfQuiet();
			else shownAt = Date.now();
		};
		document.addEventListener('visibilitychange', seen);
		return () => document.removeEventListener('visibilitychange', seen);
	});
}
