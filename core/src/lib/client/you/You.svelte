<!-- G-29 You (/you): your chip and party, then two groups of C13 rows (Room settings' door is the Room tab's ⚙ alone,
  AT-SET-13): About you (name, account, nights, playlists) and Leave (G-37's three confirms). This phone's switches and
  Help are Profile's (ENC-NGSET-011). Renders from the party store; the one fetch is the nights count (D-35), "–"
  until it answers; nothing else here writes.
  See docs/FRONTEND.md#g-29-you and #leave-log-out-delete-history-g-37. -->
<script module lang="ts">
	/** The row link that last opened a sub-page, so Back lands on it (§6). The page mounts again on return. */
	let openedFrom: string | null = null;
</script>

<script lang="ts">
	import { untrack, type Component } from 'svelte';
	import { page } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { playlists } from '$lib/client/playlists/playlists.svelte';
	import { forgetThisPhone, ownerOf } from '$lib/client/playlists/cache';
	import { focusPageHeading } from '$lib/components/enc/page-heading';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import TabHeader from '$lib/client/nav/TabHeader.svelte';
	import DiscoverBack from '$lib/client/wide/DiscoverBack.svelte';
	import { here, hereAll } from '$lib/client/wide/here';
	import { loadNights, nightsCount, nightsDeleted } from './nights';
	import { leaveRoom, toJoin } from './exits';
	import { toast } from '$lib/components/enc/toast/toast';
	import { sheetsClosed } from '$lib/components/enc/sheet/back-hold';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import User from '$lib/components/enc/icons/User.svelte';

	const h = $derived(hereAll(t.you.home));
	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	const online = $derived(party.connection === 'online');

	const accountValue = $derived(
		party.me?.hasLogin ? h.accountLogin : party.me?.kept ? h.accountKept : t.room.sheet.tonight
	);
	// D-35's session and history routes are a kept phone's (403 otherwise), so both rows need it.
	const kept = $derived(!!party.me?.kept);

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

	/** A G-37 confirm's copy as Confirm's props; one open when the phone goes offline waits, saying why (S-06). */
	const confirmOf = (c: { title: string; body: string; yes: string }, icon: Component = Close) => ({
		title: here(c.title),
		body: here(c.body),
		confirmLabel: here(c.yes),
		// The prototype's icon on the danger button: `close`, or `user` for Log out (02 C9).
		icon,
		// §3: danger rows, a red icon and label and no chevron (C-SET-06).
		danger: true,
		offline: !online
	});

	// G-37's three, through the server, never queued offline (AR-23). False when the phone was no longer in the room:
	// it goes to /join as Leave does, not to a Couldn't save that can never succeed (#5369).
	async function post(run: () => ReturnType<typeof api.post>): Promise<boolean> {
		const code = party.room?.code;
		const res = await run();
		if (res.ok) return true;
		if (res.code !== 'not_joined') throw res;
		await toJoin(code);
		return false;
	}
	// The confirm closes once its action returns: a toast shown after that is placed at the dock, not where a sheet
	// still showing would put it, at the top over the page (#5364).
	// §6: focus goes back to the row that opened the confirm; after Log out or Delete history that row is gone or off,
	// so the page's heading takes it rather than the body (#4980).
	const afterConfirm = (fn: () => void) =>
		void sheetsClosed().then(() => {
			fn();
			if (document.activeElement === document.body) focusPageHeading();
		});
	async function logOut(): Promise<void> {
		if (!(await post(() => api.delete('/api/me/session', {})))) return;
		// This phone forgets you: your playlists' copies go, no Log out row, and Account reads Tonight (§5).
		forgetThisPhone();
		party.applyDelta({ type: 'me.patch', patch: { kept: false, hasLogin: false } });
		afterConfirm(() => toast.info(here(t.toast.you.loggedOut), { icon: Check }));
	}
	async function deleteHistory(): Promise<void> {
		if (!(await post(() => api.delete('/api/me/history', {})))) return;
		if (party.me) nightsDeleted(party.me.singerId);
		afterConfirm(() => toast.info(t.toast.you.historyDeleted, { icon: Check }));
	}

	// D-32 `?state=confirm-leave|confirm-logout|confirm-delhist` (01 §7.1): the parity pairs open that confirm on load,
	// once its row can be pressed (the socket is up, and Delete history has its count).
	const states = page.url.searchParams.get('state')?.split(',') ?? [];
	let opening = $state(['leave', 'logout', 'delhist'].find((r) => states.includes(`confirm-${r}`)) ?? null);
	$effect(() => {
		if (!opening || !online || (opening !== 'leave' && !kept) || (opening === 'delhist' && !nights)) return;
		const button = document.querySelector<HTMLButtonElement>(
			`[data-region="group-leave"] [data-row="${opening}"] button:not(:disabled)`
		);
		if (!button) return;
		opening = null;
		button.click();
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

	<div data-region="group-leave">
		<SettingsGroup title={h.groupLeave} level={2}>
			<div data-row="leave">
				<SettingsRow
					label={t.confirm.leave.yes}
					icon={Close}
					offline={!online}
					control={{
						kind: 'destructive',
						confirm: { ...confirmOf(t.confirm.leave), onconfirm: leaveRoom }
					}}
				/>
			</div>
			{#if kept}
				<div data-row="logout">
					<SettingsRow
						label={h.logout}
						icon={Close}
						offline={!online}
						control={{ kind: 'destructive', confirm: { ...confirmOf(t.confirm.logout, User), onconfirm: logOut } }}
					/>
				</div>
				<div data-row="delhist">
					<SettingsRow
						label={h.delhist}
						icon={Close}
						disabledReason={nights === 0 ? h.noHistory : undefined}
						offline={!online}
						control={{
							kind: 'destructive',
							confirm: { ...confirmOf(t.confirm.delhist), onconfirm: deleteHistory }
						}}
					/>
				</div>
			{/if}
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
	/* The Leave rows' hooks take no box, so each row is the card's own child, with no divider between (C13, as G-36). */
	[data-row] {
		display: contents;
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
	}
</style>
