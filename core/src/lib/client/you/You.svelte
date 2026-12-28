<!-- G-29 You (/you): your chip and party, then About you's C13 rows (name, account, nights, playlists; Room settings'
  door is the Room tab's ⚙ alone, AT-SET-13). This phone's switches, Help and Leave are Profile's, and Log out and
  Delete your history are Account's, each asked in its row (ENC-NGSET-011). Renders from the party store; the fetches are the nights count (D-35), "–"
  until it answers, and the hero's stats line (NEW-06); nothing here writes.
  See docs/FRONTEND.md#g-29-you and #leave-log-out-delete-history-g-37. -->
<script module lang="ts">
	/** The row link that last opened a sub-page, so Back lands on it (§6). The page mounts again on return. */
	let openedFrom: string | null = null;
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { request } from '$lib/party/api';
	import type { MeStats } from '$lib/party/phone-view';
	import { playlists } from '$lib/client/playlists/playlists.svelte';
	import { ownerOf } from '$lib/client/playlists/cache';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import TabHeader from '$lib/client/nav/TabHeader.svelte';
	import DiscoverBack from '$lib/client/wide/DiscoverBack.svelte';
	import { hereAll } from '$lib/client/wide/here';
	import { loadNights, nightsCount } from './nights';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import User from '$lib/components/enc/icons/User.svelte';

	const h = $derived(hereAll(t.you.home));
	const me = $derived(party.me ? party.personView(party.me.singerId) : null);

	const accountValue = $derived(
		party.me?.hasLogin ? h.accountLogin : party.me?.kept ? h.accountKept : t.room.sheet.tonight
	);

	// D-35: the nights count, the page's one fetch, shared with G-33 (#4017): the phone's cached count at once, else "–"
	// until it answers; a failed read keeps what was cached (no error for a count).
	const nights = $derived(party.me && $nightsCount?.singer === party.me.singerId ? $nightsCount.count : null);
	$effect(() => {
		ownerOf(party.me);
		untrack(() => {
			void loadNights(party.me?.singerId);
			void playlists.load();
		});
	});
	const playlistCount = $derived(playlists.list ? String(playlists.list.length) : '–');

	// NEW-06 (AT-BE-07): the hero's stats line, absent until it answers, on a failure, and with no history (all 0).
	let stats = $state<MeStats | null>(null);
	const statsLine = $derived(
		stats && (stats.songs || stats.nights || stats.cheers) ? h.stats(stats.songs, stats.nights, stats.cheers) : null
	);
	$effect(() => {
		if (party.me?.singerId)
			untrack(() => void request<MeStats>('/api/me/stats').then((r) => (stats = r.ok ? r.data : null)));
	});

	// §6: arriving, focus is on the heading; Back from a sub-page puts it on the row that opened it (#4980).
	afterNavigate((nav) => {
		const href = nav.type === 'popstate' ? openedFrom : null;
		openedFrom = null;
		const row = href ? document.querySelector<HTMLElement>(`[data-screen="G-29"] a[href="${href}"]`) : null;
		if (row) row.focus();
		else focusPageHeading();
	});
	function noteOpener(e: MouseEvent): void {
		openedFrom = (e.target as Element).closest('a[href]')?.getAttribute('href') ?? null;
	}
</script>

<main data-screen="G-29" class="g29" onclickcapture={noteOpener}>
	<!-- S-01-AT-06: the banner above the head, so Try again comes before the avatar in focus order (as on Singing). -->
	<ScreenBanner />
	<TabHeader title={t.nav.you}>
		{#snippet lead()}<DiscoverBack />{/snippet}
	</TabHeader>

	{#if me}
		<div class="me" data-region="me">
			<span class="mechip"><SingerChip person={me} size="lg" showHost={!!party.me?.isHost} /></span>
			{#if statsLine}<p class="stats" data-region="stats">{statsLine}</p>{/if}
			{#if party.room?.name}<p>{h.at(party.room.name)}</p>{/if}
		</div>
	{/if}

	<div data-region="group-about">
		<SettingsGroup title={h.groupAbout} level={2}>
			<SettingsRow
				label={t.you.name.title}
				icon={User}
				control={{ kind: 'navigate', href: '/you/name', value: party.me?.name ?? '' }}
			/>
			<SettingsRow
				label={t.you.account.title}
				icon={Star}
				control={{ kind: 'navigate', href: '/you/account', value: accountValue }}
			/>
			<SettingsRow label={t.search.sungBefore} icon={Mic} control={{ kind: 'navigate', href: '/you/sung' }} />
			<SettingsRow
				label={t.you.nights.title}
				icon={Moon}
				control={{ kind: 'navigate', href: '/you/nights', value: nights === null ? '–' : String(nights) }}
			/>
			<SettingsRow
				label={t.playlist.list.title}
				icon={Heart}
				control={{ kind: 'navigate', href: '/playlists', value: playlistCount }}
			/>
		</SettingsGroup>
	</div>
</main>

<style>
	.g29 {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	/* §3: the chip pulled up under the title, the party's line under it. */
	.me {
		display: grid;
		gap: var(--enc-space-xs);
		justify-items: start;
		margin-top: calc(var(--enc-space-md) * -1);
	}
	.me p {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* 320: the chip's name steps down. */
	@media (width <= 22.5em) {
		.mechip :global(.chip.lg) {
			font-size: var(--enc-font-size-phone-label);
		}
	}
	/* Tablet: the settings column, 1.8 phones of content plus this page's own gutters, centred. Wide: the column at
	   the content column's left edge, and the chip unlit (Lit Means Live, R2-31). */
	@media (width >= 37.5em) {
		.g29 {
			width: 100%;
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	@media (width >= 64em) {
		/* The same 1.8 phones of column from the content column's left edge, as the prototype's wide `.bd` (MyPlaylists'
		   gutters, 1.8 phones wide), so it lands on the prototype's pixel. */
		.g29 {
			--lead: max(var(--enc-space-xl), (100% - var(--enc-size-content)) / 2);
			max-width: none;
			margin-inline: 0;
			padding-left: var(--lead);
			padding-right: max(var(--enc-space-xl), 100% - var(--lead) - var(--enc-size-phone) * 1.8);
		}
		.mechip :global(.chip.lg) {
			box-shadow: none;
		}
		/* The canvas's Yours row already carries the counts. */
		.stats {
			display: none;
		}
	}
</style>
