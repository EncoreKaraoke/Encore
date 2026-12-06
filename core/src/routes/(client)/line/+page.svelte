<!-- G-18: `/line` loaded cold opens the drawer at The line (AR-33) over Discover (#2838); a shallow `/line` from the pill
  never loads this. -->
<script lang="ts">
	import ColdDrawer from '$lib/client/drawer/ColdDrawer.svelte';
	import Discover from '$lib/client/discover/Discover.svelte';

	let { data } = $props();
</script>

<Discover lists={data.lists} first={data.first} />
<ColdDrawer at="line" />
