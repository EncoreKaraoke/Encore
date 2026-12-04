<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" {...props}
	><path
		d="M12 21a6.5 6.5 0 0 0 6.5-6.5c0-4.5-4-6.5-4.5-11-3 2-5 4.6-5 7.5-1-.8-1.6-2-1.8-3C5.8 10 5.5 12.3 5.5 14.5A6.5 6.5 0 0 0 12 21Z"
	/></Tube
>
