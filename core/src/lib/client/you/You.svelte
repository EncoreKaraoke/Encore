<!-- G-29 You (/you): your chip and party, then four groups of C13 rows: Tonight's room (Room settings, with the host's
  line and the setup checks to fix), About you (name, account, nights, playlists), This phone (Bigger text, phone
  settings, help) and Leave (G-37's three confirms). Renders from the party store; the one fetch is the nights count
  (D-35), "–" until it answers. Bigger text is the phone's own (01 §4.5); nothing else here writes.
  See docs/FRONTEND.md#g-29-you and #leave-log-out-delete-history-g-37. -->
<script module lang="ts">
	/** The row link that last opened a sub-page, so Back lands on it (§6). The page mounts again on return. */
	let openedFrom: string | null = null;
</script>

<script lang="ts">
	import { untrack, type Component } from 'svelte';
	import { page } from '$app/state';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { device } from '$lib/client/device.svelte';
	import { playlists } from '$lib/client/playlists/playlists.svelte';
	import { forgetThisPhone, ownerOf } from '$lib/client/playlists/cache';
	import { toFixOf } from '$lib/client/nowbar/from-party';
	import { finishMoment } from '$lib/client/shell/history.svelte';
	import { focusPageHeading } from '$lib/client/shell/focus';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import { loadNights, nightsCount, nightsDeleted } from './nights';
	import { leaveOutcome } from './leave';
	import { toast } from '$lib/components/enc/toast/toast';
	import { sheetsClosed } from '$lib/components/enc/sheet/back-hold';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Close from '$lib/components/enc/icons/Close.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Moon from '$lib/components/enc/icons/Moon.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import User from '$lib/components/enc/icons/User.svelte';
	import { announceSession } from '$lib/session-channel';

	const h = t.you.home;
	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	const online = $derived(party.connection === 'online');

	// §5: who holds the room, for the Room settings helper. " · n locked" only when something is; none with no host.
	const host = $derived(party.room?.host ?? null);
	const roomHint = $derived.by(() => {
		if (!host) return undefined;
		if (party.me?.isHost) return t.host.take.youTitle;
		const name = party.people.get(host.by.singerId)?.firstName ?? t.state.someone;
		return h.roomOtherHost(name, host.locks.length);
	});
	// #5195: the host's to fix; a guest isn't who sets the room up. Room settings itself still lists the checks.
	const toFix = $derived(
		party.me?.isHost || party.me?.isAdmin ? toFixOf(party.room, device.hiddenOn(party.room?.nightId)) : 0
	);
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
		title: c.title,
		body: c.body,
		confirmLabel: c.yes,
		// The prototype's icon on the danger button: `close`, or `user` for Log out (02 C9).
		icon,
		// §3: danger rows, a red icon and label and no chevron (C-SET-06).
		danger: true,
		offline: !online
	});

	/** Off the room: this phone forgets them and goes to /join (AR-30: Back never reaches /you with it again). */
	async function toJoin(code: string | undefined): Promise<void> {
		// Their playlist copies go with them, before the next guest on this phone can read them (#2645 review).
		forgetThisPhone();
		// G-02's Back goes to the room's G-01.
		await goto(resolve('/join'), { replaceState: true, ...(code ? { state: { left: code } } : {}) });
		// #996: this phone's other tabs hear it at once (`session.ts` asks the guard again). After the move, so this
		// tab's own ask can't race it.
		announceSession();
	}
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
	async function leave(): Promise<void> {
		// Read before the request: the leave can clear the room from `party` before it returns.
		const code = party.room?.code;
		if (leaveOutcome(await api.post('/api/room/leave')) === 'ended') {
			// The night ended while this phone slept: S-07, not a dead-end Couldn't save (#4976). The confirm closes as
			// the page goes.
			await finishMoment('/ended');
			announceSession();
			return;
		}
		await toJoin(code);
		// After the move, so /join's toaster shows it at the top (C-TST-01).
		toast.info(t.toast.you.left, { icon: Check });
	}
	async function logOut(): Promise<void> {
		if (!(await post(() => api.delete('/api/me/session', {})))) return;
		// This phone forgets you: your playlists' copies go, no Log out row, and Account reads Tonight (§5).
		forgetThisPhone();
		party.applyDelta({ type: 'me.patch', patch: { kept: false, hasLogin: false } });
		afterConfirm(() => toast.info(t.toast.you.loggedOut, { icon: Check }));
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
	<div class="top" data-region="page-header">
		<h1 tabindex="-1">{t.nav.you}</h1>
	</div>
	<ScreenBanner />

	{#if me}
		<div class="me" data-region="me">
			<span class="mechip"><SingerChip person={me} size="lg" showHost={!!party.me?.isHost} /></span>
			{#if party.room?.name}<p>{h.at(party.room.name)}</p>{/if}
		</div>
	{/if}

	<div data-region="group-room">
		<!-- R5-40: one row, no heading. -->
		<SettingsGroup>
			<SettingsRow
				label={t.room.hub.title}
				helper={roomHint}
				icon={Settings}
				control={{
					kind: 'navigate',
					href: '/room',
					...(toFix ? { tag: { variant: 'warn', label: h.toFix(toFix) } } : {})
				}}
			/>
		</SettingsGroup>
	</div>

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

	<div data-region="group-phone">
		<SettingsGroup title={h.groupPhone} level={2}>
			<SettingsRow
				label={h.bigText}
				icon={Info}
				control={{
					kind: 'toggle',
					checked: device.textSize === 130,
					onchange: async (v) => device.setTextSize(v ? 130 : 100)
				}}
			/>
			<SettingsRow label={t.you.phone.title} icon={Settings} control={{ kind: 'navigate', href: '/you/phone' }} />
			<SettingsRow label={t.you.help.title} icon={Info} control={{ kind: 'navigate', href: '/you/help' }} />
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
						confirm: { ...confirmOf(t.confirm.leave), onconfirm: leave }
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
	.top {
		display: flex;
		align-items: center;
		min-height: var(--enc-size-tap);
	}
	h1 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-page);
		line-height: var(--enc-font-line-height-tight);
		outline: none;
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
	/* 320 and 130 %: the title and the chip's name step down. */
	@media (width <= 22.5em) {
		h1 {
			font-size: var(--enc-font-size-phone-title);
		}
		.mechip :global(.chip.lg) {
			font-size: var(--enc-font-size-phone-label);
		}
	}
	@media (width < 64em) {
		:global(html[data-text='130']) h1 {
			font-size: var(--enc-font-size-phone-title);
		}
		:global(html[data-text='130']) .mechip :global(.chip.lg) {
			font-size: var(--enc-font-size-phone-label);
		}
	}
	/* Tablet: the settings column, 1.8 phones of content plus this page's own gutters, centred. Wide: the column at
	   the content column's left edge, and the chip unlit (Lit Means Live, R2-31). */
	@media (width > 37.5em) {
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
		/* The title at display size, at 130 % too, as the prototype's `.scr>.bd>.top>h2.big`. */
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
		.mechip :global(.chip.lg) {
			box-shadow: none;
		}
	}
</style>
