<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" {...props}
	><path d="M6 6l12 12M18 6 6 18" /></Tube
>
