<!-- Ready for tonight on C-01's page (H-03 §3, H-04 §3–§6), wired to D-13 and D-14: the next step, then C12's rows in
  the phone's order with their fixes, Ask the box's admin, Skip for tonight (with Undo) and Hide on my phone. Before the
  party the next step ends in Start the party (H-03) and the Ready rows fold into "{n} ready"; once it's on, H-04's
  "N to fix" banner (nothing when all are ready: the heading's "6 of 6"), and the fold only in the split view's grid.
  Open under every lock (R4B-07). Offline, the server actions wait and Hide on my phone still works. -->
<script lang="ts">
	import { tick } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { t } from '$lib/copy';
	import { errorCopy } from '$lib/copy/errors';
	import { CHECK_WORDS } from '$lib/copy/kit';
	import type { CheckId } from '$lib/party/phone-view';
	import { party } from '$lib/party/store.svelte';
	import { api } from '$lib/party/api';
	import type { CheckView } from '$lib/party/types';
	import { device } from '$lib/client/device.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import CheckList from '$lib/components/enc/checks/CheckList.svelte';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import InfoPop from '$lib/components/enc/disclosure/InfoPop.svelte';
	import NextStep from './NextStep.svelte';
	import { canHideForRoom, listed, nextStep, toFix, toView } from './checks';
	import { fixRequest } from './check-actions';
	import { playBlocked } from './sound';

	let { starting, onstart }: { starting: boolean; onstart: () => void } = $props();

	const room = $derived(party.room);
	const started = $derived(room?.started ?? true);
	const nightId = $derived(room?.nightId);
	const offline = $derived(party.connection !== 'online');
	const hiddenMine = $derived(device.hiddenOn(nightId));
	const admin = $derived(room?.boxAdmin?.firstName);

	// A request in flight shows Checking at once (AR-22: recheck, test, heard and ask wait for the server); Skip for
	// tonight is optimistic until the room's patch arrives.
	const busy = new SvelteSet<CheckId>();
	const skip = new SvelteMap<CheckId, boolean>();

	const views = $derived(
		listed(room?.checks ?? []).map((ch) => {
			const s = skip.get(ch.id);
			const wire =
				s === undefined
					? ch
					: { ...ch, hiddenForRoom: s ? (ch.hiddenForRoom ?? { by: { singerId: '' }, at: '' }) : undefined };
			const v = toView(wire, {
				boxAdmin: admin,
				admin: party.me?.isAdmin ?? false,
				tvDown: party.tv === 'reconnecting',
				hiddenMine,
				nameOf: (id) => party.people.get(id)?.firstName ?? t.state.someone
			});
			return busy.has(ch.id) && v.state !== 'needs-you' ? { ...v, state: 'checking' as const } : v;
		})
	);
	const problems = $derived(views.filter((v) => v.state !== 'ready'));
	const ready = $derived(views.filter((v) => v.state === 'ready'));
	const fixCount = $derived(toFix(views).length);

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
	// Before the party the problems come first (H-03); the split view always folds the Ready rows, all ready or not.
	const fold = $derived(ready.length > 0 && (split || (!started && problems.length > 0)));

	const rowOf = (id: CheckId) => section?.querySelector<HTMLElement>(`[data-check="${id}"]`) ?? null;
	// The row's first fix ahead of its head's Details summary (H-04 §6's "first button"); else the summary.
	const firstControl = (row: HTMLElement | null) =>
		row?.querySelector<HTMLElement>('button:not(:disabled), a[href]') ??
		row?.querySelector<HTMLElement>('summary') ??
		null;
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

	/** #5081: an action's ack comes before the room's patch (the server's frame window, then the phone's), so a row
	 *  holds its Checking or Skipped look until the check itself changes, or SETTLE_MS when nothing does (a recheck
	 *  that reads as before). Taken before the request, so a patch that beats the ack still counts.
	 *  shortcut: polls the store every 50 ms; a store event per check would replace it if more pages need this. */
	const SETTLE_MS = 2_000;
	function settled(id: CheckId): () => Promise<void> {
		const wire = () => JSON.stringify(party.room?.checks.find((c) => c.id === id) ?? null);
		const before = wire();
		return () =>
			new Promise((done) => {
				const until = Date.now() + SETTLE_MS;
				const look = () => (wire() !== before || Date.now() >= until ? done() : void setTimeout(look, 50));
				look();
			});
	}

	async function onfix(id: CheckId, action: string): Promise<void> {
		const req = fixRequest(id, action);
		if (busy.has(id) || !req) return;
		// #5082: as C-03, no chime with no TV, a dropped one, or over a song; say why instead of Couldn't save.
		const why =
			action === 'sound.test' &&
			playBlocked({
				offline: false,
				locked: false,
				tv: party.tv,
				tvLine: room?.checks.find((c) => c.id === 'tv')?.line,
				now: party.now
			});
		if (why) return void toast.info(why);
		busy.add(id);
		const change = settled(id);
		const res = await api.post<{ state?: CheckView['state'] }>(req.path, req.body ?? {});
		if (!res.ok) return void (busy.delete(id), failed(res));
		if (action === 'sound.heard' || res.data?.state === 'ready')
			toast.info(t.toast.check.ready(nameOf(id)), { durationMs: 2500 });
		await change();
		busy.delete(id);
		void focusRow(id);
	}

	async function onask(id: CheckId): Promise<void> {
		if (busy.has(id)) return;
		busy.add(id);
		const change = settled(id);
		const res = await api.post(`/api/room/checks/${id}/ask`, {});
		if (!res.ok) return void (busy.delete(id), failed(res));
		toast.info(t.toast.check.asked(t.box.adminWho(admin), admin));
		await change();
		busy.delete(id);
		void focusRow(id);
	}

	async function setSkipped(id: CheckId, hidden: boolean): Promise<boolean> {
		skip.set(id, hidden);
		const change = settled(id);
		const res = await api.put(`/api/room/checks/${id}/hidden`, { hidden });
		if (res.ok) await change();
		skip.delete(id);
		if (!res.ok) failed(res);
		return res.ok;
	}

	async function onhide(id: CheckId, scope: 'me' | 'room'): Promise<void> {
		if (scope === 'room') {
			if (!(await setSkipped(id, true))) return;
			toast.undo(t.toast.check.skipped, { kind: 'local', run: () => void setSkipped(id, false) });
		} else if (nightId && device.isHidden(nightId, id)) {
			device.showCheck(nightId, id);
		} else if (nightId) {
			const night = nightId;
			device.hideCheck(night, id);
			toast.undo(t.toast.check.hiddenMine, {
				kind: 'local',
				run: () => device.showCheck(night, id),
				offline: true
			});
		}
		void focusRow(id);
	}

	/** "N to fix": the first open problem, centred, with focus on its first button (H-03 §6, H-04 §6). */
	function toFirstFix(): void {
		const first = toFix(views)[0];
		const row = first && rowOf(first.id);
		if (!row) return;
		const reduce = device.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
		row.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
		firstControl(row)?.focus({ preventScroll: true });
	}
	// A fresh arrival before the party lands on the first problem, once the checks are in (the snapshot can come after
	// the page); Back and Forward keep the shell's title focus.
	let arrived = $state(false);
	afterNavigate(({ type }) => void (arrived = type !== 'popstate'));
	$effect(() => {
		if (!arrived || started || !views.length) return;
		arrived = false;
		void tick().then(() => requestAnimationFrame(toFirstFix));
	});

	const hideForRoom = (v: CheckView) => canHideForRoom(v.id, party.me);
</script>

{#if room && !started}
	<NextStep step={nextStep(views)} offline={offline} starting={starting} onstart={onstart} onfix={toFirstFix} />
{:else if room && fixCount > 0}
	<!-- With nothing to fix there is no next step: the section's "6 of 6" says it (lean rule 1). -->
	<div class="next" data-region="next-step">
		<button type="button" class="tofix" onclick={toFirstFix}>
			<Alert aria-hidden="true" />
			<strong class="txt">{t.room.next.toFix(fixCount)}</strong>
			<Back class="chev" aria-hidden="true" />
		</button>
	</div>
{/if}

<section class="checks" aria-labelledby="chkh" data-region="checks" bind:this={section}>
	<div class="lbl">
		<!-- R5-71: one (i) on the heading holds the gating rule. R5-73: in the split view the page's title already says
		  "Ready for tonight", so the heading's words are there for the section's name only. The h2 is InfoPop's label, so
		  the (i) sits beside the heading, not in its name. -->
		<div class="hd">
			<InfoPop
				heading="h2"
				label={t.room.checks.heading}
				labelId="chkh"
				about={t.room.checks.howLabel}
				text={t.room.checks.details}
			/>
		</div>
		<!-- R5-69: the count once nothing is left to fix; until then the "N to fix" button says it. -->
		<!-- Green only when every check is Ready; one skipped or hidden reads neutral (#5127). -->
		{#if room && fixCount === 0}<Tag
				variant={ready.length === views.length ? 'ok' : 'neutral'}
				label={t.room.checks.count(ready.length, views.length)}
			/>{/if}
	</div>
	{#if !room}
		<ul class="skel" role="list" aria-hidden="true">
			{#each { length: 6 }, i (i)}<li><Skeleton variant="cover" /></li>{/each}
		</ul>
	{:else}
		{#snippet list(checks: CheckView[])}
			<CheckList
				checks={checks}
				words={CHECK_WORDS}
				canHideForRoom={hideForRoom}
				offline={offline}
				onfix={(id, action) => void onfix(id, action)}
				onhide={(id, scope) => void onhide(id, scope)}
				onask={(id) => void onask(id)}
			/>
		{/snippet}
		{#if fold}
			{#if problems.length}<div class:grid={split}>{@render list(problems)}</div>{/if}
			<details class="okfold" data-region="ready-fold">
				<summary><Check aria-hidden="true" />{t.room.checks.readyFold(ready.length)}</summary>
				<div class:grid={split}>{@render list(ready)}</div>
			</details>
		{:else}
			<div class:grid={split}>{@render list(views)}</div>
		{/if}
	{/if}
</section>

<style>
	.next {
		display: grid;
		gap: var(--enc-space-xs);
	}
	/* The prototype's `.ctl-next.warn`: `md` between the icon, the text and the chevron. */
	.tofix {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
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
		color: var(--enc-color-text-secondary);
		transform: scaleX(-1);
	}
	.txt {
		min-width: 0;
	}
	.okfold summary :global(svg) {
		flex: none;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
		color: var(--enc-color-status-ok-fg);
	}
	/* The prototype's `section.grp`: no gap, so the "N ready" fold sits right under the list. */
	.checks {
		display: grid;
		min-width: 0;
	}
	/* The prototype's `.lbl`: the count at the line's end, `sm` from the heading either way and above the list. */
	.lbl {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		margin-block-end: var(--enc-space-sm);
	}
	/* Set as the h2 that held the (i) was, so the row lines up as before. */
	.hd {
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-tight);
	}
	/* The prototype draws this heading as an h3, which has no display tracking. */
	.hd :global(h2) {
		letter-spacing: normal;
	}
	.hd :global(h2:focus-visible) {
		outline: none;
	}
	/* The prototype's `.lbl` gap (`sm`) sits between its heading and the (i); with the heading hidden in the split view,
	   the (i) lines up with the column (#5091). */
	.hd :global(.dp-i) {
		margin-inline-start: calc(var(--enc-space-sm) + var(--enc-space-2xs));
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
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		color: var(--enc-color-text-secondary);
		cursor: pointer;
	}
	.grid :global(.chks) {
		grid-template-columns: repeat(auto-fill, minmax(calc(var(--enc-size-phone) * 0.85), 1fr));
		align-items: start;
	}
	/* R2-15: in the split view the left list's "N to fix" says it, so the party-on banner goes. */
	@container main (min-width: 55em) {
		.next:has(.tofix) {
			display: none;
		}
		/* R5-73: visually hidden, kept for the section's name; the (i) stays. */
		.hd :global(#chkh) {
			position: absolute;
			inline-size: 1px;
			block-size: 1px;
			overflow: hidden;
			clip-path: inset(50%);
			white-space: nowrap;
		}
		.hd :global(.dp-i) {
			margin-inline-start: 0;
		}
	}
</style>
