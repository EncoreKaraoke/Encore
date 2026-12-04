<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" {...props}
	><circle cx="8" cy="14" r="4.5" /><path d="M11.2 10.8 20 2M16.5 5.5l2.5 2.5M14 8l2 2" /></Tube
>
