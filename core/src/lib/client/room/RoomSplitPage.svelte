<!-- ENC-NGSET-014: the open page on the right of Room settings' list. Its RoomShell finds `split` here (and only
  here, so the list's own shell stays a whole page). -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { setRoomSplit, type RoomSplit } from './room-split';

	let { split, children }: { split: RoomSplit; children: Snippet } = $props();
	// svelte-ignore state_referenced_locally
	setRoomSplit(split);
</script>

{@render children()}
