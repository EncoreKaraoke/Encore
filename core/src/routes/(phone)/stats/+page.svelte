<!-- Public party page: aggregate only, no singer names — `plays` has no singer column. docs/FRONTEND.md#stats -->
<script lang="ts">
	import Bars from '$lib/charts/Bars.svelte';
	import Trend from '$lib/charts/Trend.svelte';
	import PageHeader from '$lib/ui/PageHeader.svelte';
	import * as Alert from '$lib/components/ui/alert';
	import { Badge } from '$lib/components/ui/badge';
	import InfoTip from '$lib/ui/InfoTip.svelte';
	import { count } from '$lib/metrics-format';

	/* The shapes and the fetch live in `+page.ts`, not here: the data has to be in the navigation result BEFORE the
	   document commits, or a popped scroll offset clamps to 0 on a page that is still empty. See that file. */
	import type { SongTally, Stats } from './+page';

	interface Props {
		data: {
			stats: Stats | null;
			failed: boolean;
			/** The trend's right edge, from the same request that computed `window.since`. */
			now: number;
		};
	}
	let { data }: Props = $props();
	// Aliased so every tile and chart below reads the names it always read.
	const stats = $derived(data.stats);
	const now = $derived(data.now);

	const tallyFingerprint = (rows: SongTally[]) => rows.map((s) => `${s.mediaId}:${s.plays}`).join('|');
	/** On a young install the window covers the whole log, and one chart printed twice reads as a bug. */
	const recentDiffers = $derived.by(() => {
		if (!stats || stats.topRecent.length === 0) return false;
		return tallyFingerprint(stats.topSongs) !== tallyFingerprint(stats.topRecent);
	});
</script>

<svelte:head><title>Encore — stats</title></svelte:head>

<section class="stats">
	<!-- Keep `title="Party stats"` a literal here and on <main>: tests/playwright/world/selectors.ts anchors that exact text. -->
	<!-- You's door is the one link here since the old room scope went (#2821). -->
	<PageHeader title="Party stats" icon="sparkle" back={{ href: '/settings/you', label: 'Back' }} />

	<main aria-label="Party stats">
		{#if data.failed}
			<Alert.Root variant="destructive"><Alert.Title>Could not load stats.</Alert.Title></Alert.Root>
		{:else}
			{#if stats}
				<!-- The window, once, as a range chip (#1468). NOT a live region: the load runs before the document commits. -->
				<span
					><Badge
						><span aria-hidden="true">{stats.window.days} d</span><span class="vh"
							>Last {count(stats.window.days, 'day')}</span
						></Badge
					></span
				>

				<!-- FLAT ON THE GROUND (#1436): no card per number. The one number that is this screen's point takes the
					 display rung; the other two are rows split by the rule. -->
				<div class="hero tile">
					<span class="n">{stats.sings.total}</span>
					<span class="k">Songs sung</span>
					<span class="sub">{stats.sings.window} in the last {count(stats.window.days, 'day')}</span>
				</div>
				<dl class="rows">
					<div class="tile">
						<dt class="k">Ready to sing</dt>
						<!-- Catalog counts every search result ever seen, so it stays a footnote, never the headline. -->
						<dd>
							<span class="n">{stats.library.ready}</span>
							<Badge>{stats.library.catalog} found</Badge>
						</dd>
					</div>
					<div class="tile">
						<dt class="k">Different songs</dt>
						<dd><span class="n">{stats.sings.distinctSongs}</span></dd>
					</div>
				</dl>

				<section aria-labelledby="most-sung">
					<h2 class="grouphead" id="most-sung">Most sung</h2>
					<Bars
						rows={stats.topSongs.map((s) => ({ label: s.title, value: s.plays }))}
						unit="sings"
						one="sing"
						empty="Nobody has sung yet"
					/>
				</section>

				{#if recentDiffers}
					<section aria-labelledby="hot-lately">
						<h2 class="grouphead" id="hot-lately">Hot lately</h2>
						<Bars rows={stats.topRecent.map((s) => ({ label: s.title, value: s.plays }))} unit="sings" one="sing" />
					</section>
				{/if}

				<section aria-labelledby="top-artists">
					<!-- The normalizer stores null rather than guess, so some sings have no artist to attribute. -->
					<div class="head-row">
						<h2 class="grouphead" id="top-artists">Top artists</h2>
						<InfoTip text="Songs we couldn't match to an artist aren't counted." />
					</div>
					<Bars
						rows={stats.topArtists.map((a) => ({ label: a.artist, value: a.plays }))}
						unit="sings"
						one="sing"
						empty="No artists identified yet"
					/>
				</section>

				<section aria-labelledby="per-day">
					<div class="head-row">
						<h2 class="grouphead" id="per-day">Sings per day</h2>
						<InfoTip text="No bar means nothing was sung — or the server was off. We can't tell those apart." />
					</div>
					<Trend points={stats.perDay} since={stats.window.since} until={now} />
				</section>
			{/if}
		{/if}
	</main>
</section>

<style>
	/* Gaps on this page stay in rem on purpose: the --space-* scale is flat px, so tokenising them would freeze the
	   spacing under text zoom while the type it separates keeps growing. */
	.stats {
		display: grid;
		gap: 1rem;
		/* The settings scopes' page shell (`SettingsScope`), so moving between them shifts nothing (#1654); --dock-h
		   reserves the dock. */
		padding: var(--space-md) 0 calc(var(--dock-h, 0px) + 28px);
		max-width: var(--measure-grid);
		/* PageHeader caps on --page-measure, so match it here or the header and its content disagree. */
		--page-measure: var(--measure-grid);
		/* .app-shell is a centred flex column: a cap alone shrinks from the right, so keep the stretch. */
		width: 100%;
		margin-inline: auto;
	}
	/* The row gap is the section boundary, in rem for the reason above, so the grouphead drops its own top rung. */
	/* `minmax(0, 1fr)` on both grids: the trend's 30 bars have a wide min-content, and an `auto` track grows to it,
	   which scrolled the page sideways once there was no card to hold it in. */
	.stats,
	main {
		grid-template-columns: minmax(0, 1fr);
	}
	main {
		display: grid;
		gap: 1.5rem;
		padding-inline: var(--space-2xl);
	}
	main .grouphead {
		margin: 0 0 var(--space-sm);
		/* No eyebrows (#1455): dim sentence case, as the settings scopes draw their section heads. */
		font-size: var(--type-meta);
		font-weight: 600;
		letter-spacing: normal;
		text-transform: none;
	}
	/* The empty line starts under its heading, which has no inline margin here. */
	main :global(.encore-empty) {
		padding-inline: 0;
	}

	/* The screen's point: its one number at the Spotlight's display rung, tracked in as the spec draws it. */
	.hero {
		display: grid;
		gap: 0.2rem;
	}
	.hero .n {
		font-size: var(--type-display);
		font-weight: 800;
		letter-spacing: -0.02em;
		line-height: var(--lh-tight);
		font-variant-numeric: tabular-nums;
	}
	.hero .k {
		font-size: var(--type-title);
	}

	/* The other numbers: a row each, the name at the start and the value at the end, split by the decorative rule. */
	.rows {
		margin: 0;
		font-size: var(--type-body);
	}
	.rows > * {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 1rem;
		padding-block: 0.75rem;
	}
	.rows > * + * {
		border-top: 1px solid var(--role-rule);
	}
	.rows dd {
		margin: 0;
	}
	.rows .n {
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.sub {
		font-size: var(--type-meta);
		color: var(--role-ink-dim);
	}
	/* A heading and its (i) on one line; opened, the sentence takes the line under them (#1468). */
	.head-row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-sm);
		margin-bottom: var(--space-sm);
	}
	main .head-row .grouphead {
		margin: 0;
	}
</style>
