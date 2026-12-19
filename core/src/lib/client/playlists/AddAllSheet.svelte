<!-- G-16 Add all to the line (D-08): a sheet on G-13's own URL. It says what Add all will do before it does it (how many
  are ready, need prep, can't be made, are already yours, or don't fit), then Add N songs puts what fits into your
  songs and toasts with Undo. Your own picks, so never locked. Offline, Add dims and a tap says why (C8's
  `offline`): the server decides what fits.
  shortcut: G-05's Your playlists card's Add all opens it once that card has one; tablet and wide are phase 5. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { AddAllReport, Playlist } from '$lib/party/phone-view';
	import { api } from '$lib/party/api';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import SheetActions from '$lib/components/enc/sheet/SheetActions.svelte';
	import Loading from '$lib/components/enc/loading/Loading.svelte';
	import Queue from '$lib/components/enc/icons/Queue.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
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

	// The title names the list; without it the sheet still previews and adds (its own failure says so).
	void api.get<Playlist>(url).then((b) => {
		if (b.ok) named = { name: b.data.name, count: b.data.count };
	});

	async function preview(): Promise<void> {
		failed = false;
		const res = await api.post<AddAllReport>(`${url}/add-all/preview`);
		if (res.ok) report = res.data;
		else failed = true;
	}
	void preview();

	async function add(): Promise<void> {
		if (adding || !fits) return;
		adding = true;
		const body = await api.post<AddAllReport>(`${url}/add-all`, { confirm: true });
		adding = false;
		// Picks that filled since the preview come back as `dontFit`, not an error; the toast says so (toastOf).
		if (!body.ok) {
			toast.fail(body.code === 'rate_limited' ? t.errors.rate_limited : t.state.couldntSave);
			return;
		}
		const done = body.data;
		const name = named?.name ?? '';
		onclose();
		navigator.vibrate?.(15);
		// The add answers with your place (D-25), so the toast needn't wait for the line's deltas (#5456).
		const added = done.added ?? [];
		const message = toastOf(done, name, added.length ? (done.place ?? null) : null);
		if (!added.length) return void toast.info(message);
		// Undo takes the new turns out again in one step; one already on stage stays (#5298).
		toast.undo(message, { kind: 'add-all', id: listId, turnIds: added });
	}
</script>

<ResponsiveSheet
	open={true}
	title={named ? a.title(named.name) : a.label}
	size="auto"
	aria-label={a.label}
	data-screen="G-16"
	data-region="sheet"
	onclose={onclose}
>
	<div class="body" data-region="addall-summary">
		<Loading pending={report === null && !failed} label={t.state.loading.generic} shape="rows" count={3}>
			{#if report}
				<AddAllSummary report={report} />
			{:else}
				<div class="error" role="alert">
					<p>{a.previewFailed}</p>
					<span><Button variant="secondary" size="tap" onclick={() => void preview()}>{t.state.tryAgain}</Button></span>
				</div>
			{/if}
		</Loading>
	</div>
	{#snippet footer()}
		{@const cancel = { label: t.state.cancel, size: 'tap' as const, onclick: onclose }}
		{#if report && !fits}
			<SheetActions primary={{ label: a.nothing, disabled: true, disabledReason: nothingWhyOf(report) }} />
		{:else if failed}
			<!-- §7: a failed preview is the body's error and its Try again; no count to offer. -->
			<SheetActions secondary={cancel} />
		{:else}
			<!-- While the preview loads the button is `loading`, its label kept for its width; add() needs a count. Offline
			  it dims and a tap says why (lean P3). -->
			<SheetActions
				primary={{
					label: a.go(fits),
					icon: Queue,
					loading: adding || !report,
					loadingLabel: adding ? t.song.adding : t.state.loading.generic,
					offline: !online,
					onclick: () => void add()
				}}
				secondary={cancel}
			/>
		{/if}
	{/snippet}
</ResponsiveSheet>

<style>
	.body {
		display: grid;
		gap: var(--enc-space-base);
	}
	.error p {
		margin: 0 0 var(--enc-space-2xs);
		color: var(--enc-color-text-secondary);
	}
</style>
