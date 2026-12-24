<!-- ENC-NGW-004 (r6 spot-ondeck, spot-prep): On deck's Key and Guide in the band, for your next turn. They are G-23's
  own `turn.prefs` (TurnPrefs), as On deck sets them, so the drawer's On deck and the band show one value. A joined
  partner has Guide alone, as on G-23. Under 64em Guide is one pill that opens On deck in the side panel, with its
  fine level. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { party } from '$lib/party/store.svelte';
	import { connectionBanner } from '$lib/client/state/useConnectionBanner.svelte';
	import { openDrawer } from '$lib/client/shell/history.svelte';
	import KeyStepper from '$lib/client/turn/KeyStepper.svelte';
	import GuideSwitch from '$lib/client/turn/GuideSwitch.svelte';
	import { guideName } from '$lib/client/turn/turnState';
	import { GUIDE_LEVEL, noGuideOf } from '$lib/client/turn/deck';
	import { TurnPrefs } from '$lib/client/turn/prefs.svelte';

	let { turnId, two = false }: { turnId: string; two?: boolean } = $props();

	const s = t.turn.sound;
	const offline = $derived(connectionBanner.showFor === 'offline');
	const prefs = new TurnPrefs(
		() => turnId,
		() => offline
	);
	const v = $derived(prefs.value);
	const turn = $derived(party.turns.get(turnId));
	const singer = $derived(party.turnView(turnId)?.singer.id);
	const partner = $derived(turn?.duet?.state === 'joined' && !!singer && singer !== party.me?.singerId);
	const canKey = $derived(party.keyChange !== 'off');
	const keyReady = $derived(turn?.madeKey !== undefined && turn.madeKey === v.keyShift);
	// No guide mix: the switch shows Off, dimmed with the reason (G-23).
	const guideWhy = $derived(noGuideOf(turn ? party.songs.get(turn.songId) : undefined) ? s.guideOff : undefined);
	const guide = $derived(guideWhy ? 'off' : guideName(v.guideLevel));
	const guideId = $props.id();
</script>

<div class="sound" data-region="deck-sound">
	{#if !partner}
		<div class="kg">
			<span class="k">{s.key}</span>
			<KeyStepper
				bare
				value={canKey || keyReady ? v.keyShift : 0}
				min={-4}
				max={4}
				onchange={(k) => prefs.set({ keyShift: k })}
				disabled={!canKey}
				disabledReason={canKey ? undefined : s.keyOff}
				offline={offline && canKey}
			/>
		</div>
	{/if}
	{#if two}
		{@const word = t.turn.guide[guide]}
		<button type="button" class="gpill" aria-label={t.wide.guideChange(word)} onclick={() => openDrawer('deck')}
			>{t.wide.guidePill(word)}</button
		>
	{:else}
		<div class="kg">
			<span class="k" id={guideId}>{s.guideShort}</span>
			<GuideSwitch
				aria-labelledby={guideId}
				value={guide}
				onchange={(g) => prefs.set({ guideLevel: GUIDE_LEVEL[g] })}
				level={guideWhy ? 0 : v.guideLevel}
				disabled={!!guideWhy}
				disabledReason={guideWhy}
				offline={offline && !guideWhy}
			/>
		</div>
	{/if}
</div>

<style>
	/* As NowSound's band row (r6 `.bctl .kgrow`): each word beside its control. */
	.sound {
		display: flex;
		align-items: center;
		gap: var(--enc-space-md);
	}
	.kg {
		display: grid;
		grid-template-columns: auto auto;
		align-items: center;
		gap: var(--enc-space-sm);
	}
	.k {
		font-size: var(--enc-font-size-phone-body);
		color: var(--enc-color-text-secondary);
	}
	.kg :global(.stepper) {
		width: calc(2 * var(--enc-size-tap) + 4.5rem);
	}
	/* r6 canvas.css `.gpill`: the lilac pill, so it reads as a control on the band, not as text. */
	.gpill {
		appearance: none;
		min-height: var(--enc-size-tap);
		padding: 0 var(--enc-space-md);
		border: 0;
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-neon-lilac-dim);
		color: var(--enc-color-neon-lilac-tube);
		font: inherit;
		font-family: var(--enc-font-family-sign);
		font-size: var(--enc-font-size-phone-small);
		white-space: nowrap;
		cursor: pointer;
	}
</style>
