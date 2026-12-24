<!-- G-11 Surprise me: one random ready song for a guest with no idea, with Add and Another, in C9's sheet over Discover.
  The pick is the server's (D-36); offline, Another picks from Discover's cached Ready tonight shelf under the same
  rules. Add stays in the sheet, which then offers "Added · see the line". Another keeps focus and the card announces
  the new title. The card opens G-10's sheet in this one's place. Loaded only when it opens (AR-08).
  shortcut: the wide dialog is C9's own (phase 5 polish). -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { Song } from '$lib/party/phone-view';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import { openSongSheet, sheetToDrawer } from '$lib/client/shell/history.svelte';
	import SurpriseCard from './SurpriseCard.svelte';
	import { SurprisePicker } from './picker.svelte';

	interface Props {
		open: boolean;
		/** Discover's Ready tonight songs, for an offline Another (§7). */
		cached: Song[];
		/** Songs sung tonight, which an offline pick leaves out too. */
		sung: string[];
		onclose: () => void;
	}
	let { open, cached, sung, onclose }: Props = $props();

	const picker = new SurprisePicker(
		() => cached,
		() => sung
	);
	const pick = $derived(picker.pick);
	const view = $derived(picker.view);
	const next = () => picker.next();
	$effect(() => {
		if (open) picker.askIfDue();
	});
</script>

<ResponsiveSheet
	open={open}
	title={t.surprise.title}
	size="auto"
	aria-label={t.surprise.label}
	data-region="surprise"
	onclose={onclose}
>
	<Loading pending={pick === null} label={t.state.loading.generic} shape="shelf" count={1} sub={false}>
		{#if pick && 'empty' in pick}
			<p class="line">{t.surprise.empty}</p>
		{:else if pick && 'error' in pick}
			<p class="line" role="alert">{t.surprise.error}</p>
		{:else if view}
			<SurpriseCard song={view} onopen={() => openSongSheet(view.id, true)} />
		{/if}
	</Loading>
	{#snippet footer()}
		{#if pick && 'empty' in pick}
			<SheetActions secondary={{ label: t.browse.back, size: 'tap', onclick: onclose }} />
		{:else if pick && 'error' in pick}
			<SheetActions
				secondary={{ variant: 'secondary', label: t.state.tryAgain, size: 'tap', onclick: () => void next() }}
			/>
		{:else if view}
			<SheetActions
				primary={picker.isAdded(view.id)
					? { variant: 'secondary', label: t.surprise.added, icon: Check, onclick: () => sheetToDrawer('line') }
					: { label: t.song.addLabel, icon: Plus, onclick: () => picker.adder.add(view) }}
				secondary={{ label: t.surprise.another, icon: Restart, size: 'tap', onclick: () => void next() }}
			/>
		{/if}
	{/snippet}
</ResponsiveSheet>

<style>
	.line {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
</style>
