<!-- G-35 Phone settings (/you/phone): this phone's own, in the device store (01 §4.5) and never sent to the box
  (AR-43), so every row works offline. Buzz when I'm next (disabled on a phone that can't buzz), Bigger text (the same
  switch as You's), Reduce motion, and Bigger lyrics with its preview. Each toggle writes at once and adds no history
  entry. -->
<script module lang="ts">
	// vite.config.ts `define`: true in dev and fixture builds only.
	declare const __ENCORE_FIXTURES__: boolean | undefined;
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import { t } from '$lib/copy';
	import { device } from '$lib/client/device.svelte';
	import { focusPageHeading } from '$lib/client/shell/focus';
	import ScreenBanner from '$lib/client/shell/ScreenBanner.svelte';
	import { Button } from '$lib/components/ui/button';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import LyricPreview from './LyricPreview.svelte';

	const p = t.you.phone;

	// The server renders it buzzing; the phone says whether it can once it is up. A fixture build's `?state=no-buzz`
	// draws a phone that can't (§5).
	let canBuzz = $state(true);
	const noBuzz = () =>
		typeof __ENCORE_FIXTURES__ !== 'undefined' &&
		__ENCORE_FIXTURES__ &&
		page.url.searchParams.getAll('state').some((s) => s.split(',').includes('no-buzz'));
	onMount(() => {
		canBuzz = 'vibrate' in navigator && !noBuzz();
		focusPageHeading();
	});

	// Back (AR-42): the entry before when it is the app's own, else You in its place.
	function back(): void {
		if (hasAppEntryBefore()) history.back();
		else void goto(resolve('/you'), { replaceState: true });
	}
</script>

<main data-screen="G-35" class="g35">
	<div class="top" data-region="page-head">
		<Button variant="secondary" size="icon" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></Button>
		<h1 tabindex="-1">{p.title}</h1>
	</div>
	<ScreenBanner />

	<div class="body" data-region="page-body">
		<!-- R5-47: one row, no heading. -->
		<SettingsGroup>
			<SettingsRow
				label={p.buzzLabel}
				disabledReason={canBuzz ? undefined : p.buzzCant}
				control={{
					kind: 'toggle',
					checked: device.buzz && canBuzz,
					onchange: async (v) => device.setBuzz(v)
				}}
			/>
		</SettingsGroup>

		<SettingsGroup title={p.groupSeeing} level={2}>
			<SettingsRow
				label={t.you.home.bigText}
				control={{
					kind: 'toggle',
					checked: device.textSize === 130,
					onchange: async (v) => device.setTextSize(v ? 130 : 100)
				}}
			/>
			<SettingsRow
				label={p.rmLabel}
				control={{ kind: 'toggle', checked: device.reduceMotion, onchange: async (v) => device.setReduceMotion(v) }}
			/>
			<SettingsRow
				label={p.bigLyrLabel}
				control={{ kind: 'toggle', checked: device.bigLyrics, onchange: async (v) => device.setBigLyrics(v) }}
			/>
		</SettingsGroup>

		<LyricPreview big={device.bigLyrics} />
	</div>
</main>

<style>
	.g35 {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	.top {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
	}
	h1 {
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-page);
		line-height: var(--enc-font-line-height-tight);
		outline: none;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: var(--enc-space-lg);
	}
	/* 320 and 130 %: the title steps down, as You's. */
	@media (width <= 22.5em) {
		h1 {
			font-size: var(--enc-font-size-phone-title);
		}
	}
	@media (width < 64em) {
		:global(html[data-text='130']) h1 {
			font-size: var(--enc-font-size-phone-title);
		}
	}
	/* 320 at 130 %: tighter gaps and no top inset, so Buzz and Bigger text stay clear of the Now bar at body text's
	   17 px and 1.55 (G-35-AT-01, #2705). Below 22.5em: 360 keeps its spacing. */
	@media (width < 22.5em) {
		:global(html[data-text='130']) :is(.g35, .body) {
			gap: var(--enc-space-sm);
		}
		:global(html[data-text='130']) .g35 {
			padding-top: 0;
		}
	}
	/* Tablet: the settings column, 1.8 phones, centred. Wide: at the content column's left edge, the title larger. */
	@media (width > 37.5em) {
		.g35 {
			width: 100%;
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-base) * 2);
			margin-inline: auto;
		}
	}
	@media (width >= 64em) {
		.g35 {
			max-width: calc(var(--enc-size-phone) * 1.8 + var(--enc-space-xl) * 2);
			margin-inline: 0;
			padding-inline: var(--enc-space-xl);
		}
		h1 {
			font-size: var(--enc-font-size-phone-display);
		}
	}
</style>
