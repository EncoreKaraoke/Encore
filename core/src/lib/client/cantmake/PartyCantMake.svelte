<!-- S-10 as the client layout opens it: CantMake with the party store's view (D-12, D-13). -->
<script lang="ts">
	import { party } from '$lib/party/store.svelte';
	import CantMake from './CantMake.svelte';
	import { cantMakeRows, makerOff } from './cantmake';

	let { onclose }: { onclose: () => void } = $props();

	const off = $derived(makerOff(party.room?.boxWarnings));
	const rows = $derived(
		cantMakeRows({
			off,
			lineOrder: party.lineOrder,
			turns: party.turns,
			nameOf: (id) => party.people.get(id)?.firstName ?? ''
		})
	);
</script>

<CantMake
	off={off}
	rows={rows}
	admin={party.room?.boxAdmin?.firstName}
	songOf={(id) => party.songView(id)}
	onclose={onclose}
/>
