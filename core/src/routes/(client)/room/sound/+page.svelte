<!-- C-03 Sound and output (/room/sound): the test sound (the one check that needs a person, "Did you hear it?") as one
  block, then where sound plays and the guide voice new turns start with, each a C13 segmented row that saves on
  change (C-SET-01). No Song intro row: nothing plays it (#3564). In RoomShell with the `settings` control, so a locked page shows C-24's plate with
  every control off, the test included (it stays open on Ready for tonight); offline the shell's fieldset turns them
  off too. No Quality ceiling here: it's the admin's (A-09, D-31). See docs/FRONTEND.md#c-03-sound-and-output. -->
<script lang="ts">
	import { tick, type Component } from 'svelte';
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { RoomSettings } from '$lib/party/phone-view';
	import { toast } from '$lib/components/enc/toast/toast';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Alert, AlertDescription, AlertTitle } from '$lib/components/ui/alert';
	import { Skeleton } from '$lib/components/ui/skeleton';
	import { Spinner } from '$lib/components/ui/spinner';
	import Tag, { type TagVariant } from '$lib/components/enc/tag/Tag.svelte';
	import AlertIcon from '$lib/components/enc/icons/Alert.svelte';
	import CheckIcon from '$lib/components/enc/icons/Check.svelte';
	import Clock from '$lib/components/enc/icons/Clock.svelte';
	import Info from '$lib/components/enc/icons/Info.svelte';
	import {
		LEVEL,
		PLAYING_MS,
		answerSpent,
		guideOf,
		playBlocked,
		testBlock,
		whereOf,
		type GuideStep
	} from '$lib/client/room/sound';

	const k = t.room.sound;
	const p = t.room.check;
	const room = $derived(party.room);
	const settings = $derived(room?.settings ?? null);
	const sound = $derived(room?.checks.find((c) => c.id === 'sound'));
	const where = $derived(whereOf(settings));

	// UI only (AR-11): whether the test ran from this page, and this page's last answer.
	let tested = $state(false);
	let lastHeard = $state<boolean | null>(null);
	let sending = $state(false);
	let playing = $state(false);
	let playTimer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(playTimer));
	const block = $derived(testBlock(sound, { tested, lastHeard, playing }));
	// Once the check is Ready, the output changes or another phone tests, this page's answer is spent (#4936).
	let heardOn: string | undefined;
	let prevState: string | undefined;
	$effect(() => {
		const next = sound?.state;
		if (lastHeard !== null && answerSpent(prevState as typeof next, next, settings?.audioOutput === heardOn))
			lastHeard = null;
		prevState = next;
	});

	const offline = $derived(party.connection !== 'online');
	const locked = $derived(party.me?.capabilities.settings === 'locked');
	const why = $derived(
		playBlocked({
			offline,
			locked,
			tv: party.tv,
			tvLine: room?.checks.find((c) => c.id === 'tv')?.line,
			now: party.now
		})
	);

	const TAGS: Record<string, { variant: TagVariant; icon: Component; label: string }> = {
		ready: { variant: 'ok', icon: CheckIcon, label: p.pill.ready },
		'not-ready': { variant: 'no', icon: AlertIcon, label: p.pill.notReady },
		'needs-you': { variant: 'warn', icon: Info, label: p.pill.needsYou },
		checking: { variant: 'info', icon: Spinner, label: p.pill.checking },
		skipped: { variant: 'neutral', icon: Clock, label: p.pill.skipped }
	};
	const tag = $derived(sound ? TAGS[sound.hiddenForRoom ? 'skipped' : sound.state] : null);

	let section = $state<HTMLElement | null>(null);
	const focusIn = async (selector: string) => {
		await tick();
		section?.querySelector<HTMLElement>(selector)?.focus();
	};
	// When the Ask block appears, focus moves to Yes; after an answer, to the button of the block that replaces it
	// (C-03 §6).
	let answered = $state(false);
	$effect(() => {
		if (block === 'ask') void focusIn('[data-act="yes"]');
		else if (answered && (block === 'no' || block === 'works')) {
			answered = false;
			void focusIn('[data-act="play"]');
		}
	});

	async function play(): Promise<void> {
		if (sending || why) return;
		sending = true;
		const res = await api.post('/api/room/checks/sound/test', {});
		sending = false;
		if (!res.ok) return void toast.fail(res.code === 'cooldown' ? k.test.busy : t.state.couldntSave);
		tested = true;
		lastHeard = null;
		playing = true;
		clearTimeout(playTimer);
		playTimer = setTimeout(() => (playing = false), PLAYING_MS);
	}

	async function answer(heard: boolean): Promise<void> {
		if (sending) return;
		sending = true;
		const res = await api.post('/api/room/checks/sound/heard', { heard });
		sending = false;
		if (!res.ok) {
			// `stale`: the output changed since the test (#5034), so the page offers the test again.
			if (res.code === 'stale') tested = false;
			return void toast.fail(t.state.couldntSave);
		}
		tested = false;
		heardOn = settings?.audioOutput;
		lastHeard = heard;
		answered = true;
		if (heard) toast.info(t.toast.check.ready(p.sound.name), { durationMs: 2500 });
	}

	/** One field per change; a refusal throws, so the row rolls back and says Couldn't save (C-SET-01). */
	async function save(patch: Partial<RoomSettings>): Promise<void> {
		const res = await api.put('/api/room/settings', { patch });
		if (!res.ok) throw res;
	}
</script>

{#snippet playButton(label: string, variant: 'primary' | 'secondary')}
	<Button
		variant={variant}
		size="action"
		block
		data-act="play"
		loading={sending}
		loadingLabel={k.test.playingShort}
		disabled={!!why}
		disabledReason={why}
		onclick={() => void play()}>{label}</Button
	>
{/snippet}

<RoomShell title={t.room.areas.sound} back="/room" control="settings" lockWhat={t.room.areas.sound} screen="C-03">
	{#if !room || !settings}
		<div class="skel" aria-hidden="true">
			<Skeleton variant="cover" />
			{#each { length: 3 }, i (i)}<Skeleton variant="cover" />{/each}
		</div>
	{:else}
		<section class="test" aria-labelledby="sndt" data-region="sound-test" bind:this={section}>
			<div class="lbl">
				<h2 id="sndt">{k.test.heading}</h2>
				{#if tag}<Tag variant={tag.variant} icon={tag.icon} label={tag.label} />{/if}
			</div>
			{#if block === 'playing'}
				<p class="box playing" role="status"><Spinner aria-hidden="true" />{k.test.playing(where)}</p>
			{:else if block === 'ask'}
				<div class="box ask" role="group" aria-labelledby="sndq">
					<div class="lbl">
						<Tag variant="warn" icon={Info} label={p.pill.needsYou} />
						<strong id="sndq">{t.room.check.sound.not}</strong>
					</div>
					<p>{k.test.askLine(where)}</p>
					<div class="twin">
						<Button variant="ok" size="tap" data-act="yes" disabled={sending} onclick={() => void answer(true)}
							>{p.heard}</Button
						>
						<Button variant="quiet" size="tap" disabled={sending} onclick={() => void answer(false)}
							>{k.test.noSound}</Button
						>
					</div>
				</div>
			{:else if block === 'no'}
				<Alert variant="error" role="alert" data-plate="no">
					<AlertIcon aria-hidden="true" />
					<AlertTitle>{k.test.noTitle(where)}</AlertTitle>
					<AlertDescription>{k.test.noBody}</AlertDescription>
				</Alert>
				{@render playButton(k.test.again, 'primary')}
			{:else if block === 'works'}
				<!-- The section's Ready tag says it works; only Play stays (#3548). -->
				{@render playButton(k.test.play, 'secondary')}
			{:else}
				<!-- A standing state on arrival, not news: no alert role, so it isn't read out over the page (#4686). -->
				<Alert variant="warn" role={null} data-plate="unchecked">
					<Info aria-hidden="true" />
					<AlertDescription><strong>{k.test.uncheckedTitle}</strong></AlertDescription>
				</Alert>
				{@render playButton(k.test.play, 'primary')}
			{/if}
		</section>

		<section class="rows" data-region="sound-settings">
			<SettingsGroup title={k.group.output}>
				<SettingsRow
					label={k.out.label}
					info={k.out.info}
					control={{
						kind: 'segmented',
						value: settings.audioOutput,
						options: [
							{ value: 'tv', label: t.room.check.tv.name },
							{ value: 'soundbar', label: t.room.areas.soundValue.soundbar },
							{ value: 'box', label: t.room.areas.group.box }
						],
						onchange: (v) => save({ audioOutput: v as RoomSettings['audioOutput'] })
					}}
				/>
			</SettingsGroup>
			<SettingsGroup title={k.group.every}>
				<SettingsRow
					label={t.turn.sound.guide}
					info={k.guide.info}
					control={{
						kind: 'segmented',
						value: guideOf(settings.guideLevelDefault),
						options: [
							{ value: 'off', label: t.turn.guide.off },
							{ value: 'low', label: t.turn.guide.low },
							{ value: 'high', label: t.turn.guide.full }
						],
						onchange: (v) => save({ guideLevelDefault: LEVEL[v as GuideStep] })
					}}
				/>
			</SettingsGroup>
		</section>
	{/if}
</RoomShell>

<style>
	.skel,
	.test,
	.rows {
		display: grid;
		gap: var(--enc-space-sm);
	}
	.rows {
		gap: var(--enc-space-lg);
	}
	/* The prototype's `section.grp` has no gap: only its `.lbl` is `sm` above the plate, and Play sits under the plate. */
	.test {
		gap: 0;
	}
	.skel :global(*) {
		block-size: var(--enc-size-row);
	}
	.lbl {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-xs) var(--enc-space-sm);
	}
	/* The prototype's `.lbl`: the section's tag sits at the row's far end, on the heading's baseline. */
	.test > .lbl {
		align-items: baseline;
		justify-content: space-between;
		gap: var(--enc-space-sm);
		margin-block-end: var(--enc-space-sm);
	}
	/* The prototype's `.lbl h3`: the title size, bold, untracked (an h3 has no tracking; the app's h2 would). */
	h2 {
		margin: 0;
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
		letter-spacing: normal;
	}
	/* The prototype's plates are a flex row: the icon beside one line of text at the body's line height, with no
	   second grid row (and its gap) under it. */
	.test > :global([data-slot='alert'] > svg) {
		grid-row: auto;
	}
	.test > :global([data-slot='alert'] [data-slot='alert-description']) {
		line-height: inherit;
	}
	.box {
		display: grid;
		gap: var(--enc-space-xs);
		margin: 0;
		padding: var(--enc-space-md);
		border-radius: var(--enc-radius-row);
	}
	.box p {
		margin: 0;
	}
	.playing {
		display: flex;
		align-items: center;
		gap: var(--enc-space-sm);
		border: var(--enc-border-line) solid var(--enc-color-status-info-fg);
	}
	.playing :global(svg) {
		flex: none;
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
	}
	.ask {
		border: var(--enc-border-line) dashed var(--enc-color-status-warn-fg);
	}
	.twin {
		display: flex;
		flex-wrap: wrap;
		gap: var(--enc-space-xs);
	}
	.twin > :global(*) {
		flex: 1 1 0;
	}
</style>
