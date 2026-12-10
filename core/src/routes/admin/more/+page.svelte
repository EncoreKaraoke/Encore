<!-- 00-shell §5.5: /admin/more, the phone's More tab root, headed "Settings" with no sub (lean: cut). -->
<script lang="ts">
	import MoreHub from '$lib/admin/shell/MoreHub.svelte';
	import { t } from '$lib/copy/en-admin';

	const m = t.admin.more;
</script>

<svelte:head><title>{t.admin.shell.docTitle(m.title)}</title></svelte:head>

<div class="page" data-region="admin-more">
	<!-- The h1 takes focus on arrival, as AdminPage's does (#5202). -->
	<h1 tabindex="-1" {@attach (el) => el.focus({ preventScroll: true })}>{m.title}</h1>
	<MoreHub />
</div>

<style>
	.page {
		display: grid;
		gap: var(--enc-space-xl);
		max-width: calc(var(--enc-size-phone) * 2.3);
		min-width: 0;
	}
	h1:focus {
		outline: none;
	}
	h1 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-heading);
	}
</style>
