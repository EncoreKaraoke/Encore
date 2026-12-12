<!-- G-24 §7.4 the after-song for `after`, wherever your song ended under you: on `/turn`, or in the Now bar's Singing
  overlay over the (client) pages (#5515). `/turn` lets a reload of a finished turn go home (AR-31), so the overlay
  shows the after-song in place rather than moving there. Leaving it never comes back to it (replace, AR-30). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { party } from '$lib/party/store.svelte';
	import { finishMoment } from '$lib/client/shell/history.svelte';
	import AfterSong from './AfterSong.svelte';
	import { afterView, nextTurnOf, type AfterSong as AfterMemo } from './afterSong';

	let { after }: { after: AfterMemo } = $props();

	const shown = $derived(afterView(after, party.me?.tonight));
	const nextMine = $derived.by(() => {
		const n = nextTurnOf(party.lineOrder, party.turns);
		const s = n && party.songView(n.songId);
		return n && s ? { song: s, place: n.place } : null;
	});
	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	const leave = (path: '/' | '/line'): void => void finishMoment(resolve(path));
</script>

{#if shown && me}
	<AfterSong
		singer={me}
		title={shown.title}
		people={shown.people}
		names={shown.names}
		more={shown.more}
		early={after.early}
		next={nextMine}
		onfind={() => leave('/')}
		onseeline={() => leave('/line')}
	/>
{/if}
