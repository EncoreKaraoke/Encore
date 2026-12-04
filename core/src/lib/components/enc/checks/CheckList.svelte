<!-- C12 CheckList (H-04 §3): one CheckRow per check, keyed by id (AR-13), in the order the caller gives. -->
<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type { CheckView } from '$lib/party/types';
	import CheckRow from './CheckRow.svelte';

	type RowProps = Omit<ComponentProps<typeof CheckRow>, 'check' | 'canHideForRoom'>;
	let {
		checks,
		canHideForRoom,
		...row
	}: { checks: CheckView[]; canHideForRoom: (check: CheckView) => boolean } & RowProps = $props();
</script>

<ul class="chks" role="list">
	{#each checks as check (check.id)}
		<CheckRow check={check} canHideForRoom={canHideForRoom(check)} {...row} />
	{/each}
</ul>

<style>
	.chks {
		display: grid;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: 0;
	}
</style>
