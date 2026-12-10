<!-- T-02 Who's here (04 section 3): 1-4 people every chip, 5-8 as many chips as fit before "+ n more" (`fitRow`, once
  per change on frame.ts), 9 and up the 8 newest bubbles, fewer when the host chip leaves less room (`fitBubbles`), and
  "n here"; newest first, the host chip last and never
  shrunk. The newest arrival is lit for the join flourish's 2 s; with the `glow-flicker` extra on, its chip also
  flickers once, in the flourish slot (`tv/glow-flicker.ts`, TVS-28c). A live
  room notice takes over the row and its label (TVS-17); the host chip stays. -->
<script lang="ts">
	import type { TvNoticeView } from '$lib/party/types';
	import type { TvSnapshot } from '$lib/contract';
	import { ROOM_CONTROLS } from '$lib/contract/roles';
	import { t } from '$lib/copy/en-tv';
	import TvChip from '../chips/TvChip.svelte';
	import TvBubbles from '../chips/TvBubbles.svelte';
	import HostChip from '../notices/HostChip.svelte';
	import RoomNotice from '../notices/RoomNotice.svelte';
	import { personOf } from '../person';
	import { fitBubbles, fitRow, hereTier, watchFit } from '../fit';
	import { tvClock, TV_HOLD_MS } from '../rotation-clock';
	import { glowFlicker, warmFlicker } from '../glow-flicker';

	let {
		here,
		people,
		notices,
		flicker = false
	}: {
		here: TvSnapshot['here'];
		people: TvSnapshot['people'];
		notices: readonly TvNoticeView[];
		/** D-48 `glow-flicker` is on: the newcomer's chip flickers in the flourish slot as it lights (TVS-28c). */
		flicker?: boolean;
	} = $props();
	$effect(() => warmFlicker(flicker));

	const HOST_NOTICES = new Set(['notice.host', 'notice.hostNow']);

	const shown = $derived(here.newest.map((p) => personOf(people, p.singerId)).filter((p) => !!p));
	const tier = $derived(hereTier(here.count));
	const host = $derived(here.host ? personOf(people, here.host.by.singerId) : null);
	// The host chip stays beside a notice, so the host's own notice of what it already says (that they are host, a
	// lock it lists) would say it twice (#4447).
	const chipSays = (n: TvNoticeView) => {
		if (!host || !here.host || n.by?.id !== host.id) return false;
		if (HOST_NOTICES.has(n.key)) return true;
		if (n.key !== 'notice.lock') return false;
		const locks: readonly string[] = here.host.locks;
		// "Locked everything" repeats the chip only when every control is locked: only then does HostChip say so.
		return !n.what || n.what === 'all' ? locks.length >= ROOM_CONTROLS.length : locks.includes(n.what);
	};
	const told = $derived(notices.filter((n) => !chipSays(n)));

	// The join flourish: the newest arrival, for 2 s on the TV's clock; the first paint lights nobody.
	let seen: string | undefined;
	let arriving = $state<string | null>(null);
	$effect(() => {
		const id = here.newest[0]?.singerId;
		if (seen === undefined || id === seen || !id) return void (seen = id ?? seen ?? '');
		seen = id;
		arriving = id;
		return tvClock.hold(TV_HOLD_MS.joinFlourish, () => (arriving = null));
	});

	let row = $state<HTMLElement>();
	let more = $state<HTMLElement>();
	let count = $state<HTMLElement>();
	let fit: ReturnType<typeof watchFit> | null = null;
	$effect(() => {
		if (!row || tier === 'full') return;
		const r = row;
		const m = more;
		const c = count;
		// The host chip is beside the row, not in it, so the row's own width is what the chips may use.
		if (tier === 'fit' && m)
			fit = watchFit(r, () =>
				fitRow(r, { items: [...r.querySelectorAll<HTMLElement>('[data-here-chip]')], more: m, total: here.count })
			);
		// #4689: a host chip that lists its locks leaves the bubbles less than their 8, so the last ones go and "n here"
		// stays whole beside them.
		else if (tier === 'bubbles' && c) fit = watchFit(r, () => fitBubbles(r, c));
		return () => {
			fit?.stop();
			fit = null;
		};
	});
	// Membership, names and the host refit; nothing else does (T-02 section 7).
	$effect(() => {
		void shown.map((p) => p.id + p.firstName).join();
		void host?.id;
		fit?.refit();
	});
</script>

<div class="here" data-whos-here data-tier={tier}>
	<div class="people">
		<RoomNotice notices={told}>
			<p class="label">{t.tv.whosHere.label(here.count)}</p>
			<div class="row" bind:this={row}>
				{#if tier === 'bubbles'}
					<TvBubbles people={shown} count={here.count} newcomer={shown.find((p) => p.id === arriving)} />
					<span class="count" bind:this={count}>{t.tv.whosHere.count(here.count)}</span>
				{:else}
					{#each shown as p (p.id)}
						<span class="slot" data-here-chip {@attach glowFlicker(flicker && p.id === arriving, { slot: true })}
							><TvChip person={p} size="md" showHost={p.id === host?.id} arriving={p.id === arriving} /></span
						>
					{/each}
					<span class="count" bind:this={more} hidden></span>
				{/if}
			</div>
		</RoomNotice>
	</div>
	<!-- Last, and never shrunk; it stays while a notice has the row. -->
	{#if host && here.host}<span class="host" data-host-slot
			><HostChip host={host} locks={here.host.locks} sayLocks /></span
		>{/if}
</div>

<style>
	.here {
		display: flex;
		align-items: flex-end;
		gap: var(--enc-space-lg);
	}
	.people {
		display: flex;
		flex: 1 1 0;
		flex-direction: column;
		gap: var(--enc-space-2xs);
		min-width: 0;
	}
	.label {
		margin: 0;
		font-size: var(--enc-font-size-tv960-secondary);
		color: var(--enc-color-text-secondary);
	}
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-width: 0;
		contain: layout paint;
	}
	.slot {
		display: flex;
		flex: none;
	}
	/* #5141: `fitRow` squeezes a lone chip that doesn't fit beside "+ n more": the chip, not the count, gives way, its
	   name to "…" (TV-09). */
	.slot:global([data-fit-squeeze]) {
		flex: 0 1 auto;
		min-width: 0;
	}
	.slot:global([data-fit-squeeze]) > :global(.chip) {
		flex-shrink: 1;
	}
	/* `fitRow` hides chips that don't fit. */
	.row :global([data-here-chip][hidden]) {
		display: none;
	}
	.count {
		flex: none;
		font-size: var(--enc-font-size-tv960-secondary);
		font-variant-numeric: tabular-nums;
	}
	.count[hidden] {
		display: none;
	}
	.host {
		display: flex;
		flex: none;
	}
</style>
