<!-- C12 CheckList (H-04 §3): one CheckRow per check, keyed by id (AR-13), in the order the caller gives. Each row's
     action reaches the caller with its check's id. -->
<script lang="ts">
	import type { CheckView } from '$lib/party/types';
	import CheckRow from './CheckRow.svelte';
	import type { CheckWords } from './words';

	type Id = CheckView['id'];
	let {
		checks,
		words,
		canHideForRoom,
		offline = false,
		onfix,
		onhide,
		onask
	}: {
		checks: CheckView[];
		words: CheckWords;
		canHideForRoom: (check: CheckView) => boolean;
		offline?: boolean;
		onfix: (id: Id, action: string) => void;
		onhide: (id: Id, scope: 'me' | 'room') => void;
		onask: (id: Id) => void;
	} = $props();
</script>

<ul class="chks" role="list">
	{#each checks as check (check.id)}
		<CheckRow
			check={check}
			words={words}
			canHideForRoom={canHideForRoom(check)}
			offline={offline}
			onfix={(action) => onfix(check.id, action)}
			onhide={(scope) => onhide(check.id, scope)}
			onask={() => onask(check.id)}
		/>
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
