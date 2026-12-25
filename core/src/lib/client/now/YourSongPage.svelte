<!-- ENC-NGNOW-005 (now.md yoursong-*, NG-025): Your song, pushed from your own row in the line: when it comes up, then
  your song's block (YourSong: its Key and Guide set ahead, Range and actions). Removing it goes back. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import { mineIdsOf, mineSubOf } from '$lib/client/drawer/line';
	import YourSong from './YourSong.svelte';

	let { turnId }: { turnId: string } = $props();

	const PARENT = resolve('/now');
	const turn = $derived(party.turns.get(turnId));
	const view = $derived(party.turnView(turnId));
	const mine = $derived(!!turn && !!view && view.singer.id === party.me?.singerId);

	// The line's own words for when (Mine's second line): "you're next", "This round · about 6 min".
	const when = $derived.by(() => {
		if (!mine || !turn) return undefined;
		const first = mineIdsOf(party.lineOrder, party.turns)
			.map((id) => party.turns.get(id))
			.find((x) => x && x.place != null);
		return mineSubOf(turn, first?.round ?? 1, view?.partner?.firstName ?? null);
	});

	function back(): void {
		if (hasAppEntryBefore()) history.back();
		else void goto(PARENT, { replaceState: true });
	}
</script>

<EncPushPage title={t.turn.yours.title} parent={PARENT}>
	{#snippet header()}<p class="when">{when ?? ''}</p>{/snippet}
	<YourSong turnId={turnId} onremoved={back} />
</EncPushPage>

<style>
	.when {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
</style>
