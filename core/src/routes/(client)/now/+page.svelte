<!-- G-18: `/now` loaded cold opens the drawer at the song card (AR-33); a shallow `/now` from the pill never loads this. -->
<script lang="ts">
	import ColdDrawer from '$lib/client/drawer/ColdDrawer.svelte';
</script>

<ColdDrawer at="song" />
