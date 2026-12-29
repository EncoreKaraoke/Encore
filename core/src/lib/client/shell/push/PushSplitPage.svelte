<!-- ENC-NGSET-015: the open page on the right of a list (Profile's). Its pushed page finds `split` here, and only here,
  so the list's own page stays whole. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import { setPushSplit, type PushSplit } from './push-split';

	let { split, children }: { split: PushSplit; children: Snippet } = $props();
	// svelte-ignore state_referenced_locally
	setPushSplit(split);
</script>

{@render children()}
