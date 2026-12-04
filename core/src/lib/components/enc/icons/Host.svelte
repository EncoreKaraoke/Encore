<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" {...props}
	><path d="M4 20v-9l8-6 8 6v9" /><rect x="10" y="12" width="4" height="5" rx="2" /><path d="M12 17v3" /></Tube
>
