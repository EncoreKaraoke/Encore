<script lang="ts">
	/*
	 * `Icon` for the TV (#1677): the same svg, drawn from the TV's own three-mark map, so /tv never ships the phone's.
	 * Never import `$lib/ui/Icon.svelte` under lib/tv; a unit test holds that.
	 */
	import { TV_ICON_PATHS, type TvIconName } from '$lib/ui/tv-icons';

	let { name }: { name: TvIconName } = $props();
</script>

<!-- eslint-disable svelte/no-at-html-tags -- every TV_ICON_PATHS value is a compile-time string literal in our own
	source and `name` is typed to its keys, so no user or network value can reach {@html}. -->
<svg
	class={['icon', { solid: name === 'play' }]}
	viewBox="0 0 24 24"
	width="1em"
	height="1em"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	focusable="false">{@html TV_ICON_PATHS[name]}</svg
>

<style>
	.icon {
		display: block;
		flex: 0 0 auto;
	}
	.icon.solid :global(polygon) {
		fill: currentColor;
	}
</style>
