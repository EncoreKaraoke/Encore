<!-- G-18: `/now` loaded cold opens the drawer at the song card (AR-33) over Discover (#2838); a shallow `/now` from the
  pill never loads this. -->
<script lang="ts">
	import ColdDrawer from '$lib/client/drawer/ColdDrawer.svelte';
	import Discover from '$lib/client/discover/Discover.svelte';

	let { data } = $props();
</script>

<Discover lists={data.lists} first={data.first} />
<ColdDrawer at="song" />
