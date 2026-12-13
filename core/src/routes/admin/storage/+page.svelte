<!-- A-13 Storage (#2091): how much room is left for new songs (the snapshot's `storage`, the phones' numbers), what is
  using it (`GET /api/admin/storage`), and one action, Clear space, behind a confirm with the server's own figures. -->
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
	import type { StorageInfo } from '$lib/contract/admin-http';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { bytesText, gbOf, meterPct, subText } from '$lib/admin/storage';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import Disk from '$lib/components/enc/icons/Disk.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { toast } from '$lib/components/enc/toast/toast';

	const st = t.admin.storage;
	const here = '/admin/storage';
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, here);

	let info = $state<StorageInfo | null>(null);
	let failed = $state(false);
	// The figures are this page's own read (#4991: the snapshot's are placeholders); the low flag follows the live space check.
	const live = $derived(s.storage);
	const low = $derived(live?.low ?? info?.low ?? false);
	// The warning stands on the live check alone, so a failed read doesn't hide it (#5283).
	const stopGb = $derived(info?.stopGb ?? live?.stopGb ?? 0);
	const box = $derived(info ? { ...info, low } : null);
	const pct = $derived(box ? meterPct(box) : null);
	const hidden = $derived(s.hidden.find((h) => h.checkId === 'space'));
	const preview = $derived(info?.clearPreview ?? null);
	const nothing = $derived(!preview || preview.bytes === 0);

	const fixturesBuilt = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	const fixture = () => fixturesBuilt && s.fixture;
	async function load() {
		failed = false;
		const res = await call<StorageInfo>('/api/admin/storage');
		if (fixture()) return;
		if (res.ok) info = res.data;
		else failed = true;
	}
	onMount(() => {
		void load();
		// ADM-SH-19: read again when the tab shows again.
		const seen = () => document.visibilityState === 'visible' && void load();
		document.addEventListener('visibilitychange', seen);
		return () => document.removeEventListener('visibilitychange', seen);
	});
	// A fixture box (D-32, as A-16's): the real core's disk isn't the prototype's, so its parts are theirs too.
	$effect(() => {
		const b = live;
		if (fixture() && b) void import('$lib/admin/fixtures').then(({ storageFixture }) => (info = storageFixture(b)));
	});

	let clearGroup = $state<HTMLElement>();
	/** Clear space: `409 stale` closes the confirm (Confirm's rule), so it reopens with the server's fresh figures. */
	async function clear() {
		const res = await call<{ clearedBytes: number; skipped: number }>('/api/admin/storage/clear', {
			method: 'POST',
			body: JSON.stringify({ expectBytes: preview?.bytes ?? 0 })
		});
		if (!res.ok) {
			if ('code' in res && res.code === 'stale' && info && res.detail) {
				const d = res.detail;
				info = { ...info, clearPreview: { gb: Number(d.gb), songs: Number(d.songs), bytes: Number(d.bytes) } };
				// After Confirm's own close has run (a macrotask), not before it.
				setTimeout(() => clearGroup?.querySelector<HTMLElement>('[aria-haspopup="dialog"]')?.click());
				throw Object.assign(new Error('stale'), { code: 'stale' });
			}
			toast.fail(st.failed, { durationMs: 6000 });
			throw new Error('failed');
		}
		const gb = gbOf(res.data.clearedBytes);
		toast.info(res.data.skipped ? st.partial(gb) : st.clear.done(gb), { durationMs: 4000 });
		await load();
	}
</script>

<AdminPage
	title={st.title}
	sub={box ? subText(box) : undefined}
	back={{ href: resolve('/admin/more'), label: t.admin.more.title }}
>
	{#if low}
		<div class="banner" role="status">
			<AlertIcon aria-hidden="true" />
			<div>
				<b>{st.low.title(stopGb)}</b>
				{#if hidden}<p><Tag variant="info" icon={Info} label={st.hiddenBy(hidden.byName, hidden.role)} /></p>{/if}
			</div>
		</div>
	{/if}

	<section class="card" aria-labelledby="su">
		<h2 id="su">{st.using}</h2>
		{#if pct !== null}
			<div class="meter" class:warn={box?.low} role="img" aria-label={st.meter(pct)}>
				<span style:width="{pct}%"></span>
			</div>
		{/if}
		{#if failed}
			<p role="alert">
				{st.loadFailed}{SEP}<Button variant="quiet" size="mini" onclick={() => void load()}>{st.retry}</Button>
			</p>
		{:else if !info}
			<ul class="list" aria-busy="true">
				{#each [0, 1, 2, 3] as i (i)}<li><Skeleton class="h-tap-min w-full" /></li>{/each}
			</ul>
		{:else}
			<ul class="list">
				{#each info.parts as part (part.id)}
					{@const p = st.part[part.id]}
					<li>
						<span class="tx"
							><b>{p.label}</b>{#if 'note' in p}<small>{p.note}</small>{/if}</span
						>
						<span class="end">
							<b>{bytesText(part.bytes)}</b>
							{#if part.keep}<Tag variant="info" label={st.tag.backup} />{/if}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<div bind:this={clearGroup}>
		<SettingsGroup title={st.clear.group}>
			<SettingsRow
				label={st.clear.row(preview ? preview.gb.toFixed(1) : '0.0')}
				helper={st.clear.help}
				icon={Disk}
				disabledReason={s.offReason ?? (failed ? st.loadFailed : info && nothing ? st.nothing : undefined)}
				disabled={!info}
				control={{
					kind: 'destructive',
					plain: true,
					confirm: {
						title: st.clear.confirmTitle(preview ? preview.gb.toFixed(1) : '0.0'),
						body: st.clear.confirmBody(preview?.songs ?? 0),
						confirmLabel: st.clear.yes,
						loadingLabel: st.clear.clearing,
						danger: true,
						onconfirm: clear
					}
				}}
			/>
			<SettingsRow
				label={st.cap.label}
				control={{ kind: 'info', value: box?.capGb != null ? st.cap.value(box.capGb) : st.cap.none }}
			>
				{#snippet helperLine()}{st.cap.help} <code class="env">ENCORE_MEDIA_MAX_GB</code>{/snippet}
			</SettingsRow>
		</SettingsGroup>
	</div>
</AdminPage>

<style>
	.env {
		font-family: var(--enc-font-family-mono);
	}
	/* The prototype's `.card`: its small sign-face heading, the meter, then the parts as a `.list` card of `.item`s. */
	.card {
		display: grid;
		gap: var(--enc-space-md);
		min-width: 0;
		padding: var(--enc-space-base);
		border-radius: var(--enc-radius-md);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.card h2 {
		margin: 0;
		color: var(--enc-color-text-secondary);
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		letter-spacing: var(--enc-font-tracking-display);
		line-height: var(--enc-font-line-height-tight);
	}
	.meter {
		block-size: var(--enc-space-sm);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		background: var(--enc-color-surface-sunken);
		overflow: hidden;
	}
	.meter span {
		display: block;
		block-size: 100%;
		background: var(--enc-color-accent-add);
	}
	.meter.warn span {
		background: var(--enc-color-status-warn-fg);
	}
	.list {
		display: grid;
		min-width: 0;
		margin: 0;
		padding: 0;
		overflow: hidden;
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-md);
		list-style: none;
	}
	.list[aria-busy] {
		gap: var(--enc-space-xs);
		padding: var(--enc-space-sm) var(--enc-space-base);
		border: 0;
	}
	.list li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-md);
		min-width: 0;
		min-height: var(--enc-size-row);
		padding: var(--enc-space-sm) var(--enc-space-base);
	}
	.list li + li {
		border-block-start: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	.tx {
		display: grid;
		flex: 1 1 calc(var(--enc-size-tile) * 1.4);
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	.tx small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
	}
	.end {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs);
		margin-left: auto;
		font-variant-numeric: tabular-nums;
	}
	/* The prototype's `.banner.no`: too narrow for its text beside the icon (320 at 130 %), the text
	   wraps under it, full width. */
	.banner {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-sm) var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-status-error-plate);
		border: var(--enc-border-line) solid var(--enc-color-status-error-fg);
	}
	/* Its own icon, not the hidden-by tag's, which the tag sizes and colours. */
	.banner > :global(svg) {
		flex: none;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
		margin-top: var(--enc-space-3xs);
		color: var(--enc-color-status-error-fg);
	}
	.banner > div {
		display: grid;
		flex: 1 1 calc(var(--enc-size-tile) * 1.3);
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	/* The hidden-by tag wraps rather than widening the page at 320 and 130 % (00-shell §2.2: no sideways scroll). */
	.banner :global(.tag) {
		white-space: normal;
	}
	.banner b {
		color: var(--enc-color-status-error-text);
	}
	.banner p {
		max-width: var(--enc-size-measure);
		margin: 0;
	}
</style>
