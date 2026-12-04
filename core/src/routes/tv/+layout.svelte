<script lang="ts">
	import '../../tv.css';

	let { children } = $props();
</script>

<div class="app-shell">
	{@render children()}
</div>
