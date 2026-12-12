<!-- SHARED TvSteps (C12 on the TV): one row per step, an icon and a word (Never-Colour-Alone), the row's edge by state.
  Keyed by job, so a step changing state repaints only its row (TVS-25c). The spinner is one rotating CSS border arc,
  `transform` only, and still under reduced motion (DL-BLD-177). -->
<script lang="ts">
	import type { TvMaking } from '$lib/contract';
	import { t } from '$lib/copy/en-tv-screens';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Music from '$lib/components/enc/icons/Music.svelte';

	let { steps, el = $bindable() }: { steps: TvMaking['steps']; el?: HTMLElement } = $props();
	const ICON = { done: Check, working: Music, next: Clock, failed: Alert };
</script>

<ol class="steps" data-region="steps" bind:this={el}>
	{#each steps as step (step.job)}
		{@const Icon = ICON[step.state]}
		<li class="step" data-state={step.state} data-job={step.job}>
			<Icon aria-hidden="true" class="ic" />
			<span class="name">{t.tv.t05.step[step.job]}</span>
			<span class="pill">
				{#if step.state === 'working'}<span class="spin" aria-hidden="true"></span>{/if}
				{#if step.state === 'done'}<Check aria-hidden="true" class="pic" />{/if}
				{t.tv.t05.pill[step.state]}
			</span>
		</li>
	{/each}
</ol>

<style>
	/* The steps' gap and padding are frame boxes (their 1.0 value at 540 tall, 1rem being 2.963vh), so 1.3 grows the
	   words, not the air between them. */
	.steps {
		display: grid;
		gap: min(0.5rem, 1.48vh);
		inline-size: min(30rem, 100%);
		margin: 0;
		padding: 0;
		list-style: none;
		contain: layout paint;
	}
	.step {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
		padding: min(0.6rem, 1.78vh) 1rem;
		border-radius: var(--enc-radius-tv-sm);
		background: var(--enc-color-surface-base);
		border: var(--enc-border-tv-hairline) solid var(--enc-color-border-subtle);
		text-align: start;
	}
	.step :global(.ic) {
		flex: none;
		inline-size: 1.5rem;
		block-size: 1.5rem;
	}
	.name {
		min-width: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-tv960-name);
	}
	.pill {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin-inline-start: auto;
		padding: 0.15rem 0.6rem;
		border-radius: var(--enc-radius-tv-pill);
		font-size: var(--enc-font-size-tv960-secondary);
		white-space: nowrap;
	}
	.pill :global(.pic) {
		inline-size: 1rem;
		block-size: 1rem;
	}
	.step[data-state='done'] {
		border-color: var(--enc-color-status-ok-fg);
	}
	.step[data-state='done'] :global(.ic) {
		color: var(--enc-color-status-ok-fg);
	}
	.step[data-state='done'] .pill {
		background: var(--enc-color-status-ok-plate);
	}
	.step[data-state='working'] {
		border-color: var(--enc-color-status-info-fg);
	}
	.step[data-state='working'] .pill {
		background: var(--enc-color-status-info-plate);
	}
	.step[data-state='next'] {
		border-style: dashed;
		color: var(--enc-color-text-secondary);
	}
	.step[data-state='failed'] {
		border-color: var(--enc-color-status-error-fg);
		background: var(--enc-color-status-error-plate);
		color: var(--enc-color-status-error-text);
	}
	.step[data-state='failed'] .pill {
		background: var(--enc-color-status-error-plate);
	}
	.spin {
		flex: none;
		inline-size: 1rem;
		block-size: 1rem;
		border: var(--enc-border-tv-tube) solid var(--enc-color-border-subtle);
		border-block-start-color: var(--enc-color-status-info-fg);
		border-radius: var(--enc-radius-tv-pill);
	}
	@media (prefers-reduced-motion: no-preference) {
		.spin {
			animation: spin var(--enc-motion-duration-spin) linear infinite;
		}
	}
	@keyframes spin {
		to {
			transform: rotate(1turn);
		}
	}
</style>
