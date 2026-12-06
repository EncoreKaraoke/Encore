<!-- S-10 Can't make songs right now (D-12, D-13, C16): a full page over the page it was opened on, a shallow state of
  that URL (AR-33). It tells everyone the box can't make new songs, lists the held ones, and says the box's admin was
  told. Nothing here fixes it; it reads only the party store, and turns to "Made again" in place when the warning
  clears. shortcut: the line's "Held" link (G-20) opens it once The line is built; until then `?state=cantmake`. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Alert } from '$lib/components/ui/alert';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import { cantMakeRows, makerOff } from './cantmake';

	let { onclose }: { onclose: () => void } = $props();

	const s = t.state.cantMake;
	const off = $derived(makerOff(party.room?.boxWarnings));
	const rows = $derived(
		cantMakeRows({
			off,
			lineOrder: party.lineOrder,
			turns: party.turns,
			nameOf: (id) => party.people.get(id)?.firstName ?? ''
		})
	);
	const admin = $derived(party.room?.boxAdmin?.firstName);

	let title = $state<HTMLElement | null>(null);
	onMount(() => title?.focus());
</script>

<!-- Escape on the page itself only, so a sheet or dialog open on top closes alone. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<main
	class="cantmake"
	data-ui="enc"
	data-region="cantmake"
	data-screen="S-10"
	onkeydown={(e) => {
		if (e.key === 'Escape' && !e.defaultPrevented) onclose();
	}}
>
	<div class="top">
		<Button variant="secondary" size="icon" aria-label={s.back} onclick={onclose}><Back aria-hidden="true" /></Button>
		<h2 class="big" tabindex="-1" bind:this={title}>{s.title}</h2>
	</div>

	<div data-region="cantmake-plate">
		<Alert variant={off ? 'warn' : 'ok'} role="status">
			{#if off}<Info aria-hidden="true" />{:else}<Check aria-hidden="true" />{/if}
			<!-- One paragraph, its bold lead run in (the prototype's `<span><b>…</b> …</span>`). -->
			<span><b>{off ? s.offTitle : s.onTitle}</b> {off ? s.offBody : s.onBody}</span>
		</Alert>
	</div>

	{#if rows.length}
		<section data-region="cantmake-held">
			<h3>{off ? s.heldHeading : s.makingHeading}</h3>
			<ul>
				{#each rows as row (row.turnId)}
					{@const song = party.songView(row.songId)}
					<li class="row">
						<SongArt song={song} size="row" />
						<span class="tx">
							<b>{song?.title ?? ''}</b>
							<span class="who">{row.owner}</span>
							<span class="tags"><Tag label={off ? s.heldTag : s.makingTag} variant={off ? 'warn' : 'info'} /></span>
						</span>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if off}
		<p class="note" data-region="cantmake-note">{admin ? s.adminTold(admin) : s.adminToldNone}</p>
	{/if}

	<div class="foot" data-region="cantmake-foot">
		<Button variant="primary" size="action" block onclick={() => void goto(`${resolve('/browse/room')}?f=ready`)}
			><Music aria-hidden="true" />{s.seeReady}</Button
		>
	</div>
</main>

<style>
	/* Over the page beneath and ending at the Now bar's top (its published height), under the bar (z 40) and every
	   sheet (50), so the bar stays as on any page and the pinned primary sits just above it. */
	.cantmake {
		position: fixed;
		inset: 0;
		z-index: 30;
		display: flex;
		flex-direction: column;
		/* The prototype's page body (`.bd`): its gap between blocks. */
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		bottom: var(--dock-h, 0rem);
		overflow-y: auto;
		/* The room's ground and glow, as EncShell paints them under every page (the prototype's `.screen`). */
		background:
			radial-gradient(ellipse 90% 45% at 80% -8%, var(--enc-phase-room-glow) 0, transparent 70%), var(--enc-phase-bg);
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
	}
	.big {
		flex: 1;
		min-width: 0;
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-page-title);
		line-height: var(--enc-font-line-height-tight);
		outline: none;
	}
	h3 {
		margin: 0 0 var(--enc-space-sm);
		font-size: var(--enc-font-size-phone-title);
		line-height: var(--enc-font-line-height-tight);
	}
	ul {
		display: grid;
		gap: var(--enc-space-2xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	/* The prototype's `.librow`: title, owner and tag each on their own line. */
	.row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: calc(var(--enc-size-row) + var(--enc-space-2xs));
		padding: var(--enc-space-xs) var(--enc-space-sm) var(--enc-space-xs) var(--enc-space-xs);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-base);
	}
	.tx {
		flex: 1;
		display: grid;
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	.tx b {
		overflow-wrap: anywhere;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-3xs);
	}
	.who,
	.note {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.note {
		margin: 0;
		max-width: var(--enc-size-measure);
		text-wrap: pretty;
	}
	/* Tablet: the prototype's page column, 1.8 phones, centred. Wide: beside the rail (the layout sets `left`), the
	   column at the content's left edge and the title at display size (S-10 §3). */
	@media (width > 37.5em) {
		.cantmake > :global(*) {
			width: 100%;
			max-width: calc(var(--enc-size-phone) * 1.8);
			margin-inline: auto;
		}
	}
	@media (width >= 64em) {
		.cantmake {
			padding-inline: var(--enc-space-xl);
		}
		.cantmake > :global(*) {
			margin-inline: 0;
		}
		.big {
			font-size: var(--enc-font-size-phone-display);
		}
	}
	/* The primary stays in view however long the list runs (R4A-05). */
	.foot {
		position: sticky;
		bottom: 0;
		margin-top: auto;
		padding-top: var(--enc-space-sm);
		background: var(--enc-phase-bg);
	}
</style>
