<!-- H-04 Setup checklist: C-01's next step once the party is on, and its Ready for tonight section (§3), wired to
  D-13 and D-14. Open under every lock (R4B-07). Offline, the server actions wait and Hide on my phone still works.
  shortcut: before the party the next step and the problems-first order are H-03's (#2068); until it lands this
  section shows the same rows with no next step. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { t } from '$lib/copy';
	import { errorCopy } from '$lib/copy/errors';
	import type { CheckId } from '$lib/contract';
	import { party } from '$lib/party/store.svelte';
	import { api } from '$lib/party/api';
	import type { CheckView } from '$lib/party/types';
	import { device } from '$lib/client/device.svelte';
	import { toFixOf } from '$lib/client/nowbar/from-party';
	import { toast } from '$lib/components/enc/toast/toast';
	import CheckList from '$lib/components/enc/checks/CheckList.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { canHideForRoom, phoneChecks, toView } from './checks';

	const room = $derived(party.room);
	const nightId = $derived(room?.nightId);
	const offline = $derived(party.connection !== 'online');
	const hiddenMine = $derived(device.hiddenOn(nightId));
	const toFix = $derived(toFixOf(room, hiddenMine));
	const admin = $derived(room?.boxAdmin?.firstName);

	// A request in flight shows Checking at once (AR-22: recheck, test, heard and ask wait for the server); Skip for
	// tonight is optimistic until the room's patch arrives.
	const busy = new SvelteSet<CheckId>();
	const skip = new SvelteMap<CheckId, boolean>();

	const views = $derived(
		phoneChecks(room?.checks ?? []).map((ch) => {
			const s = skip.get(ch.id);
			const wire =
				s === undefined
					? ch
					: { ...ch, hiddenForRoom: s ? (ch.hiddenForRoom ?? { by: { singerId: '' }, at: '' }) : undefined };
			const v = toView(wire, {
				admin,
				tvDown: party.tv === 'reconnecting',
				offline,
				hiddenMine,
				nameOf: (id) => party.people.get(id)?.firstName ?? t.state.someone
			});
			return busy.has(ch.id) && v.state !== 'needs-you' ? { ...v, state: 'checking' as const } : v;
		})
	);
	const problems = $derived(views.filter((v) => v.state !== 'ready'));
	const ready = $derived(views.filter((v) => v.state === 'ready'));

	// The split view (C-01 §3): the shell's column is 55em or wider, measured in its own em as the container query is.
	let section = $state<HTMLElement | null>(null);
	let split = $state(false);
	$effect(() => {
		const box = section?.closest<HTMLElement>('[data-screen]');
		if (!box) return;
		const ro = new ResizeObserver(() => {
			split = box.clientWidth >= 55 * parseFloat(getComputedStyle(box).fontSize);
		});
		ro.observe(box);
		return () => ro.disconnect();
	});

	const rowOf = (id: CheckId) => section?.querySelector<HTMLElement>(`[data-check="${id}"]`) ?? null;
	const firstControl = (row: HTMLElement | null) =>
		row?.querySelector<HTMLElement>('button:not(:disabled), a[href], summary') ?? null;
	/** After a row re-renders, its first control, else the next row's, never <body> (H-04 §6). */
	async function focusRow(id: CheckId): Promise<void> {
		await tick();
		const row = rowOf(id);
		let el = firstControl(row);
		for (let next = row?.nextElementSibling; !el && next; next = next.nextElementSibling)
			el = firstControl(next as HTMLElement);
		(el ?? section?.querySelector<HTMLElement>('h2'))?.focus();
	}

	function failed(res: Exclude<Awaited<ReturnType<typeof api.post>>, { ok: true }>): void {
		toast.fail(res.code === 'rate_limited' || res.code === 'forbidden' ? errorCopy(res) : t.state.couldntSave);
	}
	const nameOf = (id: CheckId) => views.find((v) => v.id === id)?.name ?? '';

	async function onfix(id: CheckId, action: string): Promise<void> {
		if (busy.has(id)) return;
		const path =
			action === 'sound.test'
				? '/api/room/checks/sound/test'
				: action === 'sound.heard'
					? '/api/room/checks/sound/heard'
					: `/api/room/checks/${id}/recheck`;
		busy.add(id);
		const res = await api.post<{ state?: CheckView['state'] }>(path, action === 'sound.heard' ? { heard: true } : {});
		busy.delete(id);
		if (!res.ok) return failed(res);
		if (action === 'sound.heard' || res.data?.state === 'ready')
			toast.info(t.toast.check.ready(nameOf(id)), { durationMs: 2500 });
		void focusRow(id);
	}

	async function onask(id: CheckId): Promise<void> {
		if (busy.has(id)) return;
		busy.add(id);
		const res = await api.post(`/api/room/checks/${id}/ask`, {});
		busy.delete(id);
		if (!res.ok) return failed(res);
		toast.info(t.toast.check.asked(t.box.adminWho(admin), admin ? `${admin}'s` : 'their'));
		void focusRow(id);
	}

	async function setSkipped(id: CheckId, hidden: boolean): Promise<boolean> {
		skip.set(id, hidden);
		const res = await api.put(`/api/room/checks/${id}/hidden`, { hidden });
		skip.delete(id);
		if (!res.ok) failed(res);
		return res.ok;
	}

	async function onhide(id: CheckId, scope: 'me' | 'room'): Promise<void> {
		if (scope === 'room') {
			if (!(await setSkipped(id, true))) return;
			toast.undo(t.toast.check.skipped(nameOf(id)), { kind: 'local', run: () => void setSkipped(id, false) });
		} else if (nightId && device.isHidden(nightId, id)) {
			device.showCheck(nightId, id);
		} else if (nightId) {
			const night = nightId;
			device.hideCheck(night, id);
			toast.undo(t.toast.check.hiddenMine, { kind: 'local', run: () => device.showCheck(night, id) });
		}
		void focusRow(id);
	}

	/** "Ready for tonight: N to fix": the first open problem, centred, with focus on its first button (H-04 §6). */
	function toFirstFix(): void {
		const first = views.find((v) => (v.state === 'not-ready' || v.state === 'needs-you') && !v.hiddenFor);
		const row = first && rowOf(first.id);
		if (!row) return;
		const reduce = device.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
		row.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
		firstControl(row)?.focus({ preventScroll: true });
	}

	const hideForRoom = (v: CheckView) => canHideForRoom(v.id, party.me);
</script>

{#if room?.started}
	<div class="next" data-region="next-step">
		{#if toFix > 0}
			<button type="button" class="tofix" onclick={toFirstFix}>
				<Alert aria-hidden="true" />
				<span class="txt"><strong>{t.room.next.toFix(toFix)}</strong><small>{t.room.next.onToFixSub}</small></span>
				<Back class="chev" aria-hidden="true" />
			</button>
		{:else}
			<p class="okplate" role="status">
				<Check aria-hidden="true" /><span><strong>{t.room.next.allOkTitle}</strong>{t.room.next.allOkBody}</span>
			</p>
		{/if}
	</div>
{/if}

<section class="checks" aria-labelledby="chkh" data-region="checks" bind:this={section}>
	<div class="lbl">
		<h2 id="chkh" tabindex="-1">{t.room.checks.heading}</h2>
		{#if room?.started}<span class="sub">{t.room.checks.subStarted}</span>{/if}
	</div>
	{#if !room}
		<ul class="skel" role="list" aria-hidden="true">
			{#each { length: 6 }, i (i)}<li><Skeleton variant="cover" /></li>{/each}
		</ul>
	{:else}
		{#snippet list(checks: CheckView[])}
			<CheckList
				checks={checks}
				canHideForRoom={hideForRoom}
				offline={offline}
				onfix={(id, action) => void onfix(id, action)}
				onhide={(id, scope) => void onhide(id, scope)}
				onask={(id) => void onask(id)}
			/>
		{/snippet}
		{#if split}
			<div class="grid">{@render list(problems)}</div>
			{#if ready.length}
				<details class="okfold">
					<summary><Check aria-hidden="true" />{t.room.checks.readyFold(ready.length)}</summary>
					<div class="grid">{@render list(ready)}</div>
				</details>
			{/if}
		{:else}
			{@render list(views)}
		{/if}
	{/if}
</section>

<style>
	.next {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.tofix {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		inline-size: 100%;
		min-block-size: var(--enc-size-row);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-md);
		border: var(--enc-border-line) solid var(--enc-color-status-warn-fg);
		background: var(--enc-color-status-warn-plate);
		color: var(--enc-color-text-primary);
		text-align: start;
		font: inherit;
		cursor: pointer;
	}
	.tofix > :global(svg:first-child) {
		flex: none;
		inline-size: var(--enc-size-icon);
		block-size: var(--enc-size-icon);
		color: var(--enc-color-status-warn-fg);
	}
	.tofix :global(.chev) {
		flex: none;
		margin-inline-start: auto;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
		transform: scaleX(-1);
	}
	.txt {
		display: grid;
		min-width: 0;
	}
	.txt small {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.okplate {
		display: flex;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		margin: 0;
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-status-ok-plate);
		color: var(--enc-color-text-primary);
	}
	.okplate :global(svg),
	.okfold summary :global(svg) {
		flex: none;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
		color: var(--enc-color-status-ok-fg);
	}
	.checks {
		display: grid;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	.lbl {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--enc-space-xs) var(--enc-space-sm);
	}
	h2 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
	}
	h2:focus-visible {
		outline: none;
	}
	.sub {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.skel {
		display: grid;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.skel :global(*) {
		block-size: var(--enc-size-row);
	}
	.okfold summary {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-block-size: var(--enc-size-tap-min);
		font-weight: var(--enc-font-weight-semibold);
		cursor: pointer;
	}
	.grid :global(.chks) {
		grid-template-columns: repeat(auto-fill, minmax(calc(var(--enc-size-phone) * 0.85), 1fr));
		align-items: start;
	}
	/* R2-15: in the split view the left list's "N to fix" says it, so the banner goes. */
	@container main (min-width: 55em) {
		.next:has(.tofix) {
			display: none;
		}
	}
</style>
