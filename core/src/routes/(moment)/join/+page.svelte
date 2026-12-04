<!-- shortcut: a stand-in for G-01 and G-02 (DL-BLD-58), so AR-31 has a join moment to guard: someone joined who
  lands here goes home. Until G-02's switch PR the real join is the old one at `/`. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
</script>

<main data-stand-in="join">
	<h1>{t.nav.brand}</h1>
	<a href={resolve('/')}>{t.join.name.cta}</a>
</main>
