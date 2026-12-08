<!-- A-15 Sources (#2093): where songs and lyrics come from and whether they work now, as the workers report it
  (`GET /api/admin/sources`, read again on focus). Read-only: the settings are env vars each worker reads at start. -->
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
	import type { SourcesInfo } from '$lib/contract/admin-http';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { envRows, workerNames } from '$lib/admin/sources';
	import { agoText } from '$lib/admin/parts/ago';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import NeedsYouRow from '$lib/admin/parts/NeedsYouRow.svelte';
	import ErrorLine from '$lib/admin/parts/ErrorLine.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { Button } from '$lib/components/ui/button';

	const so = t.admin.sources;
	const here = '/admin/sources';
	const fixturesBuilt = typeof __ENCORE_FIXTURES__ !== 'undefined' && __ENCORE_FIXTURES__;
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });

	let info = $state<SourcesInfo | null>(null);
	let failed = $state(false);

	const fixture = () => fixturesBuilt && s.fixture;
	async function load() {
		if (fixture()) return;
		const res = await adminRequest<SourcesInfo>('/api/admin/sources', {}, lost, here);
		if (fixture()) return;
		failed = !res.ok;
		if (res.ok) info = res.data;
	}
	// A fixture box (D-32): the real core never saw its workers, so they answer as the prototype's do. The store turns
	// fixture after the first load, so this follows it. Compiled out of every other build, as A-08's is.
	$effect(() => {
		if (!fixture()) return;
		const list = s.workerList;
		void import('$lib/admin/fixtures').then(
			({ sourcesFixture }) => ((info = sourcesFixture(list, Date.now())), (failed = false))
		);
	});
	onMount(() => {
		void load();
		const again = () => void load();
		window.addEventListener('focus', again);
		return () => window.removeEventListener('focus', again);
	});

	// The workers the answer lists (every saved one), named from the store when it knows them.
	const workers = $derived(
		[...new Set(info?.env.flatMap((e) => Object.keys(e.perWorker)) ?? [])].map((id) => {
			const w = s.workers.get(id);
			return { id, name: w?.name ?? id, offline: w?.status === 'offline' };
		})
	);
	// Before the answer, and with no workers, each row reads "–".
	const EMPTY: SourcesInfo = {
		audio: [],
		checks: { youtube: { ok: false, by: [] }, lyrics: { ok: false, providers: [] } },
		env: []
	};
	const rows = $derived(envRows(info ?? EMPTY, workers));
	const yt = $derived(info?.checks.youtube);
	const lyrics = $derived(info?.checks.lyrics);
	const none = $derived(!!info && !yt?.ok && !yt?.warning && (yt?.by.length ?? 0) === 0);
</script>

<AdminPage title={so.title} back={{ href: resolve('/admin/more'), label: t.admin.more.title }}>
	<SettingsGroup title={so.audio.title} radiogroup={so.audio.title}>
		<SettingsRow
			label={so.audio.yt}
			control={{ kind: 'radio', checked: true, group: 'audio', onchange: async () => {} }}
		/>
	</SettingsGroup>

	{#if failed}
		<p role="alert">
			{so.loadFailed}{SEP}<Button variant="quiet" size="mini" onclick={() => void load()}>{so.retry}</Button>
		</p>
	{:else}
		<ul class="checks" aria-busy={!info}>
			{#if !info}
				<NeedsYouRow level="info" chip={so.checking} spinner title={so.yt.ok} line="" />
				<NeedsYouRow level="info" chip={so.checking} spinner title={so.lyrics.ok} line="" />
			{:else if none}
				<NeedsYouRow level="off" title={so.noWorker} line="" />
			{:else}
				{#if yt?.warning}
					{@const w = yt.warning}
					<NeedsYouRow level="no" title={so.yt.fail} line={so.yt.failLine(w.worker)}>
						{#snippet detail()}
							<ErrorLine id="yt-warning" text={w.line} />
							<p class="tail">{so.yt.failTail}</p>
						{/snippet}
					</NeedsYouRow>
				{:else}
					<!-- R5-111, P2: the check's history sits in a Details row under it, closed by default: the prototype's
					     compact `details.drow` in a check, not a settings row. Native <details>, so Enter and Space toggle it. -->
					<NeedsYouRow level={yt?.ok ? 'ok' : 'no'} title={yt?.ok ? so.yt.ok : so.yt.fail} line="">
						{#snippet actions()}
							<details class="drow">
								<summary><span>{so.yt.history}</span><Back class="chev" aria-hidden="true" /></summary>
								<div class="dp">
									<p>
										{so.yt.okLine(workerNames(yt?.by ?? [])) +
											(yt?.lastRefusalAt ? so.yt.refusal(agoText(yt.lastRefusalAt, Date.now())) : '')}
									</p>
								</div>
							</details>
						{/snippet}
					</NeedsYouRow>
				{/if}
				<NeedsYouRow
					level={lyrics?.ok ? 'ok' : 'warn'}
					title={lyrics?.ok ? so.lyrics.ok : so.lyrics.down}
					line={lyrics?.ok ? so.lyrics.okLine : so.lyrics.downLine}
				/>
			{/if}
		</ul>
	{/if}

	<SettingsGroup title={so.env.title}>
		{#each rows as row (row.label)}
			<div class="envr">
				<span class="tx">
					<b>{row.label}</b>
					<small>
						{#each row.keys as key, i (key)}{i ? ', ' : ''}<code>{key}</code>{/each}
					</small>
					{#each row.lines as line (line.id)}<small class="per">{line.text}</small>{/each}
				</span>
				<span class="val">{row.value}</span>
			</div>
		{/each}
	</SettingsGroup>
</AdminPage>

<style>
	.checks {
		display: grid;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: 0;
	}
	/* admin.css `details.drow`. */
	.drow {
		width: 100%;
		min-width: 0;
	}
	.drow > summary {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-xs);
		border-radius: var(--enc-radius-row);
		font-size: var(--enc-font-size-phone-small);
		font-weight: var(--enc-font-weight-semibold);
		list-style: none;
		cursor: pointer;
	}
	.drow > summary::-webkit-details-marker {
		display: none;
	}
	.drow > summary:hover {
		background: var(--enc-color-surface-raised);
	}
	.drow :global(.chev) {
		flex: none;
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		transform: scaleX(-1);
		transition: transform var(--enc-motion-duration-ui) var(--enc-motion-easing-out);
	}
	.drow[open] :global(.chev) {
		transform: rotate(-90deg);
	}
	.dp {
		padding: var(--enc-space-xs) var(--enc-space-md);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-sunken);
	}
	.dp p {
		margin: 0;
	}
	@media (prefers-reduced-motion: reduce) {
		.drow :global(.chev) {
			transition: none;
		}
	}
	:global(html[data-motion='reduce']) .drow :global(.chev) {
		transition: none;
	}
	.tail {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
	.envr {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--enc-space-md);
		min-height: var(--enc-size-row);
		padding: var(--enc-space-xs) var(--enc-space-base);
	}
	/* admin.css's border-box `.setr`: a row's divider is inside its 64 px, not added to it. */
	.envr + .envr {
		min-height: calc(var(--enc-size-row) - var(--enc-border-hairline));
	}
	.tx {
		display: grid;
		gap: var(--enc-space-3xs);
		min-width: 0;
	}
	.tx small {
		color: var(--enc-color-text-secondary);
		font-size: var(--enc-font-size-phone-small);
		line-height: 1.35;
		overflow-wrap: anywhere;
	}
	/* admin.css `code`: the mono face at the small size. */
	.tx code {
		font-family: var(--enc-font-family-mono);
		font-size: var(--enc-font-size-phone-small);
	}
	.val {
		flex: none;
		color: var(--enc-color-text-secondary);
	}
</style>
