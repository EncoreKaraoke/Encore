<!-- G-28: `/duet/[mediaId]` (and `?invite=`) loaded cold opens Sing together over Discover (AR-32); the layout opens
  the sheet. A shallow `/duet/…` from the song sheet or the drawer never loads this. -->
<script lang="ts">
	import Discover from '$lib/client/discover/Discover.svelte';

	let { data } = $props();
</script>

<Discover lists={data.lists} first={data.first} />
