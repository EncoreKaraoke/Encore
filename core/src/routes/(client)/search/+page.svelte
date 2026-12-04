<!-- shortcut: a stand-in for G-06 (DL-BLD-58), the (client) page the shell is tested from until Discover can take
  `/` (G-05's switch PR); G-06's switch PR replaces it. Its one sheet shows the lazy import (AR-08). -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { t } from '$lib/copy';
	import { Button } from '$lib/components/ui/button';
	import { lazySheet } from '$lib/client/shell/lazy-sheet.svelte';

	const leave = lazySheet('leave', () => import('$lib/components/enc/sheet/Confirm.svelte'));
	const c = t.confirm.leave;
</script>

<main data-stand-in="search">
	<h1>{t.nav.discover}</h1>
	<a href={resolve('/turn')}>{t.nowbar.youreNext}</a>
	<Button variant="secondary" size="tap" onclick={() => leave.open()}>{c.yes}</Button>
</main>

{#if leave.component && page.state.sheet === 'leave'}
	<leave.component
		open
		title={c.title}
		body={c.body}
		confirmLabel={c.yes}
		danger
		onconfirm={async () => history.back()}
		oncancel={() => history.back()}
	/>
{/if}
