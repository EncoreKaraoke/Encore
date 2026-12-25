<!-- The Cheers picker (NEW-01, now.md `cheers`), pushed from Now's ⋯: the five built-ins, the emoji with their search, and
  "Stickers · coming later". One tap sends and returns to Now, where the toast says "Sent" (AT-BE-10). -->
<script lang="ts">
	import type { Component } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import type { SentCheer } from '$lib/party/types';
	import { hasAppEntryBefore } from '$lib/client/shell/back';
	import EncPushPage from '$lib/client/shell/push/EncPushPage.svelte';
	import { inCanvas } from '$lib/components/enc/canvas';
	import Back from '$lib/components/enc/icons/Back.svelte';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import Flame from '$lib/components/enc/icons/Flame.svelte';
	import Heart from '$lib/components/enc/icons/Heart.svelte';
	import Restart from '$lib/components/enc/icons/Restart.svelte';
	import Search from '$lib/components/enc/icons/Search.svelte';
	import Star from '$lib/components/enc/icons/Star.svelte';
	import { cheerLabel } from './cheer-row';
	import { searchEmoji } from './emoji';
	import { sendCheer } from './send';
	import { useCheerCooldown } from './useCheerCooldown.svelte';

	const BUILT_IN: { kind: Exclude<SentCheer['kind'], 'emoji'>; Icon: Component }[] = [
		{ kind: 'clap', Icon: Clap },
		{ kind: 'love', Icon: Heart },
		{ kind: 'fire', Icon: Flame },
		{ kind: 'star', Icon: Star },
		{ kind: 'again', Icon: Restart }
	];

	const canvas = inCanvas();
	let query = $state('');
	const found = $derived(searchEmoji(query));
	const cooldown = useCheerCooldown();
	// As Now's row: nothing to cheer with the room's cheers off, before the singer's Start, offline, or your own song.
	const meId = $derived(party.me?.singerId);
	const can = $derived(
		!!party.now &&
			party.connection === 'online' &&
			party.room?.settings.tvOnScreen.cheers !== false &&
			party.now.state !== 'intro' &&
			party.now.singer.singerId !== meId &&
			party.now.partner?.singerId !== meId
	);

	function back() {
		if (hasAppEntryBefore()) history.back();
		else void goto(resolve('/now'), { replaceState: true });
	}
	function send(c: SentCheer) {
		if (!can || !cooldown.tap()) return;
		if (sendCheer(c)) back();
	}
	// Online with nothing to cheer (your own song, the intro, cheers off, nobody on stage): back to Now, which shows why,
	// instead of a screen of disabled buttons. Offline stays, the shell's connection line says why.
	let left = false;
	$effect(() => {
		if (left || !party.room || party.connection !== 'online' || can) return;
		left = true;
		back();
	});
</script>

{#snippet body()}
	<h2>{t.cheer.builtIn}</h2>
	<div class="built">
		{#each BUILT_IN as { kind, Icon } (kind)}
			<button type="button" class="c" disabled={!can} data-cheer={kind} onclick={() => send({ kind })}>
				<Icon aria-hidden="true" />{cheerLabel({ kind })}
			</button>
		{/each}
	</div>
	<h2>{t.cheer.emoji}</h2>
	<label class="field">
		<Search aria-hidden="true" />
		<input type="search" bind:value={query} placeholder={t.cheer.searchEmoji} aria-label={t.cheer.searchEmoji} />
	</label>
	<div class="grid">
		{#each found as emoji (emoji)}
			<button
				type="button"
				class="emo"
				disabled={!can}
				aria-label={t.cheer.sendEmoji(emoji)}
				onclick={() => send({ kind: 'emoji', emoji })}>{emoji}</button
			>
		{/each}
	</div>
	<h2>{t.cheer.stickersLater}</h2>
{/snippet}

<!-- ENC-NGW-008 (wide.md spot-cheers): on the canvas a centre page with the centre pages' Back and title. -->
{#if canvas}
	<EncPushPage title={t.cheer.pickerTitle} parent={resolve('/now')}>
		<div class="picker centre" data-region="cheers-picker">{@render body()}</div>
	</EncPushPage>
{:else}
	<main class="picker" data-region="cheers-picker">
		<header class="head">
			<button type="button" class="ib" aria-label={t.nav.back} onclick={back}><Back aria-hidden="true" /></button>
			<h1>{t.cheer.pickerTitle}</h1>
		</header>
		{@render body()}
	</main>
{/if}

<style>
	.picker {
		display: grid;
		align-content: start;
		gap: var(--enc-space-sm);
		padding: var(--enc-space-xs) var(--enc-space-base) var(--enc-space-xl);
		min-width: 0;
	}
	/* In the centre page the page's own column sets the edges, level with its title. */
	.picker.centre {
		padding: 0;
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap);
	}
	.head h1 {
		margin: 0;
		font-family: var(--enc-font-family-body);
		font-weight: var(--enc-font-weight-regular);
		font-size: var(--enc-font-size-phone-page);
	}
	.ib {
		appearance: none;
		display: grid;
		place-items: center;
		width: var(--enc-size-tap);
		height: var(--enc-size-tap);
		margin-inline-start: calc(-1 * var(--enc-space-xs));
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: transparent;
		color: var(--enc-color-text-primary);
		cursor: pointer;
	}
	.ib :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* The prototype's section labels: small caps, tracked. shortcut: font.size.phone.caps (GAP-5) has no token yet, so
	   phone.min stands in. */
	h2 {
		margin: var(--enc-space-sm) 0 0;
		font-family: var(--enc-font-family-body);
		font-weight: var(--enc-font-weight-regular);
		font-size: var(--enc-font-size-phone-min);
		letter-spacing: var(--enc-font-tracking-caps);
		text-transform: uppercase;
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's `.cheers` without a role: five tiles. */
	.built {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: var(--enc-space-xs);
	}
	.c {
		appearance: none;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--enc-space-3xs);
		min-width: 0;
		min-height: var(--enc-size-action);
		padding: var(--enc-space-2xs) var(--enc-space-3xs);
		border: 0;
		border-radius: var(--enc-radius-sm);
		background: none;
		color: var(--enc-color-text-primary);
		font: inherit;
		font-size: var(--enc-font-size-phone-small);
		line-height: var(--enc-font-line-height-snug);
		white-space: nowrap;
		cursor: pointer;
	}
	.c :global(svg) {
		width: var(--enc-size-icon);
		height: var(--enc-size-icon);
		color: var(--enc-color-accent-cheer);
	}
	.field {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-base);
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-surface-sunken);
		color: var(--enc-color-text-secondary);
	}
	.field :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		flex: none;
	}
	.field input {
		flex: 1;
		min-width: 0;
		border: 0;
		background: none;
		color: var(--enc-color-text-primary);
		font: inherit;
	}
	.field input:focus {
		outline: none;
	}
	.field:focus-within {
		outline: var(--enc-border-line) solid var(--enc-color-accent-focus);
		outline-offset: var(--enc-border-focus-offset);
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		gap: var(--enc-space-xs);
	}
	.emo {
		appearance: none;
		display: grid;
		place-items: center;
		min-height: var(--enc-size-tap);
		padding: 0;
		border: var(--enc-border-line) solid var(--enc-color-border-subtle);
		border-radius: var(--enc-radius-sm);
		background: var(--enc-color-surface-base);
		font-size: var(--enc-font-size-phone-heading);
		line-height: 1;
		cursor: pointer;
	}
	.c:disabled,
	.emo:disabled {
		cursor: default;
		opacity: var(--enc-opacity-disabled);
	}
</style>
