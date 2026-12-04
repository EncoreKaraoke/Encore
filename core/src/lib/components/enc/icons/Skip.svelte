<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" {...props}
	><path d="M5 5.5v13l9-6.5-9-6.5ZM18.5 5v14" /></Tube
>
