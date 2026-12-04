<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" {...props}
	><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></Tube
>
