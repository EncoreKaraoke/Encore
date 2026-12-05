<!-- G-16 Add all to the line (D-08): a sheet on G-13's own URL. It says what Add all will do before it does it (how many
  are ready, need prep, can't be made, are already yours, or don't fit), then Add N songs puts what fits into your
  songs and toasts with Undo. Your own picks, so never locked. Offline it waits: the server decides what fits.
  shortcut: G-05's Your playlists card's Add all opens it once that card has one; tablet and wide are phase 5. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { AddAllReport, ApiError, ApiOk, Playlist } from '$lib/contract';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { ops } from '$lib/client/shell/session';
	import AddAllSummary from './AddAllSummary.svelte';
	import { fitsOf, nothingWhyOf, toastOf } from './addall';

	let { id, onclose }: { id: string; onclose: () => void } = $props();
	const a = t.playlist.addAll;
	// The layout mounts the sheet afresh for each opening, so its list never changes while it is open.
	// svelte-ignore state_referenced_locally
	const listId = id;
	const url = `/api/me/playlists/${encodeURIComponent(listId)}`;

	let named = $state<{ name: string; count: number } | null>(null);
	let report = $state<AddAllReport | null>(null);
	let failed = $state(false);
	let adding = $state(false);
	const online = $derived(party.connection === 'online');
	const fits = $derived(report ? fitsOf(report) : 0);

	void fetch(url)
		.then((r) => r.json() as Promise<ApiOk<Playlist> | ApiError>)
		.then((b) => {
			if (b.ok) named = { name: b.data.name, count: b.data.count };
		})
		.catch(() => {});

	async function preview(): Promise<void> {
		failed = false;
		try {
			const res = await fetch(`${url}/add-all/preview`, { method: 'POST' });
			const body = (await res.json()) as ApiOk<AddAllReport> | ApiError;
			if (!body.ok) throw new Error(body.code);
			report = body.data;
		} catch {
			failed = true;
		}
	}
	void preview();

	async function add(): Promise<void> {
		if (adding || !fits) return;
		adding = true;
		let body: ApiOk<AddAllReport> | ApiError;
		try {
			const res = await fetch(`${url}/add-all`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ confirm: true })
			});
			body = (await res.json()) as ApiOk<AddAllReport> | ApiError;
		} catch {
			adding = false;
			toast.fail(t.state.couldntSave);
			return;
		}
		adding = false;
		if (!body.ok) {
			// The limit moved between the preview and the add: say so, and read what fits again (§5).
			if (body.code === 'pick_limit') {
				toast.fail(t.errors.pick_limit);
				return void preview();
			}
			toast.fail(body.code === 'rate_limited' ? t.errors.rate_limited : t.state.couldntSave);
			return;
		}
		const done = body.data;
		const name = named?.name ?? '';
		onclose();
		navigator.vibrate?.(15);
		// The toast names your place once the line's deltas for the new turns are in (D-25).
		const added = done.added ?? [];
		const until = Date.now() + 1_500;
		while (added.length && !added.every((turnId) => party.turns.has(turnId)) && Date.now() < until)
			await new Promise((r) => setTimeout(r, 50));
		const first = party.myTurns.map((tid) => party.turns.get(tid)?.place).find((p) => p != null) ?? null;
		const message = toastOf(done, name, added.length ? first : null);
		if (!added.length) return void toast.info(message);
		// Undo takes each new turn out again (own picks, D-04); one already on stage stays.
		toast.undo(message, {
			kind: 'local',
			run: () => added.forEach((turnId) => ops()?.run({ op: 'line.remove', turnId }))
		});
	}
</script>

<ResponsiveSheet
	open={true}
	title={named ? a.title(named.name) : a.label}
	subtitle={named ? a.sub(named.count) : undefined}
	size="auto"
	data-ui="enc"
	data-screen="G-16"
	data-region="sheet"
	onclose={onclose}
>
	<div class="body" data-region="addall-summary">
		<Loading pending={report === null && !failed} label={t.state.loading.generic} shape="rows" count={2}>
			{#if report}
				<AddAllSummary report={report} />
				<p class="when">{a.when}</p>
			{:else}
				<div class="error" role="alert">
					<p>{a.previewFailed}</p>
					<span><Button variant="secondary" size="tap" onclick={() => void preview()}>{t.state.tryAgain}</Button></span>
				</div>
			{/if}
		</Loading>
	</div>
	{#snippet footer()}
		{#if report && !fits}
			<Button variant="primary" size="action" block disabled disabledReason={nothingWhyOf(report)}>{a.nothing}</Button>
		{:else}
			<Button
				variant="primary"
				size="action"
				block
				loading={adding}
				loadingLabel={a.adding}
				disabled={!report || !online}
				disabledReason={!online ? t.state.conn.wait : !report ? t.state.loading.generic : undefined}
				onclick={() => void add()}><Queue aria-hidden="true" />{a.go(fits)}</Button
			>
			<Button variant="quiet" size="tap" block onclick={onclose}>{t.state.cancel}</Button>
		{/if}
	{/snippet}
</ResponsiveSheet>

<style>
	.body {
		display: grid;
		gap: var(--enc-space-base);
	}
	.when {
		margin: 0;
		padding: var(--enc-space-sm) var(--enc-space-md);
		border: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-row);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-secondary);
	}
	.error p {
		margin: 0 0 var(--enc-space-2xs);
		color: var(--enc-color-text-secondary);
	}
</style>
