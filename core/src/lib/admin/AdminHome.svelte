<!-- A-06 Admin home (#2081): "is the box OK?" in one screen. Needs you (each with its fix), Making right now and The
  box; on a phone At a glance first; on first run the box's four setup steps. It reads the AdminStore and keeps no
  copy: Hide, Show and Mark as seen show at once over it until the channel's next delta (AR-22), and on a fixture box,
  which the real core never saw, they stay local. -->
<script lang="ts">
	import { onMount, untrack, type Snippet } from 'svelte';
	import { goto, pushState } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import type { AdminSnapshot } from '$lib/contract/state';
	import type { Metrics, NeedsYouSeenAnswer } from '$lib/contract/admin-http';
	import { SEEN_UNDO_MS } from '$lib/contract';
	import { adminRequest } from './api';
	import { adminStore as s } from './store.svelte';
	import { firstRun, glance, hiddenFor, hiddenTag, needsRows, showsFirstRun, type NeedsRow } from './home';
	import { inputOf, pulse, queueLine } from './pulse';
	import { workersSummary } from './workers';
	import { clockOf } from './worker';
	import { dur } from './format';
	import AdminPage from './parts/AdminPage.svelte';
	import CommandBlock from './parts/CommandBlock.svelte';
	import NeedsYouRow from './parts/NeedsYouRow.svelte';
	import StatusChip from './parts/StatusChip.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SongArt from '$lib/components/enc/song-card/SongArt.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Key from '$lib/components/enc/icons/Key.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import Server from '$lib/components/enc/icons/Server.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { toast } from '$lib/components/enc/toast/toast';

	const h = t.admin.home;
	// ADM-SH-23, DL-BLD-301: Undo lives in a 5 s toast, except Mark as seen's, which lasts the window the server
	// answers (`undoMs`), since only inside it will the server take the mark back.
	const UNDO_MS = 5_000;
	type CheckId = 'make' | 'space' | 'join';
	type Hidden = AdminSnapshot['hidden'][number];

	/** An admin page with no route of its own yet goes through the gated catch-all; one with a route resolves the same. */
	const at = (href: string) => resolve('/admin/[...rest]', { rest: href.replace(/^\/admin\/?/, '') });
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, '/admin');

	const p = $derived(pulse(inputOf(s)));
	const g = $derived(glance(p, s.blocked, s.queue));
	const first = $derived(s.ready && showsFirstRun(s.workerList, s.box?.songsMade ?? true));
	const steps = $derived(firstRun(s.workerList));
	// Nothing until the box is known: an empty store would read "0 workers" (#4893).
	const summary = $derived(s.ready ? workersSummary(s.workerList, s.queue) : undefined);

	// Hide, Show and Mark as seen show at once (AR-22); the channel's next write to the store is the truth again.
	let hideOver = $state<Partial<Record<CheckId, Hidden | null>>>({});
	let seenOver = $state<Record<string, boolean>>({});
	$effect(() => {
		void s.hidden;
		if (!untrack(() => s.fixture)) untrack(() => (hideOver = {}));
	});
	$effect(() => {
		void s.needsYou;
		if (!untrack(() => s.fixture)) untrack(() => (seenOver = {}));
	});
	const hidden = $derived.by(() => {
		const kept = s.hidden.filter((x) => !(x.checkId in hideOver));
		const over = Object.values(hideOver).filter((x): x is Hidden => Boolean(x));
		return [...kept, ...over];
	});
	// "Last seen {ago}" and an ask's "{Ago}" move on each minute (#4992), not only when the box first arrives.
	let tick = $state(Date.now());
	$effect(() => {
		const id = setInterval(() => (tick = Date.now()), 60_000);
		return () => clearInterval(id);
	});
	const now = $derived(s.ready ? Math.max(tick, Date.now()) : 0);
	const rows = $derived(
		needsRows({
			needsYou: s.needsYou.map((i) => (i.id in seenOver ? { ...i, seen: seenOver[i.id] } : i)),
			workers: s.workerList,
			storage: s.storage,
			openReports: s.openReports,
			now,
			firstRun: first
		})
	);
	const jobs = $derived([...s.queue.running, ...s.queue.waiting]);

	// ADM-SH-23: an Undo that failed says so (#5287).
	const failed = (undo = false) => toast.fail(undo ? t.admin.common.undoFailed : h.toast.failed, { durationMs: 4000 });

	async function put(checkId: CheckId, body: object) {
		if (s.fixture) return { ok: true as const, data: {} as { restore?: object } };
		return call<{ restore?: object }>(`/api/admin/box-warnings/${checkId}/hidden`, {
			method: 'PUT',
			body: JSON.stringify(body)
		});
	}

	async function hide(checkId: CheckId) {
		const mine: Hidden = {
			checkId,
			by: { singerId: '' },
			byName: s.box?.adminName ?? '',
			role: 'admin',
			at: new Date().toISOString()
		};
		hideOver = { ...hideOver, [checkId]: mine };
		const res = await put(checkId, { hidden: true });
		if (!res.ok) {
			hideOver = { ...hideOver, [checkId]: null };
			return failed();
		}
		toast.action(h.toast.hidden, {
			durationMs: UNDO_MS,
			label: t.admin.library.undo,
			onaction: () => void show(checkId, false)
		});
	}

	async function show(checkId: CheckId, undoable = true) {
		const was = hidden.find((x) => x.checkId === checkId) ?? null;
		hideOver = { ...hideOver, [checkId]: null };
		const res = await put(checkId, { hidden: false });
		if (!res.ok) {
			hideOver = { ...hideOver, [checkId]: was };
			return failed(!undoable);
		}
		if (!undoable || !was) return;
		// D-46: the server's signed `restore` puts back who hid it and when, so the host's name stays the host's.
		const restore = res.data.restore;
		toast.action(h.toast.shown, {
			durationMs: UNDO_MS,
			label: t.admin.library.undo,
			onaction: async () => {
				hideOver = { ...hideOver, [checkId]: was };
				const back = await put(checkId, restore ? { hidden: true, restore } : { hidden: true });
				if (!back.ok) {
					hideOver = { ...hideOver, [checkId]: null };
					failed(true);
				}
			}
		});
	}

	async function seen(id: string, on = true) {
		seenOver = { ...seenOver, [id]: on };
		const res = s.fixture
			? { ok: true as const, data: { undoMs: SEEN_UNDO_MS } }
			: await call<NeedsYouSeenAnswer>(`/api/admin/needs-you/${encodeURIComponent(id)}/seen`, {
					method: on ? 'POST' : 'DELETE'
				});
		if (!res.ok) {
			seenOver = { ...seenOver, [id]: !on };
			return failed(!on);
		}
		if (on)
			toast.action(h.toast.seen, {
				durationMs: res.data.undoMs,
				label: t.admin.library.undo,
				onaction: () => void seen(id, false)
			});
	}

	// D-16: the two numbers The box reads from metrics, fetched on load, every 60 s while the page is visible, and when
	// it shows again (ADM-SH-19).
	let metrics = $state<Metrics['overview'] | null>(null);
	let metricsFailed = $state(false);
	async function loadMetrics() {
		const res = await call<Metrics>('/api/admin/metrics?days=7');
		metricsFailed = !res.ok;
		if (res.ok) metrics = res.data.overview;
	}
	onMount(() => {
		void loadMetrics();
		const reread = () => document.visibilityState === 'visible' && void loadMetrics();
		const timer = setInterval(reread, 60_000);
		document.addEventListener('visibilitychange', reread);
		return () => (clearInterval(timer), document.removeEventListener('visibilitychange', reread));
	});

	const openDrawer = (e: MouseEvent) => {
		e.preventDefault();
		pushState('', { ...page.state, sheet: 'box' });
	};

	const hideable = (r: NeedsRow) => Boolean(r.checkId && s.room);
	const freeGb = $derived(s.storage?.freeGb != null ? s.storage.freeGb.toFixed(1) : '');
	const hostLine = $derived(!s.room ? h.box.noRoom : s.room.host ? (s.room.hostName ?? h.box.noHost) : h.box.noHost);
</script>

<AdminPage title={h.title} sub={first ? undefined : summary} subWide>
	{#if s.ready}
		{#if first}
			<section class="card first" aria-labelledby="a06-first">
				<header>
					<h2 id="a06-first">{h.first.title}</h2>
					<Tag variant="info" label={h.first.tag(steps.done)} />
				</header>
				<ol class="checks">
					{@render step(
						steps.connected ? 'ok' : 'no',
						steps.connected ? h.first.state.done : h.first.state.todo,
						h.first.s1.title,
						'',
						s1,
						!steps.connected
					)}
					{@render step('off', h.first.state.optional, h.first.s2.title, h.first.s2.line, s2)}
					{@render step(
						steps.tested ? 'ok' : steps.connected ? 'no' : 'off',
						steps.tested ? h.first.state.done : steps.connected ? h.first.state.todo : h.first.state.after,
						h.first.s3.title,
						h.first.s3.line,
						s3
					)}
					{@render step('no', h.first.state.todo, h.first.s4.title, h.first.s4.line(s.box?.joinUrl || null), s4)}
				</ol>
				<p class="note">{h.first.note}</p>
			</section>
		{:else}
			<div class="glance">
				<!-- The prototype's glance rows say their status as the helper line (`.setr .tx > .status`), not at the end. -->
				<SettingsGroup title={h.glance.title} level={2}>
					<SettingsRow
						icon={Server}
						label={h.glance.workers}
						control={{ kind: 'navigate', href: at('/admin/workers') }}
					>
						{#snippet helperLine()}<StatusChip kind={g.workers.level} text={g.workers.text} />{/snippet}
					</SettingsRow>
					<SettingsRow
						icon={Queue}
						label={h.glance.making}
						control={{ kind: 'navigate', href: `${page.url.pathname}${page.url.search}`, onnavigate: openDrawer }}
					>
						{#snippet helperLine()}<StatusChip kind={g.making.level} text={g.making.text} />{/snippet}
					</SettingsRow>
					<SettingsRow
						icon={Alert}
						label={h.glance.failed}
						control={{ kind: 'navigate', href: `${at('/admin/metrics')}#fails` }}
					>
						{#snippet helperLine()}<StatusChip kind={g.failed.level} text={g.failed.text} />{/snippet}
					</SettingsRow>
					<SettingsRow icon={Key} label={h.glance.key} control={{ kind: 'navigate', href: at('/admin/access') }} />
				</SettingsGroup>
			</div>
		{/if}

		<!-- #4082: on a first run with nothing else to say, no Needs you: First run's step 1 has the missing worker. -->
		{#if !first || rows.length}
			<section class="sect" aria-labelledby="a06-needs">
				<h2 id="a06-needs">{h.needs.title}</h2>
				<ul class="checks">
					{#each rows as r (r.id)}
						{@const hid = hiddenFor(hidden, r.checkId)}
						{#snippet hidTag()}<StatusChip kind="info" text={hiddenTag(hid!)} />{/snippet}
						<!-- Only a hidden row has a tag: an empty one would add a gap to the row's text. -->
						<NeedsYouRow level={r.level} title={r.title} line={r.line} tag={hid ? hidTag : undefined}>
							{#snippet actions()}
								{#each r.fixes as f (f.label)}
									{#if f.kind === 'link'}
										<Button variant="secondary" size="mini" href={at(f.href)}>{f.label}</Button>
									{:else}
										<Button variant="quiet" size="mini" onclick={() => seen(r.id)} {...s.mutating()}>{f.label}</Button>
									{/if}
								{/each}
								{#if hideable(r) && r.checkId}
									{@const id = r.checkId}
									{#if hid}
										<Button variant="quiet" size="mini" onclick={() => show(id)} {...s.mutating()}>{h.unhide}</Button>
									{:else}
										<Button variant="quiet" size="mini" onclick={() => hide(id)} {...s.mutating()}>{h.hide}</Button>
									{/if}
								{/if}
							{/snippet}
						</NeedsYouRow>
					{:else}
						<NeedsYouRow level="ok" title={h.needs.allGood.title} line="" />
					{/each}
				</ul>
			</section>
		{/if}

		{#if !first}
			<!-- R5-97: the section shows only when something is hidden. -->
			{#if hidden.length}
				<section class="sect" aria-labelledby="a06-hidden">
					<h2 id="a06-hidden">{h.hidden.title}</h2>
					<ul class="list hid">
						{#each hidden as x (x.checkId)}
							<li class="item">
								<Info class="si" aria-hidden="true" />
								<span class="tx">
									<b>{h.check[x.checkId]}</b>
									<small>{h.hidden.row(x.byName || h.needs.someone, t.admin.role[x.role], clockOf(x.at))}</small>
								</span>
								<Button variant="secondary" size="mini" onclick={() => show(x.checkId)} {...s.mutating()}
									>{h.hidden.again}</Button
								>
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			<div class="grid2">
				<section class="sect" aria-labelledby="a06-now">
					<header>
						<h2 id="a06-now">{h.making.title}</h2>
						<a class="lnk" href={at('/admin/metrics')}>{h.making.all}</a>
					</header>
					{#if jobs.length}
						<ul class="list">
							{#each jobs as j (j.jobId)}
								{@const line = queueLine(j, s.workerList, s.blocked, now || undefined)}
								<li>
									<a class="item job" href={at(`/admin/metrics/${encodeURIComponent(j.mediaId)}`)}>
										<SongArt song={{ id: j.mediaId, signColour: j.signColour }} size="row" />
										<span class="tx">
											<b>{j.title}</b>
											<small>{h.making.line(h.making.job[j.kind], line.sub)}</small>
											<small>{j.forName ? t.admin.queue.forName(j.forName) : t.admin.queue.nobody}</small>
										</span>
										<!-- R5-98: the section title says it's running; Waiting, On hold and Finishing keep their chip. -->
										{#if !(line.running && line.chip.kind === 'info')}<StatusChip
												kind={line.chip.kind}
												text={line.chip.text}
											/>{/if}
									</a>
								</li>
							{/each}
						</ul>
					{:else}
						<p class="card"><StatusChip kind="ok" text={h.making.none} /></p>
					{/if}
				</section>

				<section class="sect" aria-labelledby="a06-box">
					<h2 id="a06-box">{h.box.title}</h2>
					<div class="card">
						<dl class="facts">
							{#if metricsFailed}
								<div class="wide">
									<dt>{h.box.both}</dt>
									<dd>
										{h.box.loadError}
										<button type="button" class="lnk" onclick={() => void loadMetrics()}>{h.box.retry}</button>
									</dd>
								</div>
							{:else}
								<div>
									<dt>{h.box.made}</dt>
									<dd>
										{#if metrics}{metrics.madeWeek}{:else}<Skeleton class="sk" />{/if}
									</dd>
								</div>
								<div>
									<dt>{h.box.typical}</dt>
									<dd>
										{#if metrics}{metrics.madeWeek ? dur(metrics.p50ReadySec) : dur(null)}{:else}<Skeleton
												class="sk"
											/>{/if}
									</dd>
								</div>
							{/if}
							<div>
								<dt>{h.box.room}</dt>
								<dd>{freeGb ? h.box.left(freeGb) : dur(null)}</dd>
							</div>
							<div>
								<dt>{h.box.host}</dt>
								<dd>{hostLine}</dd>
							</div>
							<div>
								<dt>{h.box.version}</dt>
								<dd>{s.box?.version ?? ''}</dd>
							</div>
						</dl>
					</div>
				</section>
			</div>
		{/if}
	{/if}
</AdminPage>

{#snippet step(kind: 'ok' | 'no' | 'off', word: string, title: string, line: string, fix: Snippet, cmd = false)}
	<li class="step" data-kind={kind}>
		<!-- admin.js `.ck.ask .stt`: a step that waits (optional, after step 1) is the warn plate with a clock. -->
		<Tag
			variant={kind === 'off' ? 'warn' : kind}
			icon={kind === 'ok' ? Check : kind === 'off' ? Clock : Alert}
			label={word}
		/>
		<div class="bd">
			<strong>{title}</strong>
			{#if line}<p>{line}</p>{/if}
			{#if cmd}<CommandBlock id="a06-cmd" text={t.admin.workers.empty.cmd} />{/if}
		</div>
		<div class="fx">{@render fix()}</div>
	</li>
{/snippet}
{#snippet s1()}<Button variant="secondary" size="mini" href={at('/admin/workers')}>{h.first.s1.fix}</Button>{/snippet}
{#snippet s2()}<Button variant="secondary" size="mini" href={at('/admin/profile')}>{h.first.s2.fix}</Button>{/snippet}
{#snippet s3()}{#if steps.testable}<Button
			variant="secondary"
			size="mini"
			href={`${at(`/admin/workers/${encodeURIComponent(steps.testable)}`)}?test`}>{h.first.s3.fix}</Button
		>{:else}<Button variant="secondary" size="mini" disabled disabledReason={h.first.testOff}>{h.first.s3.fix}</Button
		>{/if}{/snippet}
{#snippet s4()}<Button variant="secondary" size="mini" href={at('/admin/network')}>{h.first.s4.fix}</Button>{/snippet}

<style>
	/* The prototype's section labels (admin.css h2): condensed, bold, secondary, inset by 3xs. */
	h2 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-tight);
		letter-spacing: var(--enc-font-tracking-display);
		color: var(--enc-color-text-secondary);
	}
	.sect {
		display: grid;
		gap: var(--enc-space-sm);
		min-width: 0;
	}
	.sect > h2,
	.sect > header {
		padding-inline: var(--enc-space-3xs);
	}
	.sect > header,
	.first > header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
	}
	.sect > header h2,
	.first > header h2 {
		margin-inline-end: auto;
	}
	.checks {
		display: grid;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.card {
		margin: 0;
		padding: var(--enc-space-base);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		min-width: 0;
	}
	.first {
		display: grid;
		gap: var(--enc-space-md);
	}
	/* DL-BLD-84: the state column is as wide as the widest state word's chip ("After step 1"), so the titles line up. */
	.step {
		display: grid;
		grid-template-columns: minmax(6.7em, auto) minmax(0, 1fr);
		gap: var(--enc-space-3xs) var(--enc-space-md);
		align-items: start;
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
	}
	.step[data-kind='no'] {
		border-color: var(--enc-color-status-error-fg);
	}
	.step[data-kind='off'] {
		border-style: dashed;
		border-color: var(--enc-color-status-warn-fg);
	}
	.step .bd {
		display: grid;
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	/* Admin paragraphs keep to a reading measure (admin.css `p`). */
	.step p,
	.first > .note {
		margin: 0;
		max-width: var(--enc-size-measure);
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	/* `.ck .stt`: the state word in the sign face, black. */
	.step > :global(.tag) {
		justify-self: start;
		gap: var(--enc-space-2xs);
		padding: var(--enc-space-3xs) var(--enc-space-sm);
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-black);
	}
	.step .fx {
		grid-column: 2;
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-2xs);
		margin-top: var(--enc-space-2xs);
	}
	/* A-06 §3: Making right now and The box side by side only when the pane holds two phone columns (admin.css .grid2). */
	.grid2 {
		display: grid;
		gap: var(--enc-space-xl);
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-phone) * 1.05)), 1fr));
		align-items: start;
	}
	.list {
		display: grid;
		margin: 0;
		padding: 0;
		list-style: none;
		background: var(--enc-color-surface-base);
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		overflow: hidden;
		min-width: 0;
	}
	.list > li + li {
		border-top: var(--enc-border-line) solid var(--enc-color-border-subtle);
	}
	.item {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-md);
		padding: var(--enc-space-sm) var(--enc-space-base);
		min-block-size: var(--enc-size-row);
		color: var(--enc-color-text-primary);
		text-decoration: none;
		min-width: 0;
	}
	a.item:hover {
		background: var(--enc-color-surface-raised);
	}
	.item :global(.si) {
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
		flex: none;
		color: var(--enc-color-text-secondary);
	}
	.item .tx {
		flex: 1 1 calc(var(--enc-size-tile) * 1.4);
		display: grid;
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	/* The state is a Tag plate (00-shell §6), a little wider than the prototype's plain status, so the words yield
	   that much and it stays at the row's end beside two phone columns. */
	.job .tx {
		flex-basis: calc(var(--enc-size-tile) * 1.3);
	}
	.item .tx b {
		font-weight: var(--enc-font-weight-bold);
		overflow-wrap: anywhere;
	}
	/* Hidden on phones is the prototype's `.setcard` of `.setr` rows (admin.js `hiddenSect`), not a list of items:
	   hairlines, xs padding, a full-size icon, the semibold name and its 1.35 helper. */
	.hid {
		border-width: var(--enc-border-hairline);
	}
	.hid > li + li {
		border-top-width: var(--enc-border-hairline);
	}
	.hid > .item {
		gap: var(--enc-space-2xs) var(--enc-space-md);
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
	.hid > .item :global(.si) {
		inline-size: var(--enc-size-icon);
		block-size: var(--enc-size-icon);
	}
	.hid .tx b {
		font-weight: var(--enc-font-weight-semibold);
	}
	.hid .tx small {
		line-height: var(--enc-font-line-height-hint);
	}
	.item .tx small {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
		overflow-wrap: anywhere;
	}
	.lnk {
		display: inline-flex;
		align-items: center;
		min-block-size: var(--enc-size-tap-min);
		min-inline-size: var(--enc-size-tap-min);
		appearance: none;
		border: 0;
		background: none;
		padding: 0;
		font: inherit;
		color: var(--enc-color-accent-add);
		text-decoration: underline;
		text-underline-offset: 0.2em;
		cursor: pointer;
	}
	.facts {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, calc(var(--enc-size-tile) * 0.95)), 1fr));
		gap: var(--enc-space-md) var(--enc-space-xl);
		margin: 0;
	}
	.facts div {
		min-width: 0;
	}
	.facts .wide {
		grid-column: 1 / -1;
	}
	.facts dt {
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.facts dd {
		margin: 0;
		font-weight: var(--enc-font-weight-bold);
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
	}
	.facts :global(.sk) {
		block-size: 1lh;
		inline-size: calc(var(--enc-size-tile) * 0.5);
	}
	/* The laptop has the nav and the sub line, so no At a glance there (A-06 §3). */
	@media (width >= 60em) {
		.glance {
			display: none;
		}
	}
	@media (width <= 30em) {
		.step {
			grid-template-columns: minmax(0, 1fr);
		}
		.step .fx {
			grid-column: 1;
		}
	}
</style>
