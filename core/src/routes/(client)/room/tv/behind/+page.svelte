<!-- C-05 TV look: behind the lyrics (/room/tv/behind): what the TV draws behind the words, picked by picture (Song
  colours, One colour, Visualizer: D-44 `tvBehind`), and "Dim at late night" (`tvDimLate`). A picture saves on tap,
  shown at once and put back if the save fails (AR-22); the switch is a C13 row that does the same. In RoomShell with
  the `settings` control: locked, C-24's plate with every control off; offline the shell's fieldset turns them off and
  nothing is queued. At peak the pressed Song colours picture pulses, the page's one loop, never with reduced motion
  or a hidden page. See docs/FRONTEND.md#c-05-behind-the-lyrics. -->
<script lang="ts">
	import { onMount } from 'svelte';
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { RoomSettings, TvBehind } from '$lib/contract';
	import { device } from '$lib/client/device.svelte';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import PicturePicker from '$lib/client/room/PicturePicker.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { SaveHold } from '$lib/components/enc/save-hold.svelte';

	const k = t.room.behind;
	const settings = $derived(party.room?.settings ?? null);

	async function put(patch: Partial<RoomSettings>) {
		return api.put('/api/room/settings', { patch });
	}
	/** The switch row: a refusal throws, so the row rolls back and says Couldn't save (C-SET-01). */
	async function save(patch: Partial<RoomSettings>): Promise<void> {
		const res = await put(patch);
		if (!res.ok) throw res;
	}

	// The pictures: the tapped one shows at once and stays until the room's own value catches up (SaveHold); a failure
	// puts the room's back with the plate under the group. Only the latest pick settles the hold.
	const hold = new SaveHold<TvBehind>(() => settings?.tvBehind ?? 'beat');
	let failed = $state<TvBehind | null>(null);
	let saved = $state(false);
	let savedTimer: ReturnType<typeof setTimeout> | undefined;
	let latest = 0;
	const value = $derived(hold.value);
	async function pick(v: TvBehind): Promise<void> {
		failed = null;
		const mine = ++latest;
		hold.begin(v);
		const res = await put({ tvBehind: v });
		if (mine === latest) hold.settle(res.ok);
		if (res.ok) {
			saved = true;
			clearTimeout(savedTimer);
			savedTimer = setTimeout(() => (saved = false), 2_000);
			return;
		}
		saved = false;
		const host = party.room?.host ? (party.people.get(party.room.host.by.singerId)?.firstName ?? '') : '';
		if (res.code === 'locked') toast.fail(t.errors.locked(host || t.singer.host));
		else failed = v;
	}

	// §9: the pulse runs at peak on the pressed Song colours picture only, and never with reduced motion (the phone's
	// own setting or the OS's) or while the page is hidden.
	let osReduce = $state(false);
	let hidden = $state(false);
	onMount(() => {
		const mq = matchMedia('(prefers-reduced-motion: reduce)');
		const sync = () => {
			osReduce = mq.matches;
			hidden = document.hidden;
		};
		sync();
		mq.addEventListener('change', sync);
		document.addEventListener('visibilitychange', sync);
		return () => {
			mq.removeEventListener('change', sync);
			document.removeEventListener('visibilitychange', sync);
			clearTimeout(savedTimer);
		};
	});
	const pulse = $derived(party.room?.phase === 'peak' && !device.reduceMotion && !osReduce && !hidden);

	const options: { value: TvBehind; label: string; helper: string }[] = [
		{ value: 'beat', label: k.beat, helper: k.beatHelp },
		{ value: 'one', label: k.one, helper: k.oneHelp },
		{ value: 'viz', label: k.viz, helper: k.vizHelp }
	];
</script>

{#snippet picture(v: TvBehind, on: boolean)}
	<span class="look {v}" class:pulse={v === 'beat' && on && pulse} data-look={v}>
		{#if v === 'viz'}
			<span class="bars"
				>{#each [30, 60, 45, 75, 40] as h, i (i)}<i style:height="{h}%"></i>{/each}</span
			>
		{/if}
		<span class="lines"><i></i><i></i></span>
	</span>
{/snippet}

<RoomShell title={k.title} back="/room" control="settings" lockWhat={k.title.toLowerCase()} screen="C-05">
	{#if settings}
		<p class="intro">{k.intro}</p>
		<section class="pictures" data-region="behind-pictures">
			<PicturePicker label={k.groupLabel} value={value} options={options} picture={picture} onchange={pick} />
			{#if failed}
				<Alert variant="error" role="alert" data-plate="error"
					><AlertIcon aria-hidden="true" />
					<AlertTitle>{t.room.shell.saveFailed}</AlertTitle>
					<AlertDescription
						><Button variant="secondary" size="tap" onclick={() => failed && pick(failed)}>{t.state.tryAgain}</Button
						></AlertDescription
					>
				</Alert>
			{/if}
			<p class="saved" role="status">
				{#if saved}<Check aria-hidden="true" />{k.savedOnTv}{/if}
			</p>
		</section>
		<SettingsGroup title={k.nightHead}>
			<SettingsRow
				label={k.dimLate}
				helper={k.dimLateHelp}
				control={{ kind: 'toggle', checked: settings.tvDimLate, onchange: (v) => save({ tvDimLate: v }) }}
			/>
		</SettingsGroup>
	{/if}
</RoomShell>

<style>
	.intro {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.pictures {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.saved {
		display: flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		margin: 0;
		color: var(--enc-color-status-ok-fg);
		font-size: var(--enc-font-size-phone-small);
	}
	/* Only a save draws the line, as the prototype's; empty, the live region stays but takes no room. */
	.saved:empty {
		position: absolute;
	}
	.saved :global(svg) {
		width: var(--enc-size-icon-sm);
		height: var(--enc-size-icon-sm);
	}
	/* The pictures (C-05 §3): two light bars for the lyrics over the look's dim washes. */
	.look {
		position: absolute;
		inset: 0;
		display: block;
	}
	.look.beat {
		background:
			radial-gradient(circle at 25% 30%, var(--enc-color-sign-pink-dim), transparent 60%),
			radial-gradient(circle at 75% 70%, var(--enc-color-sign-cyan-dim), transparent 60%);
	}
	.look.one {
		background: radial-gradient(circle at 50% 50%, var(--enc-color-sign-lilac-dim), transparent 75%);
	}
	/* The beat: brightness on a pseudo-element's opacity, not a filter (DS-24). */
	.look.beat::after {
		content: '';
		position: absolute;
		inset: 0;
		background: inherit;
		opacity: 0;
	}
	.look.pulse::after {
		animation: beat var(--enc-motion-beat-default) var(--enc-motion-easing-out) infinite alternate;
	}
	@keyframes beat {
		to {
			opacity: 0.7;
		}
	}
	/* The bars fill the picture's foot, as the prototype's `.tvp.viz`. */
	.bars {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: flex-end;
		gap: var(--enc-space-3xs);
		padding: var(--enc-space-2xs);
	}
	.bars i {
		flex: 1;
		border-radius: var(--enc-radius-xs) var(--enc-radius-xs) 0 0;
		background: var(--enc-color-sign-cyan-dim);
	}
	.bars i:nth-child(2) {
		background: var(--enc-color-sign-pink-dim);
	}
	.bars i:nth-child(4) {
		background: var(--enc-color-sign-orange-dim);
	}
	/* The lyric bars across the picture's middle, as the prototype's `.tvp .lyl`. */
	.lines {
		position: absolute;
		inset: 30% 18% auto;
		display: grid;
		justify-items: center;
		gap: var(--enc-space-3xs);
	}
	.lines i {
		display: block;
		width: 100%;
		height: var(--enc-space-2xs);
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-paper-rice);
	}
	.lines i + i {
		width: 70%;
		background: var(--enc-color-paper-haze);
	}
</style>
