<!-- (client) (01 §3, AR-09): the shell, the shared PartyClient, the banner slot and the Toaster. shortcut: NowBar,
  TabBar, Rail and NowDrawer join it in their switch PRs (G-18, G-19). -->
<script lang="ts">
	import '../../phone.css';
	import EncShell from '$lib/client/shell/EncShell.svelte';

	let { children } = $props();
</script>

<EncShell toaster>{@render children()}</EncShell>
