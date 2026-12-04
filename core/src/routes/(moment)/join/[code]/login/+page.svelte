<!-- G-04: `/join/[code]/login` loaded cold renders the join page with the log-in sheet open over it (AR-32); a shallow
  `/join/[code]/login` from Welcome back or That's me never loads this. -->
<script lang="ts">
	import Join from '../+page.svelte';
	import type { PageData as JoinData } from '../$types';

	let { data } = $props();
	// The same load as `/join/[code]` (re-exported), which the generated types can't see through.
	const join = $derived(data as unknown as JoinData);
</script>

<Join data={join} />
