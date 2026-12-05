<!-- /admin: A-06 Admin home on a previewed box (#2081); otherwise the old Accounts page until the switch PRs (#2966). -->
<script lang="ts">
	import AdminHome from '$lib/admin/AdminHome.svelte';
	import OldAccounts from './OldAccounts.svelte';

	let { data } = $props();
</script>

{#if data.admin.preview}
	<AdminHome />
{:else}
	<OldAccounts data={{ accounts: data.accounts ?? [] }} />
{/if}
