<!-- C-04 TV look: lyrics (/room/tv/lyrics): a sticky picture of the TV, then how the words light up (by picture), the
  words' size, letters, case and lines around, the reading and English under them (#3542), and the timing for
  every song. Each control saves one field of `tvLyrics`, or one reading switch, on change (C-SET-01, D-44) and the preview redraws at once; "Saved · on the TV now" follows each save. In
  RoomShell with the `settings` control, so a locked page shows C-24's plate with every control off; offline the
  shell's fieldset turns them off too. See docs/FRONTEND.md#c-04-tv-look-lyrics. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { ApiError, RoomSettingsPatch, TvLyricsSettings } from '$lib/party/phone-view';
	import { errorCopy } from '$lib/copy/errors';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import TvPreview from '$lib/client/room/TvPreview.svelte';
	import PicturePicker from '$lib/client/room/PicturePicker.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import Check from '$lib/components/enc/icons/Check.svelte';
	import { toast } from '$lib/components/enc/toast/toast';
	import { SaveHold } from '$lib/components/enc/save-hold.svelte';
	import { nudgeText, signedSeconds } from '$lib/client/room/tv-lyrics';

	const k = t.room.tvLyrics;
	const room = $derived(party.room?.settings ?? null);
	const lyr = $derived(room?.tvLyrics ?? null);
	const singer = $derived(
		(party.now && party.personView(party.now.singer.singerId)) ||
			(party.me && party.personView(party.me.singerId)) ||
			null
	);

	// "Saved · on the TV now" for 2 s after any save on this page (C-04 §3).
	let savedAt = $state(0);
	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => () => clearTimeout(timer));

	// The preview and Timing's line: each field changed here shows at once and holds until the room's value catches up,
	// as its row does, so the picture and the rows end together (C-06's, #5127).
	type Field = Exclude<keyof TvLyricsSettings, 'style'>;
	const held = <F extends Field>(f: F) => new SaveHold<TvLyricsSettings[F] | undefined>(() => lyr?.[f]);
	const holds = {
		size: held('size'),
		font: held('font'),
		caps: held('caps'),
		lines: held('lines'),
		nudge: held('nudge')
	};
	const seen = $derived(
		lyr
			? {
					...lyr,
					size: holds.size.value ?? lyr.size,
					font: holds.font.value ?? lyr.font,
					caps: holds.caps.value ?? lyr.caps,
					lines: holds.lines.value ?? lyr.lines,
					nudge: holds.nudge.value ?? lyr.nudge
				}
			: null
	);
	const latestOf: Partial<Record<Field, number>> = {};

	/** One field of `tvLyrics` per change; a refusal throws, so the control rolls back with Couldn't save. Only the
	 *  field's latest save settles its hold. */
	async function save<F extends Field>(field: F, value: TvLyricsSettings[F]): Promise<void> {
		const hold = holds[field] as SaveHold<TvLyricsSettings[F] | undefined>;
		const mine = (latestOf[field] = (latestOf[field] ?? 0) + 1);
		hold.begin(value);
		try {
			await put({ tvLyrics: { [field]: value } });
			if (mine === latestOf[field]) hold.settle(true);
		} catch (e) {
			if (mine === latestOf[field]) hold.settle(false);
			throw e;
		}
	}
	async function put(patch: RoomSettingsPatch): Promise<void> {
		const res = await api.put('/api/room/settings', { patch });
		if (!res.ok) throw res;
		savedAt = Date.now();
		clearTimeout(timer);
		timer = setTimeout(() => (savedAt = 0), 2000);
	}

	// The picked style shows at once and stays until the room's own value catches up, a quick Fill → Bounce → Line
	// included (SaveHold); a refusal puts the room's back (C-SET-01). Only the latest pick settles the hold.
	const hold = new SaveHold<TvLyricsSettings['style']>(() => lyr?.style ?? 'fill');
	const style = $derived(hold.value);
	let latest = 0;
	async function pick(v: TvLyricsSettings['style']): Promise<void> {
		if (!lyr || v === style) return;
		const mine = ++latest;
		hold.begin(v);
		try {
			await put({ tvLyrics: { style: v } });
			if (mine === latest) hold.settle(true);
		} catch (e) {
			if (mine === latest) hold.settle(false);
			const locked = (e as { code?: string }).code === 'locked';
			toast.fail(locked ? errorCopy(e as ApiError, (id) => party.people.get(id)?.firstName) : t.state.couldntSaveShort);
		}
	}
</script>

{#snippet picture(s: TvLyricsSettings['style'])}
	<span class="lpic {s}"><b></b><b></b><b></b></span>
{/snippet}

<RoomShell title={t.room.areas.lyrics} back="/room" control="settings" lockWhat={t.room.areas.lyrics} screen="C-04">
	{#if lyr}
		<div class="stick" data-region="tv-preview"><TvPreview lyr={{ ...(seen ?? lyr), style }} singer={singer} /></div>
		<!-- Mounted empty, so a screen reader hears it when it fills (C-05's, #5127). -->
		<p class="saved" role="status">
			{#if savedAt}<Check aria-hidden="true" />{t.room.behind.savedOnTv}{/if}
		</p>
		<section class="grp" aria-labelledby="lyst">
			<h3 id="lyst">{k.styleHead}</h3>
			<PicturePicker
				labelledby="lyst"
				value={style}
				options={[
					{ value: 'fill', label: k.style.fill },
					{ value: 'bounce', label: k.style.bounce },
					{ value: 'line', label: k.style.line }
				]}
				picture={picture}
				width="calc(var(--enc-size-tile-rail) * 0.8)"
				onchange={(v) => void pick(v)}
			/>
		</section>
		<SettingsGroup title={k.wordsHead}>
			<SettingsRow
				label={k.size.label}
				control={{
					kind: 'segmented',
					value: lyr.size,
					options: [
						{ value: 'big', label: k.size.big },
						{ value: 'bigger', label: k.size.bigger },
						{ value: 'huge', label: k.size.huge }
					],
					onchange: (v) => save('size', v as TvLyricsSettings['size'])
				}}
			/>
			<SettingsRow
				label={k.font.label}
				control={{
					kind: 'segmented',
					value: lyr.font,
					options: [
						{ value: 'sign', label: k.font.sign },
						{ value: 'plain', label: k.font.plain }
					],
					onchange: (v) => save('font', v as TvLyricsSettings['font'])
				}}
			/>
			<SettingsRow
				label={k.caps.label}
				control={{
					kind: 'segmented',
					value: lyr.caps,
					options: [
						{ value: 'as', label: k.caps.as },
						{ value: 'caps', label: k.caps.caps }
					],
					onchange: (v) => save('caps', v as TvLyricsSettings['caps'])
				}}
			/>
			<SettingsRow
				label={k.lines.label}
				control={{
					kind: 'segmented',
					value: lyr.lines,
					options: [
						{ value: '0', label: k.lines.none },
						{ value: '1', label: k.lines.one },
						{ value: '2', label: k.lines.two }
					],
					onchange: (v) => save('lines', v as TvLyricsSettings['lines'])
				}}
			/>
		</SettingsGroup>
		{#if room}
			<div data-region="lyrics-reading">
				<SettingsGroup title={k.readingHead}>
					<SettingsRow
						label={k.reading.label}
						control={{
							kind: 'toggle',
							checked: room.lyricsRomanization,
							onchange: (v) => put({ lyricsRomanization: v })
						}}
					/>
					<SettingsRow
						label={k.translation.label}
						control={{
							kind: 'toggle',
							checked: room.lyricsTranslation,
							onchange: (v) => put({ lyricsTranslation: v })
						}}
					/>
				</SettingsGroup>
			</div>
		{/if}
		<div class="tmg">
			<SettingsGroup title={k.timingHead}>
				<!-- The stepper counts tenths, so ±0.1 never drifts in floating point and ±1.0 is exact. -->
				<SettingsRow
					label={k.timing}
					control={{
						kind: 'stepper',
						value: Math.round(lyr.nudge * 10),
						min: -10,
						max: 10,
						format: (n) => signedSeconds(n / 10),
						sub: nudgeText(seen?.nudge ?? lyr.nudge),
						decLabel: k.earlier,
						incLabel: k.later,
						minReason: k.earliest,
						maxReason: k.latest,
						onchange: (n) => save('nudge', n / 10)
					}}
				/>
			</SettingsGroup>
		</div>
	{/if}
</RoomShell>

<style>
	.saved {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
	.stick {
		position: sticky;
		inset-block-start: calc(var(--enc-space-xs) * -1);
		z-index: 3;
		padding-block: var(--enc-space-xs);
		background: var(--enc-phase-bg);
	}
	.saved {
		display: flex;
		align-items: center;
		gap: var(--enc-space-2xs);
		color: var(--enc-color-status-ok-fg);
	}
	/* Empty, it takes no row of the page's grid. */
	.saved:empty {
		position: absolute;
	}
	.saved :global(svg) {
		inline-size: var(--enc-size-icon-sm);
		block-size: var(--enc-size-icon-sm);
	}
	.grp {
		display: grid;
		gap: var(--enc-space-sm);
	}
	/* The prototype's `.lbl h3` and `.pict b`: sign-face headings and picture names. */
	h3,
	.tmg :global(.setgrp h3) {
		margin: 0;
		color: var(--enc-color-text-primary);
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-title);
		font-weight: var(--enc-font-weight-bold);
		line-height: var(--enc-font-line-height-tight);
	}
	.grp :global(.pic b) {
		font-family: var(--enc-font-family-sign);
		font-stretch: condensed;
		font-size: var(--enc-font-size-phone-label);
		font-weight: var(--enc-font-weight-bold);
	}
	/* Inside PicturePicker's 16:9 frame, which draws the bezel. */
	.lpic {
		position: absolute;
		inset: 0;
		display: grid;
		align-content: center;
		justify-items: center;
		gap: var(--enc-space-3xs);
	}
	.lpic b {
		display: block;
		inline-size: 70%;
		block-size: var(--enc-space-2xs);
		border-radius: var(--enc-radius-xs);
		background: var(--enc-color-paper-haze);
	}
	.lpic b:nth-child(odd) {
		inline-size: 50%;
		opacity: 0.55;
	}
	.lpic.fill b:nth-child(2) {
		background: linear-gradient(90deg, var(--enc-color-accent-add) 55%, var(--enc-color-paper-rice) 55%);
	}
	.lpic.line b:nth-child(2) {
		background: var(--enc-color-accent-add);
	}
	.lpic.bounce b:nth-child(2) {
		background: var(--enc-color-paper-rice);
	}
	.lpic.bounce::after {
		content: '';
		position: absolute;
		inset-inline-start: 52%;
		inset-block-start: 30%;
		inline-size: var(--enc-space-2xs);
		block-size: var(--enc-space-2xs);
		border-radius: 50%;
		background: var(--enc-color-accent-add);
	}
</style>
