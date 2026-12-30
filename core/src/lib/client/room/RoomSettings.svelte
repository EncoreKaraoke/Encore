<!-- ENC-NGSET-003 Room settings (settings.md §1 room-settings, -first, -end, -guest, -asked; NG-069, NG-073), pushed
  from the Room tab's ⚙ (its only door). Two flat groups and no group labels: the host row (someone else hosts, or
  no one does), the code row with Share and Tonight (Start the party until it starts, Last call, Lock everything,
  Songs in queue, End the night asked in its row), then the room group, whose rows push their pages. A guest under a
  host sees no Tonight and no Who can do what (AT-SET-11). No sheet or alert opens here, but C-22's Take host with
  nobody hosting. See docs/FRONTEND.md#c-01-room-settings. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { SEP } from '$lib/copy/sep';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { RoomControl, RoomSettingsPatch } from '$lib/party/phone-view';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { showCode } from '$lib/components/enc/qr/qr';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SettingsConfirmRow from '$lib/components/enc/settings/SettingsConfirmRow.svelte';
	import SettingsPendingRow from '$lib/components/enc/settings/SettingsPendingRow.svelte';
	import { putLocks } from '$lib/client/host/host-controls';
	import { NO_LIMIT_STEP, queueFromStep, queueSteps } from '$lib/settings-limits';
	import RoomShell from './RoomShell.svelte';
	import { hostCardOf, hostNow, locksOf } from './hub';
	import { askToTake, cancelAsk, takeOver, type Asked } from './take-over';
	import { takeHostHere } from './take-alone';
	import { startParty } from './check-actions';
	import { endNight, showNight } from './end-night';
	import { crateCount, loadCrateCount, revOf } from './crate-count';
	import { boxRowsOf, joinLinkOf, roomRowsOf } from './room-settings';
	import type { Snippet } from 'svelte';
	import { page } from '$app/state';
	import SettingsSplit from '$lib/components/enc/settings/SettingsSplit.svelte';
	import RoomSplitPage from './RoomSplitPage.svelte';
	import { rowOf, type RoomSplit } from './room-split';

	/** ENC-NGSET-014: on the canvas this page is the list, and `opened` (the /room/* page under it) sits on its right;
	 *  null is nothing open, a quiet blank (NG-072). */
	let { split = false, opened = null }: { split?: boolean; opened?: Snippet | null } = $props();

	const h = t.room.hub;
	const limit = t.room.turns.limit;
	const a = t.room.areas;

	// The quiet host's locks lift at `opensAt` (D-02), on core's clock (#3903): read again each minute and at that time.
	let nowMs = $state(party.serverNow());
	$effect(() => {
		nowMs = party.serverNow();
		const id = setInterval(() => (nowMs = party.serverNow()), 60_000);
		return () => clearInterval(id);
	});
	$effect(() => {
		const at = party.room?.host?.away?.opensAt;
		const ms = at ? Date.parse(at) - party.serverNow() : 0;
		if (!(ms > 0)) return;
		const id = setTimeout(() => (nowMs = party.serverNow()), ms + 1);
		return () => clearTimeout(id);
	});

	const room = $derived(party.room);
	const meId = $derived(party.me?.singerId);
	const nameOf = (id: string) => party.people.get(id)?.firstName ?? t.singer.host;
	const card = $derived(hostCardOf(room?.host ?? null, meId, nameOf, nowMs));
	const isHost = $derived(card.kind === 'me');
	// Nobody hosting leaves every control open (D-02), so that phone has Tonight too, all but Lock everything (host only).
	const tonight = $derived(card.kind !== 'other');
	const offline = $derived(party.connection !== 'online');
	const hostAt = $derived(hostNow(room?.host ?? null, nowMs));
	const locks = $derived(locksOf(hostAt));
	// AT-SET-11's "2 locked" under "Maya is the host", and the quiet host's countdown after it.
	const hostLine = $derived.by(() => {
		const what = hostAt?.all
			? t.host.locked.allPlate
			: locks.length
				? t.room.sheet.nLocked(locks.length)
				: t.host.ctl.nothingLocked;
		return card.kind === 'other' && card.quiet ? `${what}${SEP}${card.quiet}` : what;
	});

	const people = $derived([...party.people.values()]);
	const rows = $derived(
		room
			? roomRowsOf(room, {
					host: isHost,
					here: people.filter((p) => p.here && !p.away).length,
					away: people.filter((p) => p.away).length,
					crates: $crateCount,
					locks: isHost ? locks.length : 0
				})
			: []
	);
	const boxRows = $derived(boxRowsOf(!!party.me?.isAdmin));
	// A locked area reads Locked and still opens; its page shows the C-24 plate (kept from C-01, RoT §3.1.6).
	const locked = (c: RoomControl | null) => c !== null && party.me?.capabilities[c] === 'locked';
	// Crates' count is the one value the room doesn't carry: read once per crate revision (#3528).
	$effect(() => {
		if (party.room) void loadCrateCount(revOf(party.room));
	});

	// AT-SET-12 (#6162): the ask waits in the host row with Cancel. A kept person's own phone counts 2:00 down from the
	// server's `takeAt`, then offers Take host now; anyone else's ask has no count (the server takes over for a proven
	// device only). Cancel takes the ask back on the server too.
	let asked = $state<Asked | null>(null);
	let ready = $state(false);
	$effect(() => {
		if (card.kind === 'other') return;
		asked = null;
		ready = false;
	});
	// The row counts on the phone's clock: `takeAt` moved by the server clock's offset.
	const until = $derived(asked?.takeAt != null ? Date.now() + (asked.takeAt - party.serverNow()) : undefined);
	function counted(a: Asked): void {
		asked = a;
		ready = a.takeAt !== null && a.takeAt <= party.serverNow();
	}
	async function take(): Promise<void> {
		if (card.kind !== 'other') return void (await takeHostHere());
		const r = await askToTake();
		if (r === 'failed') toast.fail(t.state.couldntSave);
		else if (r !== 'busy') counted(r);
	}
	// #6363: the row goes back only once the server has the Cancel; offline the row's actions wait (S-01 §6).
	let cancelling = false;
	async function cancel(): Promise<void> {
		if (cancelling) return;
		cancelling = true;
		const ok = await cancelAsk().finally(() => (cancelling = false));
		if (!ok) return void toast.fail(t.state.couldntSave);
		asked = null;
		ready = false;
	}
	async function takeNow(): Promise<void> {
		const out = await takeOver();
		if (out.kind === 'wait') return counted({ takeAt: out.takeAt });
		asked = null;
		ready = false;
		if (out.kind === 'refused') toast.fail(t.state.couldntSave);
	}

	async function share(): Promise<void> {
		if (!room) return;
		const url = joinLinkOf(location.origin, room.code);
		if (navigator.share) return void (await navigator.share({ title: room.name, url }).catch(() => {}));
		const ok = await navigator.clipboard?.writeText(url).then(
			() => true,
			() => false
		);
		if (ok) toast.info(t.qr.copied);
		else toast.fail(t.state.couldntSave);
	}

	// Start the party (D-39): not optimistic, one request however fast the taps; then Discover.
	let starting = $state(false);
	async function start(): Promise<void> {
		if (starting || offline) return;
		starting = true;
		const result = await startParty();
		starting = false;
		if (result === 'ended') return void (await goto(resolve('/ended')));
		if (result === 'failed') return void toast.fail(t.state.couldntSave);
		toast.info(t.toast.party.started);
		await goto(resolve('/'));
	}

	/** Each row saves on change; a refusal throws, so the row rolls back and says Couldn't save (C-SET-01). */
	async function lastCall(on: boolean): Promise<void> {
		const res = await api.put('/api/room/phase', { lastCall: on });
		if (!res.ok) throw res;
	}
	async function lockAll(on: boolean): Promise<void> {
		if (room?.host) await putLocks(room.host.locks, on);
	}
	async function save(patch: RoomSettingsPatch): Promise<void> {
		const res = await api.put('/api/room/settings', { patch });
		if (!res.ok) throw res;
	}
	// D-17: Show the night only between songs, once a song is sung; the server checks both again.
	const showNightWhy = $derived(
		party.now || party.lineOrder.length > 0 ? a.showNightBusy : !party.recap?.songs ? a.showNightEmpty : undefined
	);
	async function end(): Promise<void> {
		await endNight().catch(() => toast.fail(t.state.couldntSave));
	}

	// The open page names the right side: its row's label (lit in the list), else its own title. A page under a row's
	// page (a crate, a person, Behind the lyrics) is deeper: one back row naming it, back to its parent.
	const shown = $state<RoomSplit>({ page: null });
	const openRow = $derived(split && opened ? rowOf([...rows, ...boxRows], page.url.pathname) : null);
	const openName = $derived(opened ? (openRow?.label ?? shown.page?.title ?? '') : null);
	// A page opened from a row low in the list starts at its top, as the mocks draw it, not where the list was scrolled.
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
	const deeper = $derived.by(() => {
		const p = shown.page;
		if (!opened || !p || p.back === '/room' || !openRow) return null;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- `back` is a Room settings route, given by the page.
		return { name: p.title, onback: () => void goto(p.back) };
	});
</script>

{#snippet groups()}
	<!-- #6335: each row waits offline itself (S-01 §6): aria-disabled with the reason, and a tap says it. -->
	<div class="contents">
		<div class="page" data-region="room-settings">
			<SettingsGroup flat>
				{#if card.kind === 'other' && asked && ready}
					<SettingsPendingRow
						label={t.confirm.inRow.asked(card.name)}
						action={t.confirm.inRow.takeNow}
						back={{ label: t.state.cancel, onaction: () => void cancel() }}
						offline={offline}
						onaction={() => void takeNow()}
					/>
				{:else if card.kind === 'other' && asked}
					{#key until}
						<SettingsPendingRow
							label={t.confirm.inRow.asked(card.name)}
							sub={until === undefined ? undefined : t.confirm.inRow.takeIn}
							until={until}
							action={t.state.cancel}
							offline={offline}
							onaction={() => void cancel()}
							onexpire={() => (ready = true)}
						/>
					{/key}
				{:else if card.kind === 'other'}
					<SettingsPendingRow
						label={card.title}
						sub={() => hostLine}
						action={t.host.take.yes}
						offline={offline}
						onaction={() => void take()}
					/>
				{:else if card.kind === 'none'}
					<SettingsRow label={t.host.take.yes} offline={offline} control={{ kind: 'action', onselect: take }} />
				{/if}
				{#if room}
					<div class="code-row" data-region="room-code">
						<span class="code" aria-label={h.code(room.code)}>{showCode(room.code)}</span>
						<button type="button" class="act" onclick={() => void share()}>{h.share}</button>
					</div>
				{/if}
				{#if tonight && room}
					{#if !room.started}
						<SettingsRow
							label={starting ? t.room.next.starting : t.room.next.start}
							offline={offline}
							control={{ kind: 'action', onselect: start }}
						/>
					{/if}
					<SettingsRow
						label={t.room.phases.lastCall}
						offline={offline}
						control={{ kind: 'toggle', checked: room.lastCall, onchange: lastCall }}
					/>
					{#if isHost && room.host}
						<SettingsRow
							label={t.host.ctl.allLabel}
							offline={offline}
							control={{ kind: 'toggle', checked: room.host.all, onchange: lockAll }}
						/>
					{/if}
					<SettingsRow
						label={limit.label}
						helper={limit.hint}
						offline={offline}
						control={{
							kind: 'stepper',
							...queueSteps(room.settings.songsPerGuest, room.settings.processCap),
							format: (n) => (n === NO_LIMIT_STEP ? limit.none : String(n)),
							decLabel: limit.fewer,
							incLabel: limit.more,
							onchange: (v) => save({ songsPerGuest: queueFromStep(v) })
						}}
					/>
					<!-- Self-ruled (RoT §3.1.6): the mocks dropped Show the night with Tonight's moments; it stays, here. -->
					<SettingsRow
						label={a.showNight}
						helper={a.showNightHint}
						disabledReason={showNightWhy}
						offline={offline}
						control={{ kind: 'action', onselect: showNight }}
					/>
					<SettingsConfirmRow
						label={t.host.control.night.label}
						question={t.confirm.endNight.title}
						keep={t.turn.singing.keepGoing}
						act={t.confirm.inRow.endAct}
						offline={offline}
						onconfirm={end}
					/>
				{/if}
			</SettingsGroup>
			<div data-region="room-group">
				<SettingsGroup flat>
					{#each rows as r (r.id)}
						<SettingsRow
							label={r.label}
							control={{
								kind: 'navigate',
								href: r.href,
								current: openRow?.id === r.id,
								...(locked(r.control)
									? { tag: { variant: 'neutral', icon: Lock, label: t.host.locked.tag } }
									: { value: r.value, fix: r.fix, pending: r.pending })
							}}
						/>
					{/each}
				</SettingsGroup>
			</div>
			{#each boxRows as r (r.id)}
				<div data-region="box-group">
					<SettingsGroup flat>
						<SettingsRow label={r.label} control={{ kind: 'navigate', href: r.href, current: openRow?.id === r.id }} />
					</SettingsGroup>
				</div>
			{/each}
		</div>
	</div>
{/snippet}

<RoomShell title={h.title} back="/" control={null} screen="C-01" ownOffline full={split}>
	{#if room && split}
		<SettingsSplit label={h.title} open={openName} deeper={deeper} onback={() => void goto(resolve('/room'))}>
			{#snippet list()}{@render groups()}{/snippet}
			{#snippet detail()}
				<RoomSplitPage split={shown}>{@render opened?.()}</RoomSplitPage>
			{/snippet}
		</SettingsSplit>
	{:else if room}
		{@render groups()}
	{/if}
</RoomShell>

<style>
	.contents {
		display: contents;
		margin: 0;
		padding: 0;
		border: 0;
		min-width: 0;
	}
	.page {
		display: grid;
		gap: var(--enc-space-lg);
		min-width: 0;
	}
	/* The code row (the mock's `.coderow`): the code large in the sign face, Share at its end. */
	.code-row {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-xs) var(--enc-space-base);
		background: var(--enc-color-surface-raised);
	}
	.code {
		flex: 1;
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-heading);
		color: var(--enc-color-text-primary);
		overflow-wrap: anywhere;
	}
	.act {
		appearance: none;
		flex: none;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-base);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-weight: var(--enc-font-weight-bold);
		cursor: pointer;
	}
</style>
