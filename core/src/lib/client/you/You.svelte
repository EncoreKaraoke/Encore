<!-- G-29 You (/you, ENC-NGYOU-001, you.md): the hero (your name and colour dot over your stats line, NEW-06), then
  Tonight (the invite waiting on you, answered in place, and the slice of the line from Now to your last song), then
  the doors to Sung before, Your nights and Your playlists. No settings: Name and colour and Account are Profile's,
  this phone's switches, Help and Leave too; Log out and Delete your history are Account's (ENC-NGSET-011). From
  64em today's page stays: your chip and party, then About you's C13 rows. Renders from the party store; the fetches
  are the nights count (D-35), "–" until it answers, and the stats line; the writes are the invite's answers and Get
  back in. See docs/FRONTEND.md#g-29-you and #leave-log-out-delete-history-g-37. -->
<script module lang="ts">
	/** The row link that last opened a sub-page, so Back lands on it (§6). The page mounts again on return. */
	let openedFrom: string | null = null;
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { request } from '$lib/party/api';
	import { heldEntryId, roundMarkersOf, type MeStats } from '$lib/party/phone-view';
	import { layout } from '$lib/client/layout.svelte';
	import { ops } from '$lib/client/shell/session';
	import { fullLineOf, mineIdsOf } from '$lib/client/drawer/line';
	import { Button } from '$lib/components/ui/button';
	import EncHero from '$lib/components/enc/hero/EncHero.svelte';
	import LineSlice from './LineSlice.svelte';
	import InviteRow from './InviteRow.svelte';
	import { BLOCK_PX, sliceOf } from './slice';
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
	const tn = t.you.tonight;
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

	// ENC-NGYOU-001: from 64em the page is today's (the issue's DoD); under it, the hero and Tonight.
	const wide = $derived(layout.size === 'wide');
	const mineIds = $derived(mineIdsOf(party.lineOrder, party.turns));
	// With no history to count: your songs tonight (sung and to come), guest or kept (#6304), else New here.
	const heroLine = $derived.by(() => {
		if (statsLine) return statsLine;
		const n = (me?.sungTonight ?? 0) + mineIds.length;
		return n ? h.tonightCount(n) : h.newHere;
	});

	// Tonight (AT-YOU-01): every waiting song up to your last, split at the line's round markers as G-20 counts them
	// (PartyLine's rule: the On deck row held by its singer).
	const everyoneIds = $derived(fullLineOf(party.lineOrder, party.turns));
	// The slice's measured block pitch, so the labels lay out at this column's width (#6304).
	let blockPx = $state(BLOCK_PX);
	const groups = $derived.by(() => {
		const next = party.nextUp;
		const nextTurn = next && !next.again ? party.turns.get(next.turnId) : undefined;
		const held = heldEntryId(
			nextTurn ? { id: nextTurn.id, singerId: nextTurn.singer.singerId } : null,
			party.now?.singer.singerId,
			() => false
		);
		const entries = everyoneIds.map((id) => {
			const turn = party.turns.get(id);
			return { id, singerId: turn?.singer.singerId ?? '', partnerId: turn?.partner?.singerId ?? null };
		});
		const markers = roundMarkersOf(entries, {
			order: party.room?.settings?.queueOrder,
			stageSingerIds: [party.now?.singer.singerId, party.now?.partner?.singerId].filter((x): x is string => !!x),
			heldId: held
		});
		const titleOf = (id: string) => party.turnView(id)?.song.title ?? '';
		const line = everyoneIds.map((id) => ({ id, mine: !!party.turns.get(id)?.mine, title: titleOf(id) }));
		const out = mineIds.filter((id) => party.turns.get(id)?.out).map((id) => ({ id, title: titleOf(id) }));
		return sliceOf(line, markers, out, blockPx);
	});
	const outN = $derived(groups.at(-1)?.[0]?.held ? groups.at(-1)!.length : 0);
	const online = $derived(party.connection === 'online');
	function stepIn(): void {
		ops()?.run(
			{ op: 'line.step-in' },
			{ message: () => t.toast.mineBack(party.turns.get(party.myTurns[0] ?? '')?.place ?? 1) }
		);
	}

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
	{#if wide}
		{@render head()}
		{#if me}
			<div class="me" data-region="me">
				<span class="mechip"><SingerChip person={me} size="lg" showHost={!!party.me?.isHost} /></span>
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
				{@render doors()}
			</SettingsGroup>
		</div>
	{:else}
		<EncHero tint={me?.slot}>
			{@render head()}
			{#if me}
				<div class="hero" data-region="me">
					<p class="youid"><span class="dot" aria-hidden="true"></span><b>{me.name}</b></p>
					<p class="mut" data-region={statsLine ? 'stats' : undefined}>{heroLine}</p>
				</div>
			{/if}
		</EncHero>

		<section class="tonight" aria-labelledby="you-tonight" data-region="tonight">
			<h2 id="you-tonight">{t.room.sheet.tonight}<a href={resolve('/(client)/now')}>{tn.seeLine}</a></h2>
			<InviteRow />
			{#if outN}
				<p class="strip" data-region="you-out">
					<span>{t.nowbar.outKept}</span><Button variant="quiet" size="mini" offline={!online} onclick={stepIn}
						>{t.line.getBackIn}</Button
					>
				</p>
			{/if}
			{#if groups.length}
				<LineSlice groups={groups} bind:blockPx={blockPx} />
			{:else if party.room}
				<Button href={resolve('/(client)/search')} block>{t.line.findSong}</Button>
			{/if}
		</section>

		<div data-region="group-doors">
			<SettingsGroup flat>{@render doors()}</SettingsGroup>
		</div>
	{/if}
</main>

{#snippet head()}
	<TabHeader title={t.nav.you}>
		{#snippet lead()}<DiscoverBack />{/snippet}
	</TabHeader>
{/snippet}

{#snippet doors()}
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
{/snippet}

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
	.me p,
	.mut {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* The hero from the page's top (wf.css `.bhero.fade`), the head in it, then your dot and name over your line. */
	.g29 > :global(.enc-hero) {
		margin-top: calc(var(--enc-space-xs) * -1);
		padding-top: var(--enc-space-xs);
	}
	.hero {
		display: grid;
		gap: var(--enc-space-3xs);
		margin-top: var(--enc-space-2xs);
	}
	.youid {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		min-width: 0;
	}
	.youid b {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-heading);
	}
	.dot {
		--enc-glow-color: var(--tint);
		flex: none;
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
		border-radius: var(--enc-radius-pill);
		background: var(--tint, var(--enc-color-accent-primary));
		box-shadow: var(--enc-glow-sm);
	}
	/* Tonight's head (proto.css `h2`): small caps, its link in body type at the right, a tap high. */
	.tonight {
		display: grid;
		gap: var(--enc-space-xs);
		min-width: 0;
	}
	.tonight h2 {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		align-items: center;
		gap: 0 var(--enc-space-sm);
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-min);
		font-weight: var(--enc-font-weight-regular);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-secondary);
	}
	.tonight h2 a {
		display: inline-flex;
		align-items: center;
		min-height: var(--enc-size-tap-min);
		font-family: var(--enc-font-family-body);
		font-size: var(--enc-font-size-phone-small);
		letter-spacing: 0;
		text-transform: none;
		text-decoration: none;
		color: var(--enc-color-accent-add);
	}
	.strip {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		margin: 0;
		padding-block: var(--enc-space-3xs);
		border-bottom: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		font-size: var(--enc-font-size-phone-small);
	}
	.strip span {
		flex: 1;
		min-width: 0;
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
	}
</style>
