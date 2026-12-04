<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" {...props}
	><path d="M13 3 5 14h6l-1 7 8-11h-6l1-7Z" /></Tube
>
