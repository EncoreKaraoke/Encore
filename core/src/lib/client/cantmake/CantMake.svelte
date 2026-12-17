<!-- S-10 Can't make songs right now (D-12, D-13, C16): a full page over the page it was opened on, a shallow state of
  that URL (AR-33). It tells everyone the box can't make new songs, lists the held ones, and says the box's admin was
  told. Nothing here fixes it, and it turns to "Made again" in place when the warning clears: the title says so, with no
  plate and no row tag (R5-91, R5-92). Your held pick's "Held" line on The line opens it (G-20, #5089). PartyCantMake
  hands it the party store's view; the C16 gallery hands it fixtures. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import type { SongView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import type { CantMakeRow } from './cantmake';

	let {
		off,
		rows,
		admin,
		songOf,
		onclose
	}: {
		/** The maker is off (D-12); false is "Made again". */
		off: boolean;
		rows: CantMakeRow[];
		/** The box admin's first name, when the box has one. */
		admin?: string;
		songOf: (id: string) => SongView | null;
		onclose: () => void;
	} = $props();

	const s = t.state.cantMake;

	let title = $state<HTMLElement | null>(null);
	// The page covers the screen, so its title is already in view; the gallery's box isn't scrolled to.
	onMount(() => title?.focus({ preventScroll: true }));
</script>

<!-- Escape on the page itself only, so a sheet or dialog open on top closes alone. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<main
	class="cantmake"
	data-region="cantmake"
	data-screen="S-10"
	onkeydown={(e) => {
		if (e.key === 'Escape' && !e.defaultPrevented) onclose();
	}}
>
	<div class="top">
		<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={onclose}
			><Back aria-hidden="true" /></Button
		>
		<h2 class="big" tabindex="-1" bind:this={title}>{off ? s.title : s.onTitle}</h2>
		<!-- Mounted in both states, so a change either way is announced (at mount the title takes focus instead). -->
		<p class="vh" role="status">{off ? s.title : s.onTitle}</p>
	</div>
	<!-- §3: S-01's connection plate under the title when offline; the shell's own is under this page (#5089). -->
	<ScreenBanner over />

	{#if rows.length}
		<section data-region="cantmake-held">
			<h3>{off ? s.heldHeading : s.makingHeading}</h3>
			<ul>
				{#each rows as row (row.turnId)}
					{@const song = songOf(row.songId)}
					<li class="row">
						<SongArt song={song} size="row" />
						<span class="tx">
							<b>{song?.title ?? ''}</b>
							<span class="who">{row.owner}</span>
							{#if off}<span class="tags"><Tag label={s.heldTag} variant="warn" /></span>{/if}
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
		/* Its width in its own text size, for the footer below (#5813). */
		container: screen / inline-size;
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
		min-width: 0;
	}
	/* "Keeps its place" wraps inside the row at 200 %, not off the screen, in LineRow's rounded box (#5188, #5822). */
	.tags > :global(.tag) {
		max-width: 100%;
		white-space: normal;
		border-radius: calc(max(0.5lh, var(--enc-size-icon-xs) / 2) + var(--enc-space-3xs));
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
	/* #5813: at 200 % text Ready songs follows the list instead, so it never covers the held songs (as #5805's). */
	@container screen (width < 12em) {
		.foot {
			position: static;
		}
	}
</style>
