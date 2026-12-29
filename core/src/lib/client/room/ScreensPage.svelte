<!-- C-08 Screens (/room/screens), ENC-NGSET-005: one row per screen showing the party (D-41's `room.screens`, live by
  `room.patch`), the main TV first: its name, what it shows, its status tag and, when there is one, its fix (Reload
  the TV, Pair the TV, Fix). A row opens in place (AT-SET-16): Name edits in the row, Show saves on change, and Forget
  this screen asks "Forget {name}?" with Keep and Forget in the row. Add a screen ends the list and opens in its row too
  (AT-SET-17): today's invite (code, link, Copy), waiting until a screen joins as a row. No sheet, no page (settings.md
  §2). The screens taken out tonight follow with Let it back in. Name, Show and Forget show at once (AR-22);
  Fix, Reload, Pair and restore wait for the server. Locked, a row and Add a screen open C-24 and nothing else works;
  offline nothing is queued. See docs/FRONTEND.md#c-08-screens. -->
<script lang="ts">
	import { page } from '$app/state';
	import { tick, untrack, type Component } from 'svelte';
	import { slide } from 'svelte/transition';
	import { SCREEN_NAME_MAX, type Screen, type ScreenShows } from '$lib/party/phone-view';
	import { t } from '$lib/copy';
	import { api, type ApiResult } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import { motion } from '$lib/design/motion';
	import { toast } from '$lib/components/enc/toast/toast';
	import { openAddScreenRow, openScreenRow } from '$lib/client/shell/history.svelte';
	import { Button } from '$lib/components/ui/button';
	import { openLocked } from '$lib/client/host/locked.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import SettingsConfirmRow from '$lib/components/enc/settings/SettingsConfirmRow.svelte';
	import SettingsFieldRow from '$lib/components/enc/settings/SettingsFieldRow.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Browse from '$lib/components/enc/icons/Browse.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Lock from '$lib/components/enc/icons/Lock.svelte';
	import Plus from '$lib/components/enc/icons/Plus.svelte';
	import Qr from '$lib/components/enc/icons/Qr.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Wifi from '$lib/components/enc/icons/Wifi.svelte';
	import AddScreenBody from './AddScreenBody.svelte';
	import RoomShell from './RoomShell.svelte';
	import { AddScreenInvite } from './add-screen-invite.svelte';
	import { fixRequest } from './check-actions';
	import { SHOWS, cardOf, nameOf, showsLabel, type CardFix } from './screens';
	import { HOLD_MS } from '$lib/components/enc/save-hold.svelte';

	const k = t.room.screens;
	const one = t.room.screen;
	const TAG_ICONS: Record<string, Component> = { wifi: Wifi, alert: Alert, check: Check };
	const at = (id: string) => `/api/room/screens/${encodeURIComponent(id)}`;

	const room = $derived(party.room);
	const online = $derived(party.connection === 'online');
	const locked = $derived(party.me?.capabilities.screens === 'locked');
	const hostId = $derived(room?.host?.by.singerId ?? null);
	const host = $derived(hostId ? party.personView(hostId) : null);
	const lockReason = $derived(locked ? t.errors.locked(host?.firstName ?? t.singer.host) : undefined);
	const me = $derived((party.me && party.people.get(party.me.singerId)?.firstName) || t.state.someone);

	// AR-22: a name, a layout or a forget shows at once. After the answer it holds until the room's screens next change
	// (the echo, or anyone else's change, which then shows), and at most SaveHold's HOLD_MS if the patch never comes.
	// (SaveHold itself is one value per component; these are per screen in a changing list.)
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

	// AT-SET-16: one row open at a time, kept on the entry's state (`openScreenRow`), so it outlives the shell's swap at
	// a breakpoint.
	const openId = $derived(page.state.screen ?? null);
	// AT-SET-17: Add a screen open in its row (`openAddScreenRow`; People's Show the join code too), with its invite.
	const adding = $derived(!!page.state.addScreen);
	const inv = new AddScreenInvite(() => adding && !locked);
	// A lock arriving with a row open (or a cold load while locked) closes it and toasts who locked it, so a locked guest never
	// has a live rename, forget or code (#5120) and the swap is never a silent loss (S-06 §5, as SettingsRow's).
	$effect(() => {
		if (!locked || !(openId || adding)) return;
		openScreenRow(null);
		untrack(() => openLocked('screens'));
	});
	function onAdd(): void {
		if (locked) return openLocked('screens');
		openAddScreenRow(!adding);
	}
	// A screen taken out meanwhile (here or by anyone), or an id not in the list, closes its row.
	$effect(() => {
		if (room && openId && !live.some((s) => s.id === openId)) openScreenRow(null);
	});
	const heads: Record<string, HTMLButtonElement> = {};
	function onHead(s: Screen): void {
		if (locked) return openLocked('screens');
		openScreenRow(openId === s.id ? null : s.id);
	}

	async function rename(s: Screen, name: string): Promise<void> {
		if (name === s.name) return;
		pending[s.id] = { ...pending[s.id], name };
		const res = await api.patch<Screen>(at(s.id), { name });
		hold(s.id, res.ok);
		if (!res.ok) return failed(res);
		toast.info(one.toastSaved(name, showsLabel(s.shows)), { icon: Check });
	}
	async function setShows(s: Screen, shows: ScreenShows): Promise<void> {
		pending[s.id] = { ...pending[s.id], shows };
		const res = await api.patch<Screen>(at(s.id), { shows });
		hold(s.id, res.ok);
		if (!res.ok) throw res;
	}
	async function forget(s: Screen): Promise<void> {
		const name = nm(s);
		const i = live.findIndex((x) => x.id === s.id);
		openScreenRow(null);
		pending[s.id] = { ...pending[s.id], status: 'removed' };
		// Focus goes to the row that takes its place in the list, or Add a screen when it was the last.
		await tick();
		(heads[live[Math.min(i, live.length - 1)]?.id ?? ''] ?? addHead)?.focus();
		const res = await api.delete<{ undo: string }>(at(s.id));
		hold(s.id, res.ok);
		if (!res.ok) return failed(res);
		toast.undo(
			k.toastRemoved(name),
			{ kind: 'screen', id: s.id, undo: res.data.undo },
			{ tv: t.notice.screen({ by: me, what: 'remove', name }) }
		);
	}
	let addHead = $state<HTMLButtonElement | null>(null);
	// The invite can land after the row has opened (its code, a failure, a join), growing it: keep its foot in view,
	// above the Now bar, as the open did.
	let addOpen = $state<HTMLElement | null>(null);
	$effect(() => {
		void [inv.invite, inv.failed, inv.joined];
		const el = addOpen;
		if (el) void tick().then(() => el.scrollIntoView({ block: 'nearest' }));
	});
</script>

<RoomShell title={t.host.control.screens.label} back="/room" control="screens" screen="C-08" ownLocked ownOffline>
	<div class="list" data-region="screen-list">
		{#each live as s (s.id)}
			{@const c = card(s)}
			{@const isOpen = openId === s.id}
			<div
				class="card"
				class:problem={c.tag.variant === 'warn' || c.tag.variant === 'no'}
				data-screen-id={s.id}
				data-open={isOpen || undefined}
			>
				<button
					bind:this={heads[s.id]}
					type="button"
					class="head"
					aria-expanded={locked ? undefined : isOpen}
					aria-controls={isOpen ? `screen-${s.id}` : undefined}
					aria-describedby={locked ? `screen-${s.id}-lock` : undefined}
					onclick={() => onHead(s)}
				>
					{#if locked}<Lock class="si" aria-hidden="true" />{:else}{@const Icon = s.main ? Browse : Qr}<Icon
							class="si"
							aria-hidden="true"
						/>{/if}
					<span class="tx">
						<b
							>{nm(s)}{#if s.main}<Tag label={k.main} />{/if}</b
						>
						<small id={locked ? `screen-${s.id}-lock` : undefined}>{locked ? lockReason : showsLabel(s.shows)}</small>
					</span>
					<span class="end">
						<Tag variant={c.tag.variant} icon={c.tag.icon && TAG_ICONS[c.tag.icon]} label={c.tag.label} />
						{#if !locked}<Back class="chev" aria-hidden="true" />{/if}
					</span>
				</button>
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
							offline={!online}
							onclick={() => void runFix(s, fix)}
							>{#if fix.kind !== 'pair'}<Restart aria-hidden="true" />{/if}{fix.label}</Button
						>
					</div>
				{/if}
				{#if isOpen}
					<div
						id="screen-{s.id}"
						class="open"
						role="group"
						aria-label={nm(s)}
						data-region="screen-open"
						transition:slide={{ duration: motion.ms('tap') }}
					>
						<SettingsFieldRow
							label={t.playlist.name.label}
							value={nm(s)}
							button={t.you.name.save}
							maxlength={SCREEN_NAME_MAX}
							offline={!online}
							onsave={(v) => rename(s, v)}
						/>
						{#if s.main}
							<!-- D-41: the seat's screen shows everything (`409 stale` otherwise), so the TV's row only says so. -->
							<SettingsRow label={one.shows} control={{ kind: 'info', value: showsLabel('all') }} />
							<p class="note" data-region="main-note">{one.mainNote}</p>
						{:else}
							<SettingsRow
								label={one.shows}
								offline={!online}
								disabledReason={online ? undefined : t.state.conn.wait}
								control={{
									kind: 'segmented',
									value: s.shows,
									options: SHOWS.map((v) => ({ value: v, label: showsLabel(v, true) })),
									onchange: (v) => setShows(s, v as ScreenShows)
								}}
							/>
							<SettingsConfirmRow
								label={one.forget}
								question={one.forgetAsk(nm(s))}
								keep={one.keep}
								act={one.forgetAct}
								offline={!online}
								onconfirm={() => forget(s)}
							/>
						{/if}
					</div>
				{/if}
			</div>
		{/each}
		<!-- Both wait for the room: before it, "Only the TV" and the ＋ row would stand where the rows land (a shift). -->
		{#if room && live.length <= 1}
			<div class="empty" data-region="only-tv">
				<h2>{k.onlyTv}</h2>
			</div>
		{/if}
		<!-- AT-SET-17: the dashed ＋ row that ends the list, opening in place to today's invite. Offline it can't open.
		Once open, the invite scrolls into view above the Now bar (html's `scroll-padding-bottom`). -->
		<div class="card add" class:waiting={!room} data-region="room-actions" data-open={adding || undefined}>
			<button
				bind:this={addHead}
				type="button"
				class="head"
				aria-expanded={locked ? undefined : adding}
				aria-controls={adding ? 'screen-add' : undefined}
				disabled={!online && !adding && !locked}
				onclick={onAdd}
			>
				<span class="plus" aria-hidden="true"><Plus /></span>
				<span class="tx"><b>{t.room.addScreen.title}</b></span>
			</button>
			{#if adding && !locked}
				<div
					bind:this={addOpen}
					id="screen-add"
					class="open"
					role="group"
					aria-label={t.room.addScreen.title}
					data-region="screen-add"
					transition:slide={{ duration: motion.ms('tap') }}
					onintroend={(e) => {
						// After the handler: Svelte drops the slide's held height only once introend returns, and an invite that
						// landed mid-slide has made the plate taller than that (#6241).
						const el = e.currentTarget;
						void tick().then(() => el.scrollIntoView({ block: 'nearest' }));
					}}
				>
					<AddScreenBody
						invite={inv.invite}
						failed={inv.failed}
						joined={inv.joined}
						joinBad={inv.joinBad}
						admin={inv.admin}
						offline={!online}
						onretry={() => void inv.fetch()}
						onask={() => void inv.ask()}
					/>
				</div>
			{/if}
		</div>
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
							offline={!online}
							onclick={() => void letBack(s)}>{k.letBack}</Button
						>
					</div>
				{/each}
			</SettingsGroup>
		</div>
	{/if}
</RoomShell>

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
	/* The row: SettingsRow's navigate row, as a disclosure (it opens here, it goes nowhere). */
	.head {
		appearance: none;
		display: flex;
		align-items: center;
		gap: var(--enc-space-2xs) var(--enc-space-md);
		width: 100%;
		min-height: var(--enc-size-row);
		margin: 0;
		padding: var(--enc-space-xs) var(--enc-space-base);
		border: 0;
		background: transparent;
		color: var(--enc-color-text-primary);
		font: inherit;
		text-align: left;
		cursor: pointer;
		transition: background-color var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.head:hover {
		background: var(--enc-color-surface-raised);
	}
	.head:active {
		background: var(--enc-color-surface-pressed);
	}
	.head:focus-visible {
		outline-offset: calc(var(--enc-border-tube-pressed) * -1);
		border-radius: var(--enc-radius-md);
	}
	.head > :global(.si) {
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-text-secondary);
	}
	.tx {
		flex: 1 1 auto;
		min-width: 0;
		display: grid;
		gap: var(--enc-space-3xs);
	}
	.tx > b {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs);
		font-weight: var(--enc-font-weight-semibold);
		overflow-wrap: anywhere;
	}
	.tx > small {
		font-size: var(--enc-font-size-phone-small);
		line-height: var(--enc-font-line-height-hint);
		color: var(--enc-color-text-secondary);
	}
	.end {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		flex: none;
		color: var(--enc-color-text-secondary);
	}
	/* The chevron points on, and turns down while the row is open. */
	.end :global(.chev) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		transform: scaleX(-1);
		transition: transform var(--enc-motion-duration-tap) var(--enc-motion-easing-out);
	}
	.head[aria-expanded='true'] .end :global(.chev) {
		transform: rotate(-90deg);
	}
	.open {
		display: grid;
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.note {
		margin: 0;
		padding: 0 var(--enc-space-base) var(--enc-space-sm);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* §3: the fix strip; at 320 its button drops under the sentence. */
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
	/* An h2 under the page's h1, drawn as the h3 it was: phone.css tracks h2 tight, h3 not. */
	.empty h2 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		letter-spacing: normal;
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
	/* AT-SET-17: the row vocabulary's "Add", a dashed ＋ ending the list it adds to (SettingsFieldRow's `create`). */
	.card.add {
		border-style: dashed;
		border-color: var(--enc-color-border-strong);
	}
	.card.add.waiting {
		display: none;
	}
	.head:disabled {
		cursor: not-allowed;
		color: var(--enc-color-text-dim);
	}
	.plus {
		display: inline-grid;
		place-items: center;
		flex: none;
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-accent-add);
	}
	.plus :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	.add .open {
		padding: var(--enc-space-base);
	}
</style>
