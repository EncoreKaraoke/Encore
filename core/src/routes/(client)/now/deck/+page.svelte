<!-- G-23 (DL-BLD-205): `/now/deck` loaded cold opens the drawer on On deck over Discover, as `/now` does; a shallow
  `/now/deck` from Get ready never loads this. -->
<script lang="ts">
	import ColdDrawer from '$lib/client/drawer/ColdDrawer.svelte';
	import Discover from '$lib/client/discover/Discover.svelte';

	let { data } = $props();
</script>

<Discover lists={data.lists} first={data.first} />
<ColdDrawer at="deck" />
