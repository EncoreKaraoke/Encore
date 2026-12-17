<!-- G-26 Key and guide, the sheet Singing's "Key and guide" opens (a shallow entry over /turn). The song, the key
  and the guide voice, then Done. Each change is sent at once and the value
  follows the store, so a partner's change shows here too. Key waits while the TV can't change it, the guide while
  the song has none, and both while the phone is offline; Done always works. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import type { SongView } from '$lib/party/types';
	import { Button } from '$lib/components/ui/button';
	import ResponsiveSheet from '$lib/components/enc/sheet/ResponsiveSheet.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import Alert from '$lib/components/enc/icons/Alert.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import Tag from '$lib/components/enc/tag/Tag.svelte';
	import KeyUp from '$lib/components/enc/icons/KeyUp.svelte';
	import Guide from '$lib/components/enc/icons/Guide.svelte';
	import KeyStepper from './KeyStepper.svelte';
	import GuideSwitch from './GuideSwitch.svelte';
	import InfoPop from '$lib/components/enc/disclosure/InfoPop.svelte';
	import TurnSong from './TurnSong.svelte';
	import { guideName } from './turnState';

	interface Props {
		open: boolean;
		song: SongView;
		/** The key shown: the turn's own, or on a TV that can't change it the key its file was made in (#5645). */
		keyShift: number;
		guideLevel: number | null;
		/** #5645 `party.keyChange` isn't `off`: the TV shifts the key, or a worker makes it. */
		canKey: boolean;
		/** #5645: the key set, while the box makes it (the room hears the old one until then). */
		keyMaking?: number;
		/** #5645: the key set, which the box couldn't make (the stepper shows the key heard). */
		keyUnmade?: number;
		/** The song has a guide voice to mix in. */
		hasGuide: boolean;
		offline: boolean;
		onkey: (keyShift: number) => void;
		onguide: (level: number) => void;
		onclose: () => void;
		/** False for the guide alone (a waiting turn's joined partner: the preset is the singer's, DL-BLD-188). */
		showKey?: boolean;
		/** The line under the controls: the singer's "We'll use these…" by default; someone else's song says the singer
		 *  will see it was you (DL-BLD-184); null for none (a partner's turn isn't remembered, #5374). */
		note?: string | null;
		/** G-26 §5: who else set the key or the guide on your own song ("Theo changed this."). */
		keyBy?: string;
		guideBy?: string;
		/** Who sings it, ahead of the artist: "Theo", "You", "Priya + you" (B3, B7, B9). */
		who?: string;
	}
	let {
		open,
		song,
		keyShift,
		guideLevel,
		canKey,
		keyMaking,
		keyUnmade,
		hasGuide,
		offline,
		onkey,
		onguide,
		onclose,
		showKey = true,
		note,
		keyBy,
		guideBy,
		who
	}: Props = $props();
	const noteText = $derived(note === undefined ? t.turn.sound.remember(song.title) : note);

	const s = t.turn.sound;
	const LEVEL = { off: 0, low: 0.5, full: 1 } as const;
	// S-01 §6 (#5130): offline is the controls' `offline` (aria-disabled, a tap toasts), with no line beside them.
	const keyWhy = $derived(!canKey ? s.keyOff : undefined);
	const guideWhy = $derived(!hasGuide ? s.guideOff : undefined);
	const keyId = $props.id();
	const guideId = `${keyId}-guide`;
</script>

<!-- The partner's sheet is titled Guide voice (#5337): its (i) follows the title, the one place the feature is told (R5-36). -->
{#snippet guideInfo()}<InfoPop bare label={s.guide} about={t.state.aboutIt} text={s.guideHint} />{/snippet}

<ResponsiveSheet
	open={open}
	title={showKey ? s.title : s.guide}
	size="auto"
	onclose={onclose}
	aria-description={s.label}
	data-region="sound-sheet"
	tag={showKey ? undefined : guideInfo}
>
	<div class="body">
		<TurnSong song={song} who={who} />
		<!-- The prototype's `.ctlab`: key-up for Key, the guide wave for Guide voice. No hint beside Key (R5-31); Guide
		  voice's sentence is its (i) popover (R5-36, P1). -->
		{#if showKey}
			<section class="block">
				<h3 id={keyId} class="lab"><KeyUp aria-hidden="true" />{s.key}</h3>
				<KeyStepper
					value={keyShift}
					min={-4}
					max={4}
					onchange={onkey}
					disabled={!!keyWhy}
					disabledReason={keyWhy}
					offline={offline && !keyWhy}
				/>
				{#if keyUnmade !== undefined}
					<span class="keytag" data-region="sound-key-made" role="status"
						><Tag variant="warn" icon={Alert} label={t.turn.deck.keyUnmade(keyUnmade)} /></span
					>
				{:else if keyMaking !== undefined}
					<span class="keytag" data-region="sound-key-made" role="status"
						><Tag variant="neutral" label={t.turn.deck.keyMaking(keyMaking)} /></span
					>
				{/if}
				{#if keyBy}<p class="by" data-region="sound-key-by"><Info aria-hidden="true" />{s.changedBy(keyBy)}</p>{/if}
			</section>
		{/if}
		<section class="block">
			<!-- On the partner's sheet the title is Guide voice (#5337), so the block doesn't say it again. -->
			{#if showKey}<h3 class="lab">
					<Guide aria-hidden="true" /><InfoPop label={s.guide} text={s.guideHint} labelId={guideId} />
				</h3>{/if}
			<GuideSwitch
				aria-label={showKey ? undefined : s.guide}
				value={guideName(guideLevel)}
				onchange={(g) => onguide(LEVEL[g])}
				level={guideLevel}
				onlevel={onguide}
				disabled={!!guideWhy}
				disabledReason={guideWhy}
				offline={offline && !guideWhy}
				aria-labelledby={showKey ? guideId : undefined}
			/>
			{#if guideBy}<p class="by" data-region="sound-guide-by">
					<Info aria-hidden="true" />{s.changedBy(guideBy)}
				</p>{/if}
		</section>
		{#if noteText}<p class="note">{noteText}</p>{/if}
	</div>
	{#snippet footer()}
		<Button variant="primary" size="action" block onclick={onclose}
			><Check aria-hidden="true" />{t.room.addScreen.done}</Button
		>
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
	.keytag {
		justify-self: start;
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
	.lab > :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-add);
	}
	/* The popover's sentence opens on its own line under the label. */
	.lab :global(.dp-pop) {
		flex-basis: 100%;
		font-family: var(--enc-font-family-body);
		font-stretch: normal;
	}
	/* G-26 §5 (B7): "Theo changed this." under the control, in the info ink. */
	.by {
		display: flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-status-info-fg);
	}
	.by > :global(svg) {
		flex: none;
		width: var(--enc-size-icon-xs);
		height: var(--enc-size-icon-xs);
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
