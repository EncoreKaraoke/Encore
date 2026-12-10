<!-- C-08 Screens (/room/screens): one card per screen showing the party (D-41's `room.screens`, live by
  `room.patch`), the main TV first, each with its status tag and, when there is one, its fix (Reload the TV, Pair
  the TV, Fix); the screens taken out tonight with Let it back in; Add a screen pinned at the bottom. A card opens
  its sheet at the shallow `/room/screens/[screenId]` (ScreenSheet). Name, shows and remove show at once (AR-22);
  Fix, Reload, Pair and restore wait for the server. Locked, the cards and Add a screen open C-24 and nothing else
  works; offline nothing is queued. See docs/FRONTEND.md#c-08-screens. -->
<script lang="ts">
	import { page } from '$app/state';
	import type { Component } from 'svelte';
	import type { Screen } from '$lib/contract';
	import type { ScreenShows } from '$lib/contract/screens';
	import { t } from '$lib/copy';
	import { api, type ApiResult } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { closeSheetTo, openAddScreen, openScreenSheet } from '$lib/client/shell/history.svelte';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Qr from '$lib/components/enc/icons/Qr.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import RoomShell from './RoomShell.svelte';
	import ScreenSheet from './ScreenSheet.svelte';
	import { fixRequest } from './check-actions';
	import { cardOf, nameOf, showsLabel, type CardFix } from './screens';
	import { HOLD_MS } from '$lib/components/enc/save-hold.svelte';

	const k = t.room.screens;
	const TAG_ICONS: Record<string, Component> = { wifi: Wifi, alert: Alert, check: Check };
	const at = (id: string) => `/api/room/screens/${encodeURIComponent(id)}`;

	const room = $derived(party.room);
	const online = $derived(party.connection === 'online');
	const locked = $derived(party.me?.capabilities.screens === 'locked');
	const hostId = $derived(room?.host?.by.singerId ?? null);
	const host = $derived(hostId ? party.personView(hostId) : null);
	const lock = $derived(locked && host ? { by: host } : null);
	const lockReason = $derived(locked ? t.errors.locked(host?.firstName ?? t.singer.host) : undefined);
	const me = $derived((party.me && party.people.get(party.me.singerId)?.firstName) || t.state.someone);

	// AR-22: a name, a layout or a remove shows at once. After the answer it holds until the room's screens next
	// change (the echo, or anyone else's change, which then shows), and at most SaveHold's HOLD_MS if the patch never
	// comes. (SaveHold itself is one value per component; these are per screen in a changing list.)
	let pending = $state<Record<string, Partial<Screen>>>({});
	let settled: string[] = [];
	$effect(() => {
		void room?.screens;
		for (const id of settled.splice(0)) delete pending[id];
	});
	const matches = (id: string) => {
		const row = room?.screens.find((s) => s.id === id);
		const p = pending[id];
		return !!row && !!p && Object.entries(p).every(([f, v]) => row[f as keyof Screen] === v);
	};
	function hold(id: string, ok: boolean): void {
		if (!ok || matches(id)) return void delete pending[id];
		settled.push(id);
		setTimeout(() => delete pending[id], HOLD_MS);
	}

	const screens = $derived((room?.screens ?? []).map((s) => ({ ...s, ...pending[s.id] }) as Screen));
	const live = $derived(screens.filter((s) => s.status !== 'removed'));
	const gone = $derived(screens.filter((s) => s.status === 'removed'));
	const nm = (s: Screen) => nameOf(s, screens);

	let fixing = $state<string[]>([]);
	const tvCheck = $derived(room?.checks.find((c) => c.id === 'tv')?.state);
	const card = (s: Screen) => cardOf(s, { tv: party.tv, tvCheck, addr: page.url.host, fixing: fixing.includes(s.id) });

	// C-24 for a card or Add a screen while locked: an event sheet with no entry (AR-34).
	let lockedOpen = $state(false);

	function failed(res: ApiResult<unknown>): void {
		if (res.ok) return;
		if (res.code === 'locked' || res.code === 'forbidden')
			toast.fail(t.errors.locked(host?.firstName ?? t.singer.host));
		else toast.fail(t.state.couldntSave);
	}

	async function runFix(s: Screen, fix: CardFix): Promise<void> {
		if (fixing.includes(s.id)) return;
		fixing.push(s.id);
		if (fix.kind === 'fix') {
			const res = await api.post(`${at(s.id)}/resync`, {});
			fixing = fixing.filter((id) => id !== s.id);
			if (!res.ok) return failed(res);
			toast.info(k.toastSynced(nm(s)), { icon: Check });
		} else if (fix.kind === 'reload') {
			const res = await api.post(`${at(s.id)}/reload`, {});
			fixing = fixing.filter((id) => id !== s.id);
			if (!res.ok) return failed(res);
			reloading = party.tv !== 'ok';
			toast.info(k.toastReloading, { icon: Restart, durationMs: 1800 });
		} else {
			// The `tv` check's own fix, as Ready for tonight runs it (D-13).
			const req = fixRequest('tv', 'tv.pair')!;
			const res = await api.post<{ state?: string }>(req.path, req.body ?? {});
			fixing = fixing.filter((id) => id !== s.id);
			if (!res.ok) return failed(res);
			if (res.data?.state === 'ready') toast.info(t.toast.check.ready(nm(s)), { durationMs: 2500 });
		}
	}
	// After Reload the TV: "The TV is back." once the seat's status says so.
	let reloading = $state(false);
	$effect(() => {
		if (reloading && party.tv === 'ok') {
			reloading = false;
			toast.info(k.toastTvBack, { icon: Check });
		}
	});

	async function letBack(s: Screen): Promise<void> {
		const res = await api.post(`${at(s.id)}/restore`, {});
		if (!res.ok) return failed(res);
		toast.info(k.toastBack(nm(s)), { icon: Check, tv: t.notice.screen({ by: me, what: 'restore', name: nm(s) }) });
	}

	// The sheet: open while this entry's state names a screen; a screen not in the list is "That screen was removed".
	const sheetId = $derived(page.state.sheet === 'screen' ? page.state.screen : undefined);
	const sheetScreen = $derived(sheetId ? (live.find((s) => s.id === sheetId) ?? null) : null);
	const closeSheet = () => closeSheetTo('/room/screens');

	async function rename(s: Screen, name: string): Promise<void> {
		// Empty keeps the old name and sends nothing.
		if (!name || name === s.name) return closeSheet();
		pending[s.id] = { ...pending[s.id], name };
		await closeSheet();
		const res = await api.patch<Screen>(at(s.id), { name });
		hold(s.id, res.ok);
		if (!res.ok) return failed(res);
		toast.info(t.room.screen.toastSaved(name, showsLabel(s.shows)), { icon: Check });
	}
	async function setShows(s: Screen, shows: ScreenShows): Promise<void> {
		pending[s.id] = { ...pending[s.id], shows };
		const res = await api.patch<Screen>(at(s.id), { shows });
		hold(s.id, res.ok);
		if (!res.ok) throw res;
	}
	async function remove(s: Screen): Promise<void> {
		const name = nm(s);
		await closeSheet();
		pending[s.id] = { ...pending[s.id], status: 'removed' };
		const res = await api.delete<{ undo: string }>(at(s.id));
		hold(s.id, res.ok);
		if (!res.ok) return failed(res);
		toast.undo(
			k.toastRemoved(name),
			{ kind: 'screen', id: s.id, undo: res.data.undo },
			{ tv: t.notice.screen({ by: me, what: 'remove', name }) }
		);
	}

	function onCard(e: MouseEvent, s: Screen): void {
		e.preventDefault();
		if (locked) lockedOpen = true;
		else openScreenSheet(s.id);
	}
</script>

<RoomShell title={k.title} back="/room" control="screens" screen="C-08" ownLocked>
	<div class="list" data-region="screen-list">
		{#each live as s (s.id)}
			{@const c = card(s)}
			<div class="card" class:problem={c.tag.variant === 'warn' || c.tag.variant === 'no'} data-screen-id={s.id}>
				<SettingsRow
					label={nm(s)}
					badge={s.main ? k.main : undefined}
					helper={showsLabel(s.shows)}
					icon={s.main ? Browse : Qr}
					lock={lock}
					onlocked={() => (lockedOpen = true)}
					control={{
						kind: 'navigate',
						href: `/room/screens/${encodeURIComponent(s.id)}`,
						tag: { variant: c.tag.variant, icon: c.tag.icon && TAG_ICONS[c.tag.icon], label: c.tag.label },
						onnavigate: (e) => onCard(e, s)
					}}
				/>
				{#if c.fix}
					{@const fix = c.fix}
					<div class="fix" data-fix={fix.kind}>
						<p>{fix.line}</p>
						<!-- The prototype's `btn-ghost mini`, as Let it back in. -->
						<Button
							variant="secondary"
							size="mini"
							disabled={locked}
							disabledReason={lockReason}
							onclick={() => void runFix(s, fix)}
							>{#if fix.kind !== 'pair'}<Restart aria-hidden="true" />{/if}{fix.label}</Button
						>
					</div>
				{/if}
			</div>
		{/each}
		{#if live.length <= 1}
			<div class="empty" data-region="only-tv">
				<h2>{k.onlyTv}</h2>
			</div>
		{/if}
	</div>
	{#if gone.length}
		<div data-region="screens-gone">
			<SettingsGroup title={k.goneHead} level={2}>
				{#each gone as s (s.id)}
					<div class="gone">
						<span><b>{nm(s)}</b><small>{k.goneHelp}</small></span>
						<Button
							variant="secondary"
							size="mini"
							disabled={locked}
							disabledReason={lockReason}
							onclick={() => void letBack(s)}>{k.letBack}</Button
						>
					</div>
				{/each}
			</SettingsGroup>
		</div>
	{/if}
	<div class="go" data-region="room-actions">
		{#if locked}
			<Button variant="primary" size="action" block onclick={() => (lockedOpen = true)}
				><Plus aria-hidden="true" />{k.add}</Button
			>
		{:else}
			<Button
				variant="primary"
				size="action"
				block
				onclick={openAddScreen}
				disabled={!online}
				disabledReason={online ? undefined : t.state.conn.wait}><Plus aria-hidden="true" />{k.add}</Button
			>
		{/if}
	</div>
</RoomShell>

<!-- Locked, a screen's entry (a cold `/room/screens/{id}`, or a lock arriving with the sheet up) shows C-24 in its
  place, so a locked guest never has a live rename or remove. -->
{#if sheetId && room && !locked}
	{@const s = sheetScreen}
	<ScreenSheet
		screen={s}
		name={s ? nm(s) : ''}
		disabledReason={online ? undefined : t.state.conn.wait}
		onrename={(name) => s && void rename(s, name)}
		onshows={(v) => (s ? setShows(s, v) : Promise.resolve())}
		onremove={() => s && void remove(s)}
		onclose={() => void closeSheet()}
	/>
{/if}

<ResponsiveSheet
	open={lockedOpen || (!!sheetId && locked)}
	title={t.host.locked.title(t.host.control.screens.label)}
	size="auto"
	onclose={() => (sheetId ? void closeSheet() : (lockedOpen = false))}
	data-region="locked"
>
	<p>{t.host.locked.body(host?.firstName ?? t.singer.host)}</p>
</ResponsiveSheet>

<style>
	.list {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.card {
		overflow: hidden;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
	}
	.card.problem {
		border-color: var(--enc-color-status-warn-fg);
	}
	/* §3: the fix strip; at 320 / 130 % its button drops under the sentence. */
	.fix {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs) var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-base);
		background: var(--enc-color-status-warn-plate);
	}
	.fix p {
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.4);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
	}
	/* The prototype's `.empty`, as C-10's Only you. */
	.empty {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-space-xl);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-sunken);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.empty h2,
	.empty p {
		margin: 0;
	}
	/* An h2 under the page's h1, drawn as the h3 it was: phone.css tracks h2 tight, h3 not. */
	.empty h2 {
		font-size: var(--enc-font-size-phone-title);
		letter-spacing: normal;
	}
	.empty p {
		color: var(--enc-color-text-secondary);
	}
	.gone {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs) var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-base);
	}
	.gone span {
		display: grid;
		flex: 1 1 calc(var(--enc-size-tile-rail) * 1.4);
	}
	.gone small {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* §3: Add a screen stays in view, at the page's foot above the Now bar, as the prototype's `.go.stick`: sticky over
	   the shell's bottom inset, the list fading out under it. */
	.go {
		position: sticky;
		bottom: calc(var(--enc-space-xl) * -1);
		z-index: 2;
		margin-top: auto;
		margin-bottom: calc(var(--enc-space-xl) * -1);
		padding: var(--enc-space-lg) 0 var(--enc-space-xl);
		background: linear-gradient(to bottom, transparent, var(--enc-phase-bg) var(--enc-space-lg));
	}
</style>
