<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" {...props}
	><path d="M4 6h16M4 12h16M4 18h9" /><path d="M17 16.5v4l3-2-3-2Z" stroke-linejoin="round" /></Tube
>
