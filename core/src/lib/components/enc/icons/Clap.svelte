<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" {...props}
	><path d="M12 2.5v3M5.6 5.1l2 2M18.4 5.1l-2 2M2.8 11.5h2.7M18.5 11.5h2.7" /><circle cx="12" cy="14.5" r="5.5" /></Tube
>
