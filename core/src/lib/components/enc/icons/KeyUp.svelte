<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" {...props}
	><path d="M9 18.5V6.5l9-2v12" /><circle cx="6.5" cy="18.5" r="2.5" /><path d="M15 11l3-3 3 3" /></Tube
>
