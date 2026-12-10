<!-- 00-shell §7: an admin URL with no screen (or an unknown id) answers inside the admin layout, so a signed-in admin
  keeps the shell and its tabs, and a way back to Admin home (#4731). It reads only `page.status`, and never echoes
  the URL or the message. -->
<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy/en-admin';
	import AdminPage from '$lib/admin/parts/AdminPage.svelte';
</script>

<div data-region="admin-error">
	<AdminPage
		title={page.status === 404 ? t.admin.common.notFound : t.admin.common.error}
		back={{ href: resolve('/admin'), label: t.admin.shell.rows.home }}
	/>
</div>
