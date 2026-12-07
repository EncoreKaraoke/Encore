<!-- S-09 Room is waking up (AR-25, AR-28, C16): the box is starting, so the layout shows this in place of the page, at
  the requested URL, with no Now bar. It tries again by itself on AR-25's schedule, never while the tab is hidden, and at
  once when the phone comes back online or the tab is shown. No controls; focus starts on the heading. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import MomentShell from './MomentShell.svelte';
	import SkeletonShelf from '$lib/components/enc/loading/SkeletonShelf.svelte';
	import { RetryLoop, retryDelayMs } from '$lib/client/state/useRetry.svelte';
	import { layout } from '$lib/client/layout.svelte';

	const shelfLayout = $derived(layout.size === 'wide' ? 'grid-one-row' : 'rail');

	onMount(() => {
		document.querySelector<HTMLElement>('[data-screen="S-09"] h2')?.focus();
		// Each try re-runs the layout's load; the box is ready once it stops saying it is starting.
		let arrived = false;
		const loop = new RetryLoop(async () => {
			if (document.hidden) return false;
			await invalidateAll();
			return (arrived = !page.data.starting);
		});
		const now = () => void loop.run();
		const shown = () => document.visibilityState === 'visible' && now();
		window.addEventListener('online', now);
		document.addEventListener('visibilitychange', shown);
		// The page's own load was the first try: the next waits 0.5 s, then 1 s, 2 s, 4 s, 8 s (S-09 §7.2).
		loop.tries = 1;
		const first = setTimeout(now, retryDelayMs(0));
		return () => {
			clearTimeout(first);
			loop.stop();
			// The room arrived: focus goes to the page's heading once it has rendered, so the person hears it (§6).
			if (arrived)
				setTimeout(() => {
					const h = document.querySelector<HTMLElement>('[data-ui="enc"] main h1, [data-ui="enc"] main h2');
					if (h && !h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
					h?.focus();
				});
			window.removeEventListener('online', now);
			document.removeEventListener('visibilitychange', shown);
		};
	});
</script>

<MomentShell
	screen="S-09"
	spinner
	busyLabel={t.state.waking.sr}
	title={t.state.waking.title}
	text={t.state.waking.body}
>
	<!-- The room's shape is already there: two shelves of three tiles, no subtitle line; on wide, one-row grids
	  (S-09 §3). -->
	<div class="shelves" data-region="moment-skeleton" aria-hidden="true">
		<SkeletonShelf count={3} sub={false} label={null} layout={shelfLayout} />
		<SkeletonShelf count={3} sub={false} label={null} layout={shelfLayout} />
	</div>
</MomentShell>

<style>
	/* The shelves stack with no gap of their own, as the prototype's two `section.grp` in one plain block. */
	.shelves {
		display: grid;
	}
</style>
