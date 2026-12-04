<!-- 00-shell §7: on a previewed box, an admin URL with no screen (or an unknown id) answers inside the admin layout, so
  a signed-in admin keeps the shell and its tabs. It reads only `page.status`, and never echoes the URL or the message.
  An un-previewed box keeps the site-wide error page, whose old branch is /admin's until the admin ships (DL-BLD-58). -->
<script lang="ts">
	import { page } from '$app/state';
	import { t } from '$lib/copy/en-admin';
	import SiteError from '../+error.svelte';

	const preview = $derived(!!(page.data as { admin?: { preview?: boolean } }).admin?.preview);
</script>

{#if preview}
	<div class="page" data-ui="enc" data-region="admin-error">
		<h1 tabindex="-1">{page.status === 404 ? t.admin.common.notFound : t.admin.common.error}</h1>
	</div>
{:else}
	<SiteError />
{/if}

<style>
	h1 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-heading);
	}
</style>
