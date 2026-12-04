<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="currentColor" {...props}
	><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle
		cx="15"
		cy="12"
		r="1.6"
	/><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></Tube
>
