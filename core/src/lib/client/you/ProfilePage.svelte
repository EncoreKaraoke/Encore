<!-- ENC-NGSET-011 Profile (settings.md `profile`, AT-SET-26): pushed from the avatar. Your hero, which opens Name and
  colour, with "N sung · M nights" (AT-W-28); this phone's three switches, kept in the device store and never sent to the box (AR-43); Account and Help
  and about; Home shelves on the canvas (AT-W-30); and Leave, asked in its row (NG-069). No host tools (AT-SET-13). -->
<script module lang="ts">
	import type { MeStats } from '$lib/party/phone-view';
	// vite.config.ts `define`: package.json's version, and true in dev and fixture builds only.
	declare const __APP_VERSION__: string | undefined;
	declare const __ENCORE_FIXTURES__: boolean | undefined;

	/** The row link that last opened a sub-page, so Back lands on it (§6). The page mounts again on return. */
	let openedFrom: string | null = null;
	/** AT-W-28: the last stats answered, per singer, so a return or a failed read shows them, not "–". */
	let lastStats: { singer: string; stats: MeStats } | null = null;
</script>

<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { request } from '$lib/party/api';
	import { page } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { device } from '$lib/client/device.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { hereAll } from '$lib/client/wide/here';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import EncHero from '$lib/components/enc/hero/EncHero.svelte';
	import Avatar from '$lib/components/enc/avatar/Avatar.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SettingsConfirmRow from '$lib/components/enc/settings/SettingsConfirmRow.svelte';
	import LyricPreview from './LyricPreview.svelte';
	import { leaveRoom, refused } from './exits';

	// AT-W-29: the canvas says "this device".
	const p = $derived(hereAll(t.you.phone));
	const a = $derived(hereAll(t.you.account));
	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	const offline = $derived(party.connection !== 'online');
	const accountValue = $derived(party.me?.kept ? a.stateKept : t.room.sheet.tonight);
	// The release alone ("2026.12"); a dev build's `git describe` tail is Help and about's to show.
	const version = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__.split('-')[0] : '';
	const leave = $derived(
		party.room?.name
			? t.confirm.inRow.leave(party.room.name)
			: { ...t.confirm.inRow.leave(''), row: t.confirm.leave.yes, ask: t.confirm.leave.title }
	);

	// AT-W-28 (NEW-06): songs sung and nights from GET /api/me/stats, as the canvas's Yours row. The last answer for
	// this singer while a read is out or after one fails, else "–"; all 0 (a first-time guest, Keep off) shows no line.
	let stats = $state<MeStats | null>(null);
	$effect(() => {
		const singer = party.me?.singerId;
		if (!singer) return;
		untrack(() => {
			stats = lastStats?.singer === singer ? lastStats.stats : null;
			void request<MeStats>('/api/me/stats').then((r) => {
				if (!r.ok || party.me?.singerId !== singer) return;
				lastStats = { singer, stats: r.data };
				stats = r.data;
			});
		});
	});
	const statsLine = $derived(
		stats && !stats.songs && !stats.nights ? null : t.you.phone.stats(stats?.songs ?? null, stats?.nights ?? null)
	);

	// The server renders it buzzing; the phone says whether it can once it is up. A fixture build's `?state=no-buzz`
	// draws a phone that can't (§5).
	let canBuzz = $state(true);
	const noBuzz = () =>
		typeof __ENCORE_FIXTURES__ !== 'undefined' &&
		__ENCORE_FIXTURES__ &&
		page.url.searchParams.getAll('state').some((s) => s.split(',').includes('no-buzz'));
	onMount(() => {
		canBuzz = 'vibrate' in navigator && !noBuzz();
	});

	async function onleave(): Promise<void> {
		await leaveRoom().catch(refused);
	}

	// §6: arriving, focus is on the heading; Back from a sub-page puts it on the row that opened it (#4980).
	afterNavigate((nav) => {
		const href = nav.type === 'popstate' ? openedFrom : null;
		openedFrom = null;
		const row = href ? document.querySelector<HTMLElement>(`[data-screen="profile"] a[href="${href}"]`) : null;
		if (row) row.focus();
		else focusPageHeading();
	});
	function noteOpener(e: MouseEvent): void {
		openedFrom = (e.target as Element).closest('a[href]')?.getAttribute('href') ?? null;
	}
</script>

<EncPushPage title={t.nav.profile} parent={resolve('/')}>
	<div class="profile" data-screen="profile" onclickcapture={noteOpener}>
		<ScreenBanner />
		{#if me}
			<EncHero tint={me.slot}>
				<div class="ident">
					<a class="hero" href={resolve('/you/name')} aria-label={t.you.name.edit} data-region="profile-hero">
						<Avatar
							person={me}
							size="var(--enc-size-avatar-hero)"
							text="var(--enc-font-size-phone-display)"
							aria-hidden="true"
						/>
						<span class="name">{me.name}</span>
					</a>
					<!-- Outside the link, whose label (Edit your name) would hide it from a screen reader. -->
					{#if statsLine}<p class="stats" data-region="profile-stats">{statsLine}</p>{/if}
				</div>
			</EncHero>
		{/if}

		<SettingsGroup flat>
			<SettingsRow
				label={p.buzzLabel}
				disabledReason={canBuzz ? undefined : p.buzzCant}
				control={{ kind: 'toggle', checked: device.buzz && canBuzz, onchange: async (v) => device.setBuzz(v) }}
			/>
			<div data-row="lyrics">
				<SettingsRow
					label={p.bigLyrLabel}
					control={{ kind: 'toggle', checked: device.bigLyrics, onchange: async (v) => device.setBigLyrics(v) }}
				/>
				{#if device.bigLyrics}<LyricPreview />{/if}
			</div>
			<SettingsRow
				label={p.rmLabel}
				control={{ kind: 'toggle', checked: device.reduceMotion, onchange: async (v) => device.setReduceMotion(v) }}
			/>
		</SettingsGroup>

		<SettingsGroup flat>
			<SettingsRow
				label={t.you.account.title}
				control={{ kind: 'navigate', href: '/you/account', value: accountValue }}
			/>
			<SettingsRow label={t.you.help.title} control={{ kind: 'navigate', href: '/you/help', value: version }} />
			<!-- AT-W-30: on the canvas, the home's shelf options (its home has no cog). -->
			{#if layout.canvas}
				<SettingsRow label={t.wide.shelves.title} control={{ kind: 'navigate', href: '/profile/shelves' }} />
			{/if}
		</SettingsGroup>

		<fieldset class="contents" disabled={offline} data-region="profile-leave">
			<SettingsGroup flat>
				<SettingsConfirmRow
					label={leave.row}
					question={leave.ask}
					keep={leave.keep}
					act={leave.act}
					onconfirm={onleave}
				/>
			</SettingsGroup>
		</fieldset>
	</div>
</EncPushPage>

<style>
	.profile {
		display: grid;
		min-width: 0;
	}
	/* settings.md `profile`: the avatar and the name centred on your colour's glow; the whole hero is one link. */
	.ident {
		display: grid;
		justify-items: center;
		gap: var(--enc-space-2xs);
		padding-block: var(--enc-space-sm) var(--enc-space-base);
	}
	.hero {
		display: grid;
		justify-items: center;
		gap: var(--enc-space-sm);
		color: var(--enc-color-text-primary);
		text-decoration: none;
	}
	/* settings.md `.pfhero .av`: an outline ring in your colour on the raised surface, its glow behind it. */
	.hero :global(.avatar) {
		background: var(--enc-color-surface-raised);
		border: var(--enc-border-tube) solid var(--c);
		color: var(--enc-color-text-primary);
		--enc-glow-color: var(--c);
		box-shadow: var(--enc-glow-md);
	}
	/* settings.md `.rows`: a hairline over each row and none under the last. */
	.profile :global(.setgrp.flat .setcard) {
		border-bottom: none;
	}
	.name {
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-display);
		line-height: var(--enc-font-line-height-tight);
		overflow-wrap: anywhere;
	}
	.stats {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		font-variant-numeric: tabular-nums;
	}
	.contents {
		display: contents;
	}
	[data-row='lyrics'] {
		display: grid;
	}
	/* Tablet and up: the settings column, 1.8 phones of content, as You's. */
	@media (width >= 37.5em) {
		.profile {
			width: 100%;
			max-width: calc(var(--enc-size-phone) * 1.8);
		}
	}
</style>
