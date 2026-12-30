<!-- ENC-NGSET-011 Profile (settings.md `profile`, AT-SET-26): pushed from the avatar. Your hero, which opens Name and
  colour, with "N sung · M nights" (AT-W-28); this phone's three switches, kept in the device store and never sent to the box (AR-43); Account and Help
  and about; Home shelves on the canvas (AT-W-30); and Leave, asked in its row (NG-069). No host tools (AT-SET-13).
  ENC-NGSET-015 (AT-SET-34): on the canvas this is the list and the open page (Name and colour, Account, Help and
  about, Home shelves and a shelf's options) sits on its right (SettingsSplit; one pane at a time under 64em). -->

<script module lang="ts">
	import type { MeStats } from '$lib/party/phone-view';
	// vite.config.ts `define`: package.json's version, and true in dev and fixture builds only.
	declare const __APP_VERSION__: string | undefined;
	declare const __ENCORE_FIXTURES__: boolean | undefined;

	/** The row link that last opened a sub-page, so Back lands on it (§6). The page mounts again on return. */
	let openedFrom: string | null = null;
	/** AT-W-28: the last stats answered, per singer, so a return or a failed read shows them, not "–". */
	let lastStats: { singer: string; stats: MeStats } | null = null;

	/** The pages Profile's two panes hold on the canvas: its own, and the /you pages its rows open. */
	export const inProfile = (path: string): boolean =>
		/^\/profile(\/|$)/.test(path) || /^\/you\/(name|account|help)(\/|$)/.test(path);
</script>

<script lang="ts">
	import { onMount, untrack, type Snippet } from 'svelte';
	import { request } from '$lib/party/api';
	import { page } from '$app/state';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { device } from '$lib/client/device.svelte';
	import { layout } from '$lib/client/layout.svelte';
	import { hereAll } from '$lib/client/wide/here';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import PushSplitPage from '$lib/client/shell/push/PushSplitPage.svelte';
	import type { PushSplit } from '$lib/client/shell/push/push-split';
	import { rowOf } from '$lib/client/room/room-split';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import EncHero from '$lib/components/enc/hero/EncHero.svelte';
	import Avatar from '$lib/components/enc/avatar/Avatar.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SettingsConfirmRow from '$lib/components/enc/settings/SettingsConfirmRow.svelte';
	import SettingsSplit from '$lib/components/enc/settings/SettingsSplit.svelte';
	import LyricPreview from './LyricPreview.svelte';
	import { leaveRoom, refused } from './exits';

	/** ENC-NGSET-015: on the canvas this page is the list, and `opened` (the page under it) sits on its right; null is
	 *  nothing open, a quiet blank (NG-072). */
	let { split = false, opened = null }: { split?: boolean; opened?: Snippet | null } = $props();

	const PROFILE = '/profile';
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
	// The rows that open a page. On the canvas Home shelves comes first (AT-W-30; settings.md's wide `profile`).
	const rows: { id: string; label: string; href: string; value?: string }[] = $derived([
		...(layout.canvas ? [{ id: 'shelves', label: t.wide.shelves.title, href: '/profile/shelves' }] : []),
		{ id: 'account', label: a.title, href: '/you/account', value: accountValue },
		{ id: 'help', label: t.you.help.title, href: '/you/help', value: version }
	]);
	const NAME = { id: 'name', label: t.you.name.title, href: '/you/name' };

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

	// The open page names the right side: its row's label (lit in the list), else its own title. A page under a row's
	// page (a shelf's options) is deeper: one back row naming it, back to its row's page. Account's password sheet
	// keeps Account's URL family and its title, so it stays Account.
	const shown = $state<PushSplit>({ title: null });
	const openRow = $derived(split && opened ? rowOf([NAME, ...rows], page.url.pathname) : null);
	const openName = $derived(opened ? (openRow?.label ?? shown.title ?? '') : null);
	const deeper = $derived.by(() => {
		const row = openRow;
		const title = shown.title;
		if (!row || !title || page.url.pathname === row.href || title === row.label) return null;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `row.href` is one of the rows above.
		return { name: title, onback: () => void goto(row.href) };
	});
	// A page opened from a row low in the list starts at its top, not where the list was scrolled (as Room settings).
	$effect(() => {
		if (!openName) return;
		const id = requestAnimationFrame(() => {
			const det = document.querySelector('[data-region="settings-split"] .sdet');
			const column = det?.closest('.enc-shell-page');
			if (det && column && det.getBoundingClientRect().top < column.getBoundingClientRect().top)
				column.scrollTo({ top: 0 });
		});
		return () => cancelAnimationFrame(id);
	});

	/** The first control in the right side, past its back rows (SettingsSplit's rule). */
	function detailControl(): HTMLElement | null {
		const det = document.querySelector('[data-screen="profile"] [data-region="settings-split"] .sdet');
		const all = [
			...(det?.querySelectorAll<HTMLElement>(
				'a[href], button:not(:disabled), input:not(:disabled), [role="switch"], [tabindex="0"]'
			) ?? [])
		].filter((el) => el.offsetParent !== null);
		return all.find((el) => !el.matches('.back, .dhd')) ?? all[0] ?? null;
	}

	// §6: arriving, focus is on the heading; Back from a sub-page puts it on the row that opened it (#4980). Holding
	// the two panes, a move between Profile's own pages keeps focus with the panes: on the right side's first control
	// when a page opens, else on the row of the page it left. (Profile and its /you pages are two layouts, so the list
	// mounts again between them and SettingsSplit can't carry it.)
	afterNavigate((nav) => {
		const from = nav.from?.url.pathname ?? null;
		const href = nav.type === 'popstate' ? openedFrom : null;
		openedFrom = null;
		if (split && from && inProfile(from) && nav.type !== 'enter') {
			const target = opened
				? detailControl()
				: document.querySelector<HTMLElement>(`[data-screen="profile"] a[href="${from}"]`);
			if (target) return target.focus();
		}
		const row = href ? document.querySelector<HTMLElement>(`[data-screen="profile"] a[href="${href}"]`) : null;
		if (row) row.focus();
		else focusPageHeading();
	});
	function noteOpener(e: MouseEvent): void {
		openedFrom = (e.target as Element).closest('a[href]')?.getAttribute('href') ?? null;
	}
</script>

{#snippet profileRows()}
	{#if !split}<ScreenBanner />{/if}
	{#if me}
		{@const lit = openRow?.id === NAME.id}
		<EncHero tint={me.slot}>
			<div class="ident">
				<a
					class="hero"
					class:lit={lit}
					href={resolve('/you/name')}
					aria-label={split ? undefined : t.you.name.edit}
					aria-current={lit ? 'page' : undefined}
					data-region="profile-hero"
				>
					<Avatar
						person={me}
						size={split ? 'var(--enc-size-avatar-lg)' : 'var(--enc-size-avatar-hero)'}
						text={split ? 'var(--enc-font-size-phone-title)' : 'var(--enc-font-size-phone-display)'}
						aria-hidden="true"
					/>
					<!-- Beside the list's other rows the hero is a row too, named by what it shows (WCAG 2.5.3). -->
					<span class="name"
						>{me.name}{#if split}<span class="vh"> {t.you.name.edit}</span>{/if}</span
					>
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
		{#each rows as r (r.id)}
			<SettingsRow
				label={r.label}
				control={{ kind: 'navigate', href: r.href, value: r.value, current: openRow?.id === r.id }}
			/>
		{/each}
	</SettingsGroup>

	<div class="contents" data-region="profile-leave">
		<SettingsGroup flat>
			<SettingsConfirmRow
				label={leave.row}
				question={leave.ask}
				keep={leave.keep}
				act={leave.act}
				offline={offline}
				onconfirm={onleave}
			/>
		</SettingsGroup>
	</div>
{/snippet}

<EncPushPage title={t.nav.profile} parent={resolve('/')}>
	<div class="profile" class:split={split} data-screen="profile" onclickcapture={noteOpener}>
		{#if split}
			<ScreenBanner />
			<SettingsSplit label={t.nav.profile} open={openName} deeper={deeper} onback={() => void goto(resolve(PROFILE))}>
				{#snippet list()}<div class="list">{@render profileRows()}</div>{/snippet}
				{#snippet detail()}
					<PushSplitPage split={shown}>{@render opened?.()}</PushSplitPage>
				{/snippet}
			</SettingsSplit>
		{:else}
			{@render profileRows()}
		{/if}
	</div>
</EncPushPage>

<style>
	.profile {
		display: grid;
		min-width: 0;
	}
	.list {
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
	/* ENC-NGSET-015: holding the two panes, the page takes the column. The hero is the list's first row, the avatar at
	   its start and the name beside it (settings.md's wide `profile`), lit as a row is while Name and colour is open. */
	.profile.split {
		max-width: none;
	}
	.split .hero {
		grid-template-columns: auto minmax(0, 1fr);
		justify-items: start;
		align-items: center;
		gap: var(--enc-space-md);
		padding: var(--enc-space-sm);
		border-radius: var(--enc-radius-md);
	}
	.split .hero .name {
		font-size: var(--enc-font-size-phone-title);
	}
	/* AT-W-28's line sits under the hero row, at the name's start. */
	.split .ident {
		justify-items: stretch;
		padding-block: 0;
	}
	.split .stats {
		padding-inline: var(--enc-space-sm);
	}
	/* SettingsRow's `a.setr.lit` (style guide §15). */
	.hero.lit {
		background: var(--enc-color-surface-raised);
		border-radius: var(--enc-radius-row);
		box-shadow: inset var(--enc-border-tube-lit) 0 0 var(--enc-color-accent-primary);
	}
</style>
