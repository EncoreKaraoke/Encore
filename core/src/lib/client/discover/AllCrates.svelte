<!-- G-09 All crates: every crate guests can see as Browse tiles (C4), the featured one first, then the phase's, then
  the room's order. The list streams in under S-04's Loading. No room control here: featuring is H-10's. There is no
  crate-list delta (D-09), so a feature or a phase change reorders the tiles from the room, and the list is fetched
  again on coming back to the page once it is a minute old. A tile pushes G-08.
  Back with no in-app entry goes to Discover. shortcut: the tablet and wide layouts are phase 5. -->
<script lang="ts">
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { ApiError, ApiOk, CrateSummary } from '$lib/contract';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import EmptyCard from '$lib/components/enc/empty/EmptyCard.svelte';
	import BrowseTile from '$lib/components/enc/browse-tile/BrowseTile.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Host from '$lib/components/enc/icons/Host.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import { CRATES_STALE_MS, crateCaption, crateOrder, cratesSub, withFeatured } from './all-crates';

	let { crates }: { crates: Promise<CrateSummary[] | null> } = $props();

	// The streamed list: undefined while on the way, null when it failed.
	let list = $state<CrateSummary[] | null | undefined>(undefined);
	let fetchedAt = 0;
	$effect(() => {
		const p = crates;
		list = undefined;
		void p.then((l) => {
			if (p !== crates) return;
			list = l;
			fetchedAt = Date.now();
		});
	});

	// D-09: no delta for the list, so coming back to a page left open a while asks again.
	$effect(() => {
		const again = async () => {
			if (document.visibilityState !== 'visible' || !list || Date.now() - fetchedAt < CRATES_STALE_MS) return;
			fetchedAt = Date.now();
			try {
				const body = (await fetch('/api/room/crates').then((r) => r.json())) as ApiOk<CrateSummary[]> | ApiError;
				if (body.ok) list = body.data;
			} catch {
				// The tiles on screen stay; the next return asks again.
			}
		};
		document.addEventListener('visibilitychange', again);
		return () => document.removeEventListener('visibilitychange', again);
	});

	const shown = $derived(
		list ? crateOrder(withFeatured(list, party.room?.featuredCrateId), party.room?.phase ?? null) : []
	);
	const sub = $derived(cratesSub(shown, (id) => party.people.get(id)?.firstName));
	const TILE_COLOURS = ['cheer', 'primary', 'add', 'late'] as const;

	// Back: the entry before when it is the app's own, else Discover in its place (G-09 §6).
	let inApp = false;
	afterNavigate((nav) => {
		if (nav.type !== 'enter' && nav.from && nav.from.url.pathname !== page.url.pathname) inApp = true;
	});
	function back() {
		if (inApp) history.back();
		else void goto(resolve('/'), { replaceState: true });
	}
</script>

<main data-ui="enc" data-region="crates" class="crates">
	<div class="top" data-region="crates-head">
		<Button variant="secondary" size="icon" aria-label={t.browse.back} onclick={back}
			><Back aria-hidden="true" /></Button
		>
		<h2 class="big" tabindex="-1">{t.crates.title}</h2>
	</div>

	<Loading pending={list === undefined} label={t.state.loading.generic} shape="tiles" count={4}>
		{#if list === null}
			<div class="error" role="alert">
				<p>{t.crates.error}</p>
				<span
					><Button variant="secondary" size="tap" onclick={() => void invalidateAll()}>{t.state.tryAgain}</Button></span
				>
			</div>
		{:else if shown.length}
			<p class="sub">{sub}</p>
			<ul class="btiles" data-region="crates-grid">
				{#each shown as crate, i (crate.id)}
					<li>
						<BrowseTile
							href={`/crates/${crate.id}`}
							label={crate.name}
							caption={crateCaption(crate)}
							icon={crate.featured ? Star : Host}
							colour={TILE_COLOURS[i % TILE_COLOURS.length]!}
						/>
					</li>
				{/each}
			</ul>
		{:else}
			<div data-region="crates-empty">
				<EmptyCard title={t.crates.empty.title} body={t.crates.empty.body}>
					{#snippet actions()}
						<Button variant="primary" size="tap" href={resolve('/search')}
							><Search aria-hidden="true" />{t.crates.empty.action}</Button
						>
					{/snippet}
				</EmptyCard>
			</div>
		{/if}
	</Loading>
</main>

<style>
	.crates {
		display: grid;
		/* The prototype's `.bd` and `.top`: the page's lg gap, the header a 44 px row. */
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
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
	/* Pulled up under the title (G-09 §3.2). */
	.sub {
		margin: calc(var(--enc-space-md) * -1) 0 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* Two across at 390; one a row once two no longer fit, at 130 % text too (G-09 §3.3, auto-fill). */
	.btiles {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, calc(var(--enc-size-tile-rail) * 1.1)), 1fr));
		gap: var(--enc-space-sm);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.error p {
		margin: 0 0 var(--enc-space-2xs);
	}
	/* ≤ 20em: one tile a row (G-09 §3, phone 320). */
	@media (width <= 20em) {
		.btiles {
			grid-template-columns: 1fr;
		}
	}
	/* A tablet centres the page two phones wide (app.css `.scr>.bd` over 37.5em). */
	@media (width > 37.5em) {
		.crates {
			padding-inline: max(var(--enc-space-xl), (100% - var(--enc-size-phone) * 2) / 2);
		}
	}
	/* Wide (R2-07, R2-08): the title a step up, the page in the content column from its left edge. */
	@media (width >= 64em) {
		.crates {
			--lead: max(var(--enc-space-xl), (100% - var(--enc-size-content)) / 2);
			padding-left: var(--lead);
			padding-right: max(var(--enc-space-xl), 100% - var(--lead) - var(--enc-size-content));
		}
		.big {
			font-size: var(--enc-font-size-phone-display);
		}
	}
</style>
