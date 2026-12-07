<!-- G-14's idea chips: four names in the C15 chip look. Plain buttons, not a toggle group: a chip fills the field, it
  doesn't select. -->
<script lang="ts">
	let { ideas, onpick }: { ideas: readonly string[]; onpick: (text: string) => void } = $props();
</script>

<div class="chips">
	{#each ideas as idea (idea)}
		<button type="button" class="chip" onclick={() => onpick(idea)}>{idea}</button>
	{/each}
</div>

<style>
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-2xs);
	}
	.chip {
		appearance: none;
		min-height: var(--enc-size-tap-min);
		padding: 0 var(--enc-space-md);
		border-radius: var(--enc-radius-pill);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-color-surface-base);
		color: var(--enc-color-text-primary);
		font: inherit;
		font-weight: var(--enc-font-weight-semibold);
		font-size: var(--enc-font-size-phone-small);
		cursor: pointer;
	}
	.chip:active {
		background: var(--enc-color-surface-pressed);
	}
</style>
