<!-- (moment) (01 §3, AR-09, AR-09a): no chrome; the same PartyClient as (client), the banner slot, and a Toaster at
  the top (S-05 §3), clear of the thumb zone. /turn mounts its own NowBar. -->
<script lang="ts">
	import '../../phone.css';
	import EncShell from '$lib/client/shell/EncShell.svelte';

	let { children } = $props();
</script>

<EncShell toaster="top">{@render children()}</EncShell>
