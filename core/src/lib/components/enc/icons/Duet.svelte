<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" {...props}
	><circle cx="8" cy="9" r="3" /><circle cx="16" cy="9" r="3" /><path
		d="M3 20a5 5 0 0 1 10 0M11 20a5 5 0 0 1 10 0"
	/></Tube
>
