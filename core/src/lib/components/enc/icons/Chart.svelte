<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" {...props}
	><path d="M4 20h16M7 16.5V11M12 16.5V6M17 16.5v-4" /></Tube
>
