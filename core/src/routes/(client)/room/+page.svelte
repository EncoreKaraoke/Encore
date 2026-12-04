<!-- shortcut: a stand-in for C-01 Room settings (#2050) so the shell's split view (ENC-WIDE-005) has a page; C-01's PR
  puts the host card and the Ready for tonight checklist above the area list here. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import RoomAreas from '$lib/client/room/RoomAreas.svelte';
</script>

<RoomShell title={t.room.hub.title} titleSplit={t.room.hub.titleSplit} back="/you" control={null} screen="C-01">
	<RoomAreas current="/room" />
</RoomShell>
