<!-- A-25 TV extras (#2144): one switch per listed extra, every one off until the admin turns it on (D-48). Turning one on
  asks first and waits for the box (ADM-SH-20); off is the safe way and saves at once (C-SET-01). A TV that can't keep
  its frames turns one off by itself, and the row says so with a plate and Turn it back on. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { onMount, untrack } from 'svelte';
	import { t } from '$lib/copy/en-admin';
	import { SEP } from '$lib/copy/sep';
	import type { TvExtraKey, TvExtraState, TvExtrasAdmin } from '$lib/contract';
	import { adminRequest } from '$lib/admin/api';
	import { adminStore as s } from '$lib/admin/store.svelte';
	import { extraRows, type ExtraRow } from '$lib/admin/tv-extras';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import ConfirmSheet from '$lib/components/enc/sheet/Confirm.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import InfoIcon from '$lib/components/enc/icons/Info.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { useDelayed } from '$lib/components/enc/loading/useDelayed.svelte';
	import { toast } from '$lib/components/enc/toast/toast';

	const k = t.admin.tvExtras;
	const here = '/admin/tv-extras';
	// DL-BLD-301: the Undo writes the other way, with no server window, so it is the 5 s one.
	const UNDO_MS = 5_000;
	// The href is expiredSignInHref's, built from this same-origin page.
	// eslint-disable-next-line svelte/no-navigation-without-resolve
	const lost = (href: string) => void goto(href, { replaceState: true });
	const call = <T,>(path: string, init: RequestInit = {}) =>
		adminRequest<T>(path, { headers: { 'content-type': 'application/json' }, ...init }, lost, here);

	let extras = $state<TvExtrasAdmin | null>(null);
	// S-04, DL-BLD-312: the skeleton shows only once the read has taken 300 ms.
	const slow = useDelayed(() => !extras);
	let failed = $state(false);
	const rows = $derived(extras ? extraRows(extras) : []);

	async function load() {
		failed = false;
		const res = await call<TvExtrasAdmin>('/api/admin/tv-extras');
		if (res.ok) extras = res.data;
		else failed = true;
	}
	onMount(() => void load());
	// The catalogue is read once; the state is live over the admin channel (ADM-SH-19), so a TV's auto-off repaints
	// the row with no refetch. A box that sends none (a fixture's) keeps the GET's.
	$effect(() => {
		const live = s.tvExtras;
		if (!live.state.length) return;
		untrack(() => {
			if (extras) extras = { ...live, defs: extras.defs };
		});
	});

	/** One write; a failure throws, so the switch rolls back with "Couldn't save · Try again" (C-SET-01). */
	async function write(key: TvExtraKey, enabled: boolean): Promise<void> {
		const res = await call<{ state: TvExtraState }>(`/api/admin/tv-extras/${key}`, {
			method: 'PUT',
			body: JSON.stringify({ enabled })
		});
		// The code as `code`, which Confirm reads (`locked`, `stale`, `rate_limited`), as other pages throw it (#5030).
		if (!res.ok) throw { code: 'code' in res ? res.code : 'failed' };
		// Re-enabling clears the auto-off on the server (D-48); the reply is the row's new state.
		const x = extras;
		if (x) extras = { ...x, state: x.state.map((st) => (st.key === key ? res.data.state : st)) };
	}

	/** §6: the switch, then a toast whose Undo writes the other way without asking again. */
	async function flip(row: ExtraRow, enabled: boolean, undoable = true): Promise<void> {
		await write(row.key, enabled);
		if (!undoable) return;
		toast.action(enabled ? k.toast.on(row.label) : k.toast.off(row.label, row.fallback), {
			durationMs: UNDO_MS,
			label: t.admin.library.undo,
			// §5 Error: a failed Undo says so; the row keeps the state the server has.
			onaction: () =>
				void flip(row, !enabled, false).catch(() => toast.fail(t.admin.common.undoFailed, { durationMs: 4000 }))
		});
	}

	const confirmOn = (row: ExtraRow) => ({
		title: k.confirm.title(row.label),
		body: k.confirm.body,
		confirmLabel: k.confirm.yes,
		danger: false
	});

	/** Turn it back on: the same confirm, with when and where the TV turned it off. */
	let backOn = $state<ExtraRow | null>(null);
</script>

<AdminPage title={k.title} sub={k.sub} back={{ href: resolve('/admin/more'), label: t.admin.more.title }}>
	{#if extras && extras.connected === 0}
		<div class="plate info" role="status">
			<InfoIcon aria-hidden="true" />
			<p>{k.noScreen}</p>
		</div>
	{/if}

	{#if failed}
		<p role="alert">
			{t.admin.storage.loadFailed}{SEP}<Button variant="quiet" size="mini" onclick={() => void load()}
				>{t.admin.storage.retry}</Button
			>
		</p>
	{:else if !extras}
		{#if slow.current}<div class="skel" aria-busy="true">
				{#each [0, 1, 2, 3, 4] as i (i)}<Skeleton class="h-row w-full" />{/each}
			</div>{/if}
	{:else}
		{#each rows as row (row.key)}
			<SettingsGroup footnote={row.footnote}>
				<SettingsRow
					label={row.label}
					helper={row.what}
					badge={row.chip?.text}
					badgeVariant={row.chip?.kind}
					disabledReason={s.offReason}
					control={{
						kind: 'toggle',
						checked: row.enabled,
						onchange: (on) => flip(row, on),
						confirmOn: confirmOn(row)
					}}
				/>
				{#if row.autoOff}
					<!-- The row's chip says it was turned off; the plate says where and when, and turns it back on. -->
					<div class="plate warn" role="status" data-plate="auto-off">
						<AlertIcon aria-hidden="true" />
						<p>{row.autoOff.line}</p>
						<Button
							variant="secondary"
							size="tap"
							disabled={Boolean(s.offReason)}
							disabledReason={s.offReason}
							onclick={() => (backOn = row)}>{k.backOn}</Button
						>
					</div>
				{/if}
			</SettingsGroup>
		{/each}
	{/if}
</AdminPage>

{#if backOn}
	{@const row = backOn}
	<ConfirmSheet
		{...confirmOn(row)}
		footnote={row.autoOff ? k.confirm.wasOff(row.autoOff.time, row.autoOff.screen) : undefined}
		open
		oncancel={() => (backOn = null)}
		onconfirm={async () => {
			// §6: not optimistic. The sheet's button is busy until the PUT answers; a refusal keeps the sheet open with
			// its own "Couldn't save" line, and only an `ok` closes it.
			await flip(row, true);
			backOn = null;
		}}
	/>
{/if}

<style>
	.skel {
		display: grid;
		gap: var(--enc-space-md);
	}
	.plate {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
	}
	.plate :global(svg) {
		flex: none;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
	}
	.plate p {
		/* Its own width first, so a long screen name moves the button under it rather than breaking the line. */
		flex: 1 1 auto;
		min-width: 0;
		margin: 0;
		overflow-wrap: anywhere;
	}
	.plate.info {
		background: var(--enc-color-status-info-plate);
		border: var(--enc-border-hairline) solid var(--enc-color-status-info-fg);
	}
	/* One sentence beside its icon, wrapping in place. */
	.plate.info p {
		flex-basis: 0;
	}
	.plate.info :global(svg) {
		color: var(--enc-color-status-info-fg);
	}
	.plate.warn {
		margin: 0 var(--enc-space-sm) var(--enc-space-sm);
		background: var(--enc-color-status-warn-plate);
		border: var(--enc-border-hairline) solid var(--enc-color-status-warn-fg);
	}
	.plate.warn :global(svg) {
		color: var(--enc-color-status-warn-fg);
	}
</style>
