<!-- T-02 Who's here (04 section 3, DL-OWN-23): at every headcount the 8 newest bubbles, fewer when the host chip leaves
  less room (`fitBubbles`, once per change on frame.ts), and "n here"; newest first, the host chip last and never
  shrunk. The newest arrival's bubble is lit and named for the join flourish's 2 s; with the `glow-flicker` extra on,
  it also flickers once, in the flourish slot (`tv/glow-flicker.ts`, TVS-28c). A live room notice takes over the row
  (TVS-17); the host chip stays. No label line (DL-OWN-28). -->
<script lang="ts">
	import type { TvNoticeView } from '$lib/party/types';
	import type { TvSnapshot } from '$lib/party/tv-view';
	import { t } from '$lib/copy/en-tv';
	import { besideHostChip } from '../notices/queue';
	import TvBubbles from '../chips/TvBubbles.svelte';
	import HostChip from '../notices/HostChip.svelte';
	import RoomNotice from '../notices/RoomNotice.svelte';
	import { personOf } from '../person';
	import { fitBubbles, watchFit } from '../fit';
	import { tvClock, TV_HOLD_MS } from '../rotation-clock';
	import { arrival } from '../screens/attract';
	import { warmFlicker } from '../glow-flicker';

	let {
		here,
		people,
		notices,
		flicker = false
	}: {
		here: TvSnapshot['here'];
		people: TvSnapshot['people'];
		notices: readonly TvNoticeView[];
		/** D-48 `glow-flicker` is on: the newcomer's bubble flickers in the flourish slot as it lights (TVS-28c). */
		flicker?: boolean;
	} = $props();
	$effect(() => warmFlicker(flicker));

	const shown = $derived(here.newest.map((p) => personOf(people, p.singerId)).filter((p) => !!p));
	const host = $derived(here.host ? personOf(people, here.host.by.singerId) : null);
	// The host chip stays beside a notice: DL-BLD-89's filter (#4447).
	const told = $derived(besideHostChip(notices, host, here.host?.locks ?? []));

	// The join flourish: the newest arrival, for 2 s on the TV's clock. The first paint lights nobody, nor does the newest
	// leaving, which makes the one before newest again (`arrival`, as on T-01, #5259).
	let seen: string[] | undefined;
	let arriving = $state<string | null>(null);
	let unlight: (() => void) | undefined;
	$effect(() => {
		const newest = here.newest;
		const id = arrival(seen, newest);
		seen = newest.map((p) => p.singerId);
		if (!id) return;
		unlight?.();
		arriving = id;
		unlight = tvClock.hold(TV_HOLD_MS.joinFlourish, () => (arriving = null));
	});
	$effect(() => () => unlight?.());

	let row = $state<HTMLElement>();
	let count = $state<HTMLElement>();
	let fit: ReturnType<typeof watchFit> | null = null;
	$effect(() => {
		if (!row || !count) return;
		const [r, c] = [row, count];
		// #4689: a host chip that lists its locks leaves the bubbles less than their 8, so the last ones go and "n here"
		// stays whole beside them.
		fit = watchFit(r, () => fitBubbles(r, c));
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

<div class="here" data-whos-here>
	<div class="people">
		<RoomNotice notices={told}>
			<!-- No label line (DL-OWN-28): the bubbles and "n here" say it, so "Who's here" is the row's name only. -->
			<div class="row" role="group" aria-label={t.tv.whosHere.label} bind:this={row}>
				<TvBubbles
					people={shown}
					count={here.count}
					newcomer={shown.find((p) => p.id === arriving)}
					flicker={flicker}
				/>
				<span class="count" bind:this={count}>{t.tv.whosHere.count(here.count)}</span>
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
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-width: 0;
		contain: layout paint;
	}
	.count {
		flex: none;
		font-size: var(--enc-font-size-tv960-secondary);
		font-variant-numeric: tabular-nums;
	}
	.host {
		display: flex;
		flex: none;
	}
</style>
