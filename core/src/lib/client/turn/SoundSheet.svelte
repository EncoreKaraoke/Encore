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
	import Key from '$lib/components/enc/icons/Key.svelte';
	import Mic from '$lib/components/enc/icons/Mic.svelte';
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
		<section class="block">
			<h3 id={keyId} class="lab"><Key aria-hidden="true" />{s.key}</h3>
			<p class="hint">{s.keyHint}</p>
			<KeyStepper value={keyShift} min={-4} max={4} onchange={onkey} disabled={!!keyWhy} disabledReason={keyWhy} />
		</section>
		<section class="block">
			<h3 id={guideId} class="lab"><Mic aria-hidden="true" />{s.guide}</h3>
			<p class="hint">{s.guideHint}</p>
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
	.body {
		display: grid;
		gap: var(--enc-space-lg);
	}
	.block {
		display: grid;
		gap: var(--enc-space-xs);
	}
	.lab {
		display: flex;
		align-items: center;
		gap: var(--enc-space-xs);
		margin: 0;
		font-family: var(--enc-font-family-sign);
		font-weight: var(--enc-font-weight-bold);
		font-size: var(--enc-font-size-phone-label);
	}
	.lab :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
		color: var(--enc-color-accent-add);
	}
	.hint {
		margin: 0;
		font-size: var(--enc-font-size-phone-min);
		color: var(--enc-color-text-secondary);
	}
	.note {
		margin: 0;
		font-size: var(--enc-font-size-phone-small);
		color: var(--enc-color-text-secondary);
	}
</style>
