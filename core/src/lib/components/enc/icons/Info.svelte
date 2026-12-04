<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';
	import Tube from './Tube.svelte';

	let props: SVGAttributes<SVGSVGElement> = $props();
</script>

<Tube fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" {...props}
	><circle cx="12" cy="12" r="9" /><path d="M12 11v5.5M12 7.8v.1" /></Tube
>
