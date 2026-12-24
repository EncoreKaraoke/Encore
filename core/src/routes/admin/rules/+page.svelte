<!-- A-16 Song-making rules (#2094): Processing at once (songs one singer can have being made), the most phones in one party (D-18),
  better copies later (the profile's `stems.autoUpgrade`, shared with A-09) and re-making old songs in bulk. Each change
  saves on its own (C-SET-01) through `PUT /api/admin/rules`; the bulk re-make asks first with the server's count. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { t } from '$lib/copy/en-admin';
	import { SEP } from '$lib/copy/sep';
	import type { RemakeBulkAnswer } from '$lib/contract';
	import type { RemakeGroup, Rules } from '$lib/contract/admin-http';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { bulkRow, canTakeRemakes } from '$lib/admin/rules';
	import { NO_LIMIT_STEP, boxFromStep, boxSteps } from '$lib/settings-limits';
	import { showCode } from '$lib/components/enc/qr/qr';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Settings from '$lib/components/enc/icons/Settings.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { toast } from '$lib/components/enc/toast/toast';

	const r = t.admin.rules;
	const here = '/admin/rules';
	const fixturesBuilt = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, here);

	let rules = $state<Rules | null>(null);
	let failed = $state(false);
	/** `null` until the preview answers; `'failed'` when it didn't. */
	let groups = $state<RemakeGroup[] | null | 'failed'>(null);

	const fixture = () => fixturesBuilt && s.fixture;
	async function loadPreview() {
		const res = await call<RemakeGroup[]>('/api/admin/library/remake-bulk/preview');
		if (!fixture()) groups = res.ok ? res.data : 'failed';
		return res.ok ? res.data : null;
	}
	async function load() {
		failed = false;
		const [res] = await Promise.all([call<Rules>('/api/admin/rules'), loadPreview()]);
		if (res.ok) rules = res.data;
		else failed = true;
	}
	onMount(() => void load());
	// A fixture box (D-32): its library is the prototype's, so the old songs are its too. Compiled out of other builds.
	$effect(() => {
		if (fixture()) void import('$lib/admin/fixtures').then(({ remakeFixture }) => (groups = remakeFixture()));
	});

	/** A plain save toasts nothing: the row's own Saved says it. Only a toast that adds to it (the phone cap's number)
	 *  is passed. */
	async function put(patch: Partial<Pick<Rules, 'perSinger' | 'maxPhones' | 'upgrade'>>, said?: string) {
		const res = await call<Rules>('/api/admin/rules', { method: 'PUT', body: JSON.stringify(patch) });
		if (!res.ok) {
			toast.fail(r.failed, { durationMs: 6000 });
			throw new Error('failed');
		}
		rules = res.data;
		if (said) toast.info(said, { durationMs: 3000 });
	}

	const room = $derived(s.room);
	const cap = $derived(rules?.maxPhones ?? 0);
	const nowLine = $derived(room && cap > 0 ? r.rooms.now(room.here, room.cap, showCode(room.code)) : '');
	const over = $derived(!!room && room.cap > 0 && room.here > room.cap);
	const bulk = $derived(groups === 'failed' ? bulkRow(null) : groups === null ? null : bulkRow(groups));
	const canTake = $derived(canTakeRemakes(s.workerList, s.blocked));

	// Exactly what the confirm counted: the row is off until the count is known, so there is no second preview here.
	async function remake() {
		const res = await call<RemakeBulkAnswer>('/api/admin/library/remake-bulk', {
			method: 'POST',
			body: JSON.stringify({ stemsModel: bulk?.stemsModel ?? null })
		});
		if (!res.ok) {
			toast.fail(r.failed, { durationMs: 6000 });
			throw new Error('failed');
		}
		toast.info(r.bulk.done(res.data.queued), { durationMs: 4000 });
		await loadPreview();
	}
</script>

<AdminPage title={r.title} back={{ href: resolve('/admin/more'), label: t.admin.more.title }}>
	{#if failed}
		<p role="alert">
			{r.loadFailed}{SEP}<Button variant="quiet" size="mini" onclick={() => void load()}>{r.retry}</Button>
		</p>
	{:else if !rules}
		<div class="load" aria-busy="true">
			{#each [0, 1, 2, 3] as i (i)}<Skeleton class="h-row w-full" />{/each}
		</div>
	{:else}
		{@const rl = rules}
		{@const steps = boxSteps(rl.perSinger, rl.floor)}
		{@const held =
			steps.value > steps.min ? undefined : rl.floor === null ? r.picking.heldOpen : r.picking.atLeast(steps.min)}
		<SettingsGroup title={r.picking.title}>
			<!-- NG-073: 1 to 20, then No limit; NG-071 (5): never below the room's Songs in queue. -->
			<SettingsRow
				label={r.picking.label}
				helper={held ?? r.picking.help}
				disabledReason={s.offReason}
				control={{
					kind: 'stepper',
					...steps,
					format: (n) => (n === NO_LIMIT_STEP ? r.picking.noLimit : String(n)),
					decLabel: r.fewer,
					incLabel: r.more,
					...(held ? { minReason: held } : {}),
					onchange: (v) => put({ perSinger: boxFromStep(v) })
				}}
			/>
		</SettingsGroup>

		<SettingsGroup title={r.rooms.title}>
			{#if rl.maxPhonesFromEnv}
				<!-- C-SET-04 cuts a value past 20 characters, so the env line is the helper and the value the number. -->
				<!-- DL-BLD-313: the env name in mono, as A-13's cap row draws it. -->
				<SettingsRow
					label={r.rooms.label}
					badge={over ? r.overCap : undefined}
					badgeVariant="warn"
					control={{ kind: 'info', value: rl.maxPhones > 0 ? String(rl.maxPhones) : r.picking.noLimit }}
				>
					{#snippet helperLine()}{#if rl.maxPhones > 0}{r.rooms.env}
							<code class="env">ENCORE_MAX_PHONES</code>{#if nowLine}{SEP}{nowLine}{/if}{:else}{r.rooms
								.envNoLimit}{/if}{/snippet}
				</SettingsRow>
			{:else}
				<SettingsRow
					label={r.rooms.label}
					helper={nowLine || undefined}
					badge={over ? r.overCap : undefined}
					badgeVariant="warn"
					disabledReason={s.offReason}
					control={{
						kind: 'stepper',
						value: rl.maxPhones,
						min: 0,
						max: 40,
						gap: [0, 4],
						format: (n) => (n === 0 ? r.picking.noLimit : String(n)),
						decLabel: r.fewer,
						incLabel: r.more,
						onchange: (v) => put({ maxPhones: v }, v === 0 ? r.toast.noCap : r.toast.cap(v))
					}}
				/>
			{/if}
		</SettingsGroup>

		<SettingsGroup title={r.better.title}>
			<SettingsRow
				label={r.better.label}
				icon={Star}
				disabledReason={s.offReason}
				control={{ kind: 'toggle', checked: rl.upgrade, onchange: (v) => put({ upgrade: v }) }}
			/>
			<SettingsRow
				label={r.better.which}
				icon={Settings}
				control={{ kind: 'navigate', href: resolve('/admin/profile'), value: rl.upgradeModel.label }}
			/>
		</SettingsGroup>

		<SettingsGroup title={r.bulk.title}>
			{#if !bulk}
				<div class="sk"><Skeleton class="h-tap w-full" /></div>
			{:else}
				<SettingsRow
					label={bulk.label}
					icon={Restart}
					disabledReason={s.offReason ??
						(bulk.count === null ? r.loadFailed : bulk.count === 0 ? r.bulkNone : undefined)}
					control={{
						kind: 'destructive',
						confirm: {
							title: r.bulk.confirmTitle(bulk.count ?? 0),
							body: r.bulk.confirmBody,
							bullets: bulk.models,
							footnote: canTake ? undefined : r.bulkHeld,
							confirmLabel: r.bulk.yes(bulk.count ?? 0),
							danger: false,
							onconfirm: remake
						}
					}}
				/>
			{/if}
		</SettingsGroup>
	{/if}
</AdminPage>

<style>
	.env {
		font-family: var(--enc-font-family-mono);
	}
	.load {
		display: grid;
		gap: var(--enc-space-md);
	}
	.sk {
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
</style>
