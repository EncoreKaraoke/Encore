<!-- #5515: the Singing sheet as the Now bar's overlay over the (client) pages, on the shallow `singing` entry
  `openSinging` pushes. The page and the tabs stay under it, so a swipe down shows them under the finger, and Back or
  ✕ takes the entry back: the sheet falls from where it was into the bar, and focus goes back to the bar's handle.
  When your song leaves the stage under it, the after-song shows in its place (G-24 §7.4), as on `/turn`. Your turn's
  own first opening is still `/turn`'s screen; so is any other turn screen the stage moves to. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { tick, untrack } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { party } from '$lib/party/store.svelte';
	import { motion } from '$lib/design/motion';
	import { closeSinging, dropSheet, dropSinging } from '$lib/client/shell/history.svelte';
	import { focusOpener } from '$lib/client/shell/sheet-move';
	import { resolveTurnScreen } from './turnState';
	import { watchSong, type AfterSong as AfterMemo, type Sung } from './afterSong';
	import { endedMine } from './handoff';
	import SingingHost from './SingingHost.svelte';
	import AfterHost from './AfterHost.svelte';
	import ReportOver from './ReportOver.svelte';

	const open = $derived(!!page.state.singing);
	let after = $state<AfterMemo | null>(null);
	let sung: Sung | null = null;
	const screen = $derived(
		resolveTurnScreen({
			me: party.me?.singerId,
			now: party.now,
			turns: party.turns,
			lineOrder: party.lineOrder,
			people: party.people,
			nextUp: party.nextUp,
			myTurns: party.myTurns,
			afterSong: !!after
		})
	);
	const singing = $derived(screen === 'singing');

	$effect(() => {
		if (!open) {
			after = null;
			sung = null;
			return;
		}
		const now = party.now;
		const seen = watchSong(
			sung,
			{ singing, now, title: (now && party.songView(now.songId)?.title) ?? '', cheers: party.cheers },
			endedMine()
		);
		sung = seen.sung;
		if (seen.after) after = seen.after;
		else if (singing) after = null;
	});
	// The stage moved on to a turn screen of its own (your next song's You're up, a song that didn't play): `/turn`
	// shows it, in the overlay's entry. Nothing of yours left (Forward onto the entry after the song): the entry empties,
	// so the page is live again.
	$effect(() => {
		if (!open || !party.room || singing || after) return;
		const s = screen;
		untrack(() => {
			if (s === 'up' || s === 'partner' || s === 'failed' || s === 'failed-off')
				void goto(resolve('/turn'), { replaceState: true });
			else dropSinging();
		});
	});
	// G-26 is Singing's: the song gone under it, its entry empties to the overlay's own, so Back leaves the after-song
	// rather than reopening it (#4980). The report stays over the after-song, and goes only with it (DL-BLD-194).
	$effect(() => {
		const sheet = page.state.sheet;
		if (open && !singing && (sheet === 'sound' || (sheet === 'report' && !after))) dropSheet();
	});

	/** C9's fall, from where the sheet stands (a swipe's let-go, Singing's `held`) down past the bar. */
	function fall(node: HTMLElement) {
		// Going: nothing in it takes a tap or focus any more.
		node.inert = true;
		const main = node.querySelector('main');
		const from = main ? new DOMMatrix(getComputedStyle(main).transform).m42 : 0;
		// Closed while it still rises (a quick Back): it stops where it is, so the rise doesn't fight the fall.
		if (main) {
			for (const a of main.getAnimations()) a.cancel();
			main.style.transition = 'none';
			main.style.transform = `translateY(${from}px)`;
		}
		const rest = Math.max(0, node.offsetHeight - from);
		return {
			duration: motion.ms('ui'),
			easing: cubicOut,
			css: (_t: number, u: number) => `transform: translateY(${u * rest}px)`
		};
	}
	// S-06 §6: closed, focus goes back to the bar's handle, unless the close moved it somewhere already. At once, as the
	// sheet starts to fall (it is inert while it goes), and with no fall at all under reduced motion.
	const up = $derived(open && (singing || !!after));
	let wasUp = false;
	$effect(() => {
		const now = up;
		if (wasUp && !now)
			void tick().then(() => {
				const at = document.activeElement;
				if (!at || at === document.body || at.closest('[data-region="singing-overlay"]')) focusOpener();
			});
		wasUp = now;
	});
</script>

{#if up}
	<!-- The after-song is a page of its own: on the screen's ground, not over the page's. -->
	<div class="overlay" class:ground={!singing} data-region="singing-overlay" out:fall>
		{#if singing}
			<SingingHost rise onclose={closeSinging} />
		{:else if after}
			<AfterHost after={after} />
		{/if}
		<ReportOver />
	</div>
{/if}

<style>
	/* Over the page and the bar (40), under the sheets over it (BottomSheet, 50) and the toasts. */
	.overlay {
		position: fixed;
		inset: 0;
		z-index: 45;
	}
	.ground {
		overflow-y: auto;
		background: var(--enc-phase-bg);
	}
</style>
