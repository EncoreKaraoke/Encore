<!-- shortcut: a stand-in for G-22 to G-26 (DL-BLD-58), so the shell can be tested end to end; the turn screens'
  switch PR replaces it. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
</script>

<main data-stand-in="turn">
	<h1>{t.nowbar.youreNext}</h1>
	<a href={resolve('/search')}>{t.nav.discover}</a>
</main>
