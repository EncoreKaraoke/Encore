<!-- DS-20: the shared 24-grid frame every icon draws into. Decorative unless the caller passes an aria-label. -->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { SVGAttributes } from 'svelte/elements';

	let { children, ...rest }: SVGAttributes<SVGSVGElement> & { children: Snippet } = $props();
	const labelled = $derived(Boolean(rest['aria-label']));
</script>

<svg
	xmlns="http://www.w3.org/2000/svg"
	width="24"
	height="24"
	viewBox="0 0 24 24"
	focusable="false"
	aria-hidden={labelled ? undefined : 'true'}
	role={labelled ? 'img' : undefined}
	{...rest}>{@render children()}</svg
>
