<!-- G-26 Sound: key and guide, the sheet Singing's "Key and guide" opens (a shallow entry over /turn). The song, the
  key (higher or lower than the record) and the guide voice, then Done. Each change is sent at once and the value
  follows the store, so a partner's change shows here too. Key waits while the TV can't change it, the guide while
  the song has none, and both while the phone is offline; Done always works. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { SongView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import KeyUp from '$lib/components/enc/icons/KeyUp.svelte';
	import Guide from '$lib/components/enc/icons/Guide.svelte';
	import KeyStepper from './KeyStepper.svelte';
	import GuideSwitch from './GuideSwitch.svelte';
	import TurnSong from './TurnSong.svelte';
	import { guideName } from './turnState';

	interface Props {
		open: boolean;
		song: SongView;
		keyShift: number;
		guideLevel: number | null;
		/** D-37 `now.canKey`: this TV can change the key. */
		canKey: boolean;
		/** The song has a guide voice to mix in. */
		hasGuide: boolean;
		offline: boolean;
		onkey: (keyShift: number) => void;
		onguide: (level: number) => void;
		onclose: () => void;
	}
	let { open, song, keyShift, guideLevel, canKey, hasGuide, offline, onkey, onguide, onclose }: Props = $props();

	const s = t.turn.sound;
	const LEVEL = { off: 0, low: 0.5, full: 1 } as const;
	const keyWhy = $derived(offline ? t.state.conn.wait : !canKey ? s.keyOff : undefined);
	const guideWhy = $derived(offline ? t.state.conn.wait : !hasGuide ? s.guideOff : undefined);
	const keyId = $props.id();
	const guideId = `${keyId}-guide`;
</script>

<ResponsiveSheet
	open={open}
	title={s.title}
	subtitle={s.subtitle}
	size="auto"
	onclose={onclose}
	aria-description={s.label}
	data-ui="enc"
	data-region="sound-sheet"
>
	<div class="body">
		<TurnSong song={song} />
		<!-- The prototype's `.ctlab`: key-up for Key, the guide wave for Guide voice, each hint small beside its label. -->
		<section class="block">
			<h3 id={keyId} class="lab"><KeyUp aria-hidden="true" />{s.key} <small>{s.keyHint}</small></h3>
			<KeyStepper value={keyShift} min={-4} max={4} onchange={onkey} disabled={!!keyWhy} disabledReason={keyWhy} />
		</section>
		<section class="block">
			<h3 id={guideId} class="lab"><Guide aria-hidden="true" />{s.guide} <small>{s.guideHint}</small></h3>
			<GuideSwitch
				value={guideName(guideLevel)}
				onchange={(g) => onguide(LEVEL[g])}
				disabled={!!guideWhy}
				disabledReason={guideWhy}
				aria-labelledby={guideId}
			/>
		</section>
		<p class="note">{s.remember(song.title)}</p>
	</div>
	{#snippet footer()}
		<Button variant="primary" size="action" block onclick={onclose}><Check aria-hidden="true" />{s.done}</Button>
	{/snippet}
</ResponsiveSheet>

<style>
	/* The prototype's `.sbody`: `base` between the song, its two controls and the note. */
	.body {
		display: grid;
		gap: var(--enc-space-base);
	}
	.block {
		display: grid;
		gap: var(--enc-space-2xs);
	}
	.lab {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-2xs);
		margin: 0;
		/* A paragraph's line, as the prototype's `p.ctlab`, not a heading's tight one. */
		line-height: var(--enc-font-line-height-body);
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-label);
	}
	.lab :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-add);
	}
	.lab small {
		font-family: var(--enc-font-family-body);
		font-stretch: normal;
		font-weight: var(--enc-font-weight-regular);
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-text-secondary);
	}
	/* The prototype's paragraph: the reading measure, wrapped pretty. */
	.note {
		margin: 0;
		max-width: var(--enc-size-measure);
		text-wrap: pretty;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
</style>
