<!-- (moment) (01 §3, AR-09, AR-09a): no chrome; the same PartyClient as (client), and the banner slot. /turn mounts
  its own NowBar. -->
<script lang="ts">
	import '../../phone.css';
	import EncShell from '$lib/client/shell/EncShell.svelte';

	let { children } = $props();
</script>

<EncShell>{@render children()}</EncShell>
