<!-- G-18: `/line` loaded cold opens the drawer at The line (AR-33); a shallow `/line` from the pill never loads this. -->
<script lang="ts">
	import ColdDrawer from '$lib/client/drawer/ColdDrawer.svelte';
</script>

<ColdDrawer at="line" />
