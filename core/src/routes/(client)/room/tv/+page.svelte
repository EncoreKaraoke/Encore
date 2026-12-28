<!-- ENC-NGSET-004 TV and sound (/room/tv; settings.md §1 settings-tv, NG-073), pushed from Room settings' TV and sound
  row. One page for what were TV look's three pages, Sound and Cheers: the preview (TvPreview) on top, then Lyric
  size, Lines, what is behind the lyrics, Up next, Join code and Cheers, then the Sound group's Guide voice. Each
  control saves one field on change (C-SET-01, D-44) and the preview shows it at once, holding it until the room's
  value catches up (SaveHold), as the TV does within a second. In RoomShell with the `settings` control: locked, C-24's
  plate with every control off; offline the shell's fieldset turns them off. No sheet or alert opens (NG-069). The old
  sub-pages stay reachable by URL until ENC-NGSET-090 removes them. See docs/FRONTEND.md#c-tv-tv-and-sound. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { ApiError, RoomSettingsPatch, TvBehind, TvLyricsSettings } from '$lib/party/phone-view';
	import { errorCopy } from '$lib/copy/errors';
	import { showCode } from '$lib/components/enc/qr/qr';
	import { toast } from '$lib/components/enc/toast/toast';
	import { SaveHold } from '$lib/components/enc/save-hold.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import TvPreview from '$lib/client/room/TvPreview.svelte';
	import TvPills from '$lib/client/room/TvPills.svelte';
	import { LEVEL, guideOf, type GuideStep } from '$lib/client/room/sound';
	import { LINES_SHOWN, lookName, switchPatch, switchesOf, type TvSwitches } from '$lib/client/room/tv-sound';

	const k = t.room.tvSound;
	const settings = $derived(party.room?.settings ?? null);

	// The preview's fields: each change shows at once and holds until the room's value catches up (#5127).
	const holds = {
		size: new SaveHold<TvLyricsSettings['size'] | undefined>(() => settings?.tvLyrics.size),
		lines: new SaveHold<TvLyricsSettings['lines'] | undefined>(() => settings?.tvLyrics.lines),
		behind: new SaveHold<TvBehind | undefined>(() => settings?.tvBehind),
		upNext: new SaveHold<boolean | undefined>(() => (settings ? switchesOf(settings.tvOnScreen).upNext : undefined)),
		joinCode: new SaveHold<boolean | undefined>(() =>
			settings ? switchesOf(settings.tvOnScreen).joinCode : undefined
		),
		cheers: new SaveHold<boolean | undefined>(() => settings?.tvOnScreen.cheers)
	};
	type Held = keyof typeof holds;
	const latest: Partial<Record<Held, number>> = {};

	/** One field per change: its hold begins, and only its latest save settles it. A refusal throws, so a row rolls
	 *  back and says Couldn't save (C-SET-01). */
	async function save<H extends Held>(field: H, value: unknown, patch: RoomSettingsPatch): Promise<void> {
		const hold = holds[field] as SaveHold<unknown>;
		const mine = (latest[field] = (latest[field] ?? 0) + 1);
		hold.begin(value);
		const res = await api.put('/api/room/settings', { patch });
		if (mine === latest[field]) hold.settle(res.ok);
		if (!res.ok) throw res;
	}
	async function put(patch: RoomSettingsPatch): Promise<void> {
		const res = await api.put('/api/room/settings', { patch });
		if (!res.ok) throw res;
	}
	const flip = (which: keyof TvSwitches) => (on: boolean) => save(which, on, { tvOnScreen: switchPatch(which, on) });

	// The pictures act as buttons, not a row, so a refusal says so here (a lock names the host).
	const behind = $derived(holds.behind.value ?? settings?.tvBehind ?? 'beat');
	async function pick(v: TvBehind): Promise<void> {
		if (v === behind) return;
		await save('behind', v, { tvBehind: v }).catch((e: ApiError) =>
			toast.fail(e.code === 'locked' ? errorCopy(e, (id) => party.people.get(id)?.firstName) : t.state.couldntSaveShort)
		);
	}

	const lyr = $derived(
		settings
			? {
					...settings.tvLyrics,
					size: holds.size.value ?? settings.tvLyrics.size,
					lines: holds.lines.value ?? settings.tvLyrics.lines
				}
			: null
	);
	const on = $derived(
		settings
			? {
					upNext: holds.upNext.value ?? switchesOf(settings.tvOnScreen).upNext,
					joinCode: holds.joinCode.value ?? switchesOf(settings.tvOnScreen).joinCode,
					cheers: holds.cheers.value ?? settings.tvOnScreen.cheers
				}
			: null
	);
	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	const singer = $derived((party.now && party.personView(party.now.singer.singerId)) ?? me);
	const nextTurn = $derived(party.nextUp ? party.turns.get(party.nextUp.turnId) : undefined);
	const next = $derived((nextTurn && party.personView(nextTurn.singer.singerId)) ?? me);

	// #6172: the mock's order (Song video, Picture, Colour, Night sky) with Picture for the song's colours and Colour for
	// the night's one colour; Song video and Night sky wait for TV art, and the Visualizer stays (RoT §3.1.6).
	const looks: TvBehind[] = ['beat', 'one', 'viz'];
</script>

{#snippet pills()}
	{#if on}
		<TvPills
			next={on.upNext}
			cheers={on.cheers}
			qr={on.joinCode}
			code={false}
			person={next}
			shownCode={showCode(party.room?.code ?? '')}
			count={party.cheers.people}
		/>
	{/if}
{/snippet}

<RoomShell title={t.room.hub.tvSound} back="/room" control="settings" lockWhat={t.room.hub.tvSound} screen="C-TV">
	{#if settings && lyr && on}
		<div class="page" data-region="tv-sound">
			<div
				class="stick"
				data-region="tv-preview"
				style:--sc={singer ? slotColour(singer.slot) : 'var(--enc-color-accent-add)'}
			>
				<TvPreview lyr={lyr} singer={singer} behind={behind} overlay={pills} />
			</div>
			<SettingsGroup flat>
				<SettingsRow
					label={k.size.label}
					control={{
						kind: 'segmented',
						value: settings.tvLyrics.size,
						options: [
							{ value: 'big', label: k.size.big },
							{ value: 'bigger', label: k.size.bigger },
							{ value: 'huge', label: t.room.tvLyrics.size.huge }
						],
						onchange: (v) => save('size', v, { tvLyrics: { size: v as TvLyricsSettings['size'] } })
					}}
				/>
				<SettingsRow
					label={k.lines}
					control={{
						kind: 'segmented',
						value: settings.tvLyrics.lines,
						options: (['0', '1', '2'] as const).map((v) => ({ value: v, label: LINES_SHOWN[v] })),
						onchange: (v) => save('lines', v, { tvLyrics: { lines: v as TvLyricsSettings['lines'] } })
					}}
				/>
			</SettingsGroup>
			<div class="looks" role="group" aria-label={t.room.behind.title} data-region="behind">
				{#each looks as v (v)}
					<button type="button" class="look" aria-pressed={v === behind} data-value={v} onclick={() => void pick(v)}>
						<span class="sw {v}" aria-hidden="true"
							>{#if v === 'viz'}{#each [40, 75, 55] as h, i (i)}<i style:height="{h}%"></i>{/each}{/if}</span
						>
						{lookName(v)}
					</button>
				{/each}
			</div>
			<SettingsGroup flat>
				<SettingsRow label={k.upNext} control={{ kind: 'toggle', checked: on.upNext, onchange: flip('upNext') }} />
				<SettingsRow
					label={k.joinCode}
					control={{ kind: 'toggle', checked: on.joinCode, onchange: flip('joinCode') }}
				/>
				<SettingsRow
					label={t.cheer.pickerTitle}
					control={{ kind: 'toggle', checked: on.cheers, onchange: flip('cheers') }}
				/>
			</SettingsGroup>
			<div data-region="sound">
				<SettingsGroup flat title={k.sound}>
					<SettingsRow
						label={t.turn.sound.guide}
						control={{
							kind: 'segmented',
							value: guideOf(settings.guideLevelDefault),
							options: [
								{ value: 'off', label: t.turn.guide.off },
								{ value: 'low', label: t.turn.guide.low },
								{ value: 'high', label: t.turn.guide.full }
							],
							onchange: (v) => put({ guideLevelDefault: LEVEL[v as GuideStep] })
						}}
					/>
				</SettingsGroup>
			</div>
		</div>
	{/if}
</RoomShell>

<style>
	.page {
		display: grid;
		gap: var(--enc-space-lg);
		min-width: 0;
	}
	/* C-04 §3: the preview stays in view while the rows scroll under it. */
	.stick {
		position: sticky;
		inset-block-start: calc(var(--enc-space-xs) * -1);
		z-index: 3;
		padding-block: var(--enc-space-xs);
		background: var(--enc-phase-bg);
	}
	/* The mock's `.bgpick`: round swatches with their names under them, the pressed one ringed in the accent. */
	.looks {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: var(--enc-space-sm);
	}
	.look {
		appearance: none;
		display: grid;
		justify-items: center;
		gap: var(--enc-space-xs);
		min-height: var(--enc-size-tap);
		padding: var(--enc-space-2xs);
		border: 0;
		background: none;
		color: var(--enc-color-text-secondary);
		font: inherit;
		text-align: center;
		cursor: pointer;
	}
	.look[aria-pressed='true'] {
		color: var(--enc-color-text-primary);
	}
	.sw {
		position: relative;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		gap: 8%;
		overflow: hidden;
		inline-size: var(--enc-size-tap);
		aspect-ratio: 1;
		padding-block-end: 22%;
		border-radius: 50%;
		border: var(--enc-border-line) solid var(--enc-color-border-strong);
		background: var(--enc-pattern-tv-picture);
	}
	.look[aria-pressed='true'] .sw {
		box-shadow:
			0 0 0 var(--enc-border-tube) var(--enc-phase-bg),
			0 0 0 calc(var(--enc-border-tube) * 2) var(--enc-color-accent-add);
	}
	.sw.beat {
		background: var(--enc-pattern-look-picture);
	}
	.sw.one {
		background: var(--enc-pattern-look-colour);
	}
	.sw i {
		inline-size: 12%;
		border-radius: var(--enc-radius-xs) var(--enc-radius-xs) 0 0;
		background: var(--enc-color-sign-cyan-dim);
	}
	.sw i:nth-child(2) {
		background: var(--enc-color-sign-pink-dim);
	}
</style>
