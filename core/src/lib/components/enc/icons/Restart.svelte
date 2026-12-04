<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" {...props}
	><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" /><path d="M4.5 4v4h4" /></Tube
>
