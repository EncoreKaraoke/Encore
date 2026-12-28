<!-- C-01 Room settings (ENC-NGSET-003): pushed from the Room tab's ⚙, its only door. RoomSettings.svelte has the
  page; on the canvas the room layout draws it as the list (ENC-NGSET-014), so this page adds nothing there. -->
<script lang="ts">
	import { inCanvas } from '$lib/components/enc/canvas';
	import RoomSettings from '$lib/client/room/RoomSettings.svelte';

	const canvas = inCanvas();
</script>

{#if !canvas}<RoomSettings />{/if}
