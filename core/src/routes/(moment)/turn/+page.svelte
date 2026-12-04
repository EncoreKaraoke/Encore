<!-- shortcut: a stand-in for G-22 to G-26 (DL-BLD-58), so the shell can be tested end to end; the turn screens'
  switch PR replaces it. Ending your song is a finished moment: it replaces this entry (AR-30). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { Button } from '$lib/components/ui/button';
	import { finishMoment } from '$lib/client/shell/history.svelte';
</script>

<main data-stand-in="turn">
	<h1>{t.nowbar.youreNext}</h1>
	<!-- Back to the (client) stand-in the shell is tested from (/you, since /search is G-06's real screen). -->
	<a href={resolve('/you')}>{t.nav.you}</a>
	<Button variant="secondary" size="tap" onclick={() => finishMoment(resolve('/you'))}>{t.room.playback.endSong}</Button
	>
</main>
