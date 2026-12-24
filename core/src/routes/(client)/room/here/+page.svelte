<!-- ENC-NGW-009 (AT-W-26, r6 `spot-room`): the canvas's Room, the top band's Room door. A centre page (Back and
  "Room" lead the column) with the Room view in it. The phone's Room is still its sheet; this URL loaded there shows
  the same view as a pushed page. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import RoomView from '$lib/client/wide/RoomView.svelte';
</script>

<EncPushPage title={t.room.sheet.title} parent={resolve('/')}>
	<RoomView />
</EncPushPage>
