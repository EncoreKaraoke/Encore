<!-- G-33 Your nights (/you/nights): Keep my nights, then the nights this person kept, newest first, each opening its
  recap (G-34). One fetch (D-35 `GET /api/me/nights`, which also refreshes You's count); the switch saves through C13 with
  `PUT /api/me/nights/keep`, optimistic and never queued offline. Switched off, the list hides behind the empty block. -->
<script lang="ts" module>
	// Back (AR-42): the entry before when it is /you, else /you in this one's place. Kept here, not on the page, so a
	// round trip to a night (which mounts this page again) keeps it (#4974).
	let fromYou = false;
</script>

<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import type { MeNights } from '$lib/party/phone-view';
	import { party } from '$lib/party/store.svelte';
	import { Button } from '$lib/components/ui/button';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import { NIGHT_ROUTE, cameFromYou, keepIntent, lastNights, loadNights, saveKeep } from './nights';
	import NightRow from './NightRow.svelte';

	const n = t.you.nights;
	const YOU = '/you';

	/** `undefined` while on the way, `null` when it failed. */
	let data = $state<MeNights | null | undefined>(undefined);
	// Each failure draws the alert anew, so a screen reader announces a repeat one too.
	let failures = $state(0);
	async function load(): Promise<void> {
		data = undefined;
		const singer = party.me?.singerId;
		// Offline (or any failure) the last list answered still shows, its rows still opening (§5, #4975).
		data = (await loadNights(singer)) ?? lastNights(singer);
		if (data === null) failures++;
	}
	// Try again goes with the alert it sits in, so focus goes to the heading once the list is in, not to the body (#5367).
	const retry = () => void load().then(() => tick().then(focusPageHeading));
	// Once the phone knows who it is (a cold load waits for the snapshot); refetched on each arrival (§7).
	$effect(() => {
		if (party.me?.singerId) untrack(() => void load());
	});

	const online = $derived(party.connection === 'online');

	// The list follows the switch while a save is on the way (#4399); `intentRev` makes the plain helper reactive.
	const intent = keepIntent();
	let intentRev = $state(0);
	const shownKeep = (answered: boolean) => (void intentRev, intent.shown(answered));
	async function setKeep(keep: boolean): Promise<void> {
		if (!data) return;
		const mine = intent.start(keep);
		intentRev++;
		try {
			const now = await saveKeep(party.me?.singerId, keep, data);
			if (now) data = now;
		} catch (refused) {
			// The row rolls back to `data.keep`: the server's, when the refusal could read it.
			const truth = (refused as { truth?: MeNights | null }).truth;
			if (truth) data = truth;
			throw refused;
		} finally {
			intent.end(mine);
			intentRev++;
		}
	}

	/** §6: back from a night (G-34), focus goes to the row that opened it, once the rows are in. */
	let returnTo = $state<string | null>(null);
	afterNavigate((nav) => {
		fromYou = cameFromYou(fromYou, nav);
		returnTo = nav.from?.route.id === NIGHT_ROUTE ? (nav.from.params?.id ?? null) : null;
	});
	$effect(() => {
		if (!returnTo || !data) return;
		const id = returnTo;
		returnTo = null;
		void tick().then(() => document.querySelector<HTMLElement>(`[data-night="${CSS.escape(id)}"]`)?.focus());
	});
	function back(): void {
		if (fromYou && hasAppEntryBefore()) history.back();
		else void goto(resolve(YOU), { replaceState: true });
	}
	onMount(() => focusPageHeading());
</script>

<main data-screen="G-33" class="g33">
	<div class="top" data-region="page-head">
		<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></Button>
		<h1 tabindex="-1">{n.title}</h1>
	</div>
	<ScreenBanner />

	<div class="body" data-region="page-body">
		<Loading pending={data === undefined} label={t.state.loading.nights} shape="rows" count={3} sub={false}>
			{#if data === null}
				{#key failures}
					<div class="error" role="alert">
						<p>{t.state.someDidntLoad}</p>
						<span><Button variant="secondary" size="tap" onclick={retry}>{t.state.tryAgain}</Button></span>
					</div>
				{/key}
			{:else if data}
				<SettingsGroup title={n.groupHistory} level={2}>
					<SettingsRow
						label={n.keepLabel}
						disabledReason={online ? undefined : t.state.conn.wait}
						control={{ kind: 'toggle', checked: data.keep, onchange: setKeep }}
					/>
				</SettingsGroup>
				{@const keep = shownKeep(data.keep)}
				{#if keep && data.nights.length}
					<ul class="rows" data-region="nights-list">
						{#each data.nights as night (night.id)}
							<li><NightRow night={night} /></li>
						{/each}
					</ul>
				{:else}
					<div class="empty" data-region="nights-empty">
						<Moon aria-hidden="true" />
						<h2>{n.emptyTitle}</h2>
						{#if !keep}<p>{n.emptyOff}</p>{/if}
					</div>
				{/if}
			{/if}
		</Loading>
	</div>
</main>

<style>
	.g33,
	.body {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		min-width: 0;
	}
	.g33 {
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	h1 {
		margin: 0;
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-page-title);
		line-height: var(--enc-font-line-height-tight);
		outline: none;
	}
	/* ENC-NGYOU-003: flat rows edge to edge with hairlines between, as Sung before's (`.rows.flat`). */
	.rows {
		display: grid;
		margin: 0 calc(var(--enc-space-base) * -1);
		padding: 0;
		list-style: none;
	}
	.rows li + li {
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	/* §3 row 5: the empty block, the moon in the add colour. */
	.empty {
		display: grid;
		gap: var(--enc-space-md);
		justify-items: start;
		padding: var(--enc-space-xl);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
	}
	.empty :global(svg) {
		width: var(--enc-size-avatar-lg);
		height: var(--enc-size-avatar-lg);
		color: var(--enc-color-accent-add);
	}
	/* The prototype's `.empty h3`: untracked, unlike a page's h2 (phone.css), so it wraps where the prototype's does. */
	.empty h2 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		letter-spacing: normal;
	}
	.empty p,
	.error p {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.error {
		display: grid;
		gap: var(--enc-space-sm);
		justify-items: start;
	}
	/* Tablet: one centred column of 1.8 phones of content plus its gutters, the rows inside it. Wide: at the content
	   column's left edge, the title one step up. */
	@media (width >= 37.5em) {
		.g33 {
			width: 100%;
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-xl) * 2);
			margin-inline: auto;
			padding-inline: var(--enc-space-xl);
		}
		.rows {
			margin-inline: 0;
		}
		.rows :global(.night) {
			padding-inline: 0;
		}
	}
	@media (width >= 64em) {
		.g33 {
			margin-inline: 0;
		}
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
	}
</style>
