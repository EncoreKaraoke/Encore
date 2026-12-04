<!-- 00-shell §5.5: /admin/more, the phone's More tab root, headed "Settings". -->
<script lang="ts">
	import MoreHub from '$lib/admin/shell/MoreHub.svelte';
	import { t } from '$lib/copy/en-admin';

	const m = t.admin.more;
</script>

<svelte:head><title>{t.admin.shell.docTitle(m.title)}</title></svelte:head>

<div class="page" data-ui="enc" data-region="admin-more">
	<header>
		<h1 tabindex="-1">{m.title}</h1>
		<p>{m.sub}</p>
	</header>
	<MoreHub />
</div>

<style>
	.page {
		display: grid;
		gap: var(--enc-space-xl);
		max-width: calc(var(--enc-size-phone) * 2.3);
		min-width: 0;
	}
	header {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	h1 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-heading);
	}
	p {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
</style>
