<!-- #2598: the new TV's layout. `@` resets to the root layout, so `/tv?ui=next` skips `/tv`'s layout and its
  app.css (TV-13/TV-14); the old `/tv` keeps both. -->
<script lang="ts">
	import '$lib/tv/next.css';

	let { children } = $props();
</script>

{@render children()}
