<!-- C-06 TV look: on screen (/room/tv/screen): what the TV shows around the words, as five C13 rows that save on
  change (C-SET-01): Progress bar, Who sings next, Cheers on the TV, Join QR and Room code (D-44's `tvOnScreen`, a
  group a patch merges shallowly). A sticky TvPreview over the rows follows each change at once and holds it as the
  row does (SaveHold, per field). In RoomShell with the `settings` control:
  locked, C-24's plate with every control off; offline the shell's fieldset turns them off and nothing is queued.
  See docs/FRONTEND.md#c-06-tv-look-on-screen. -->
<script lang="ts">
	import { t } from '$lib/copy';
	import { SaveHold } from '$lib/components/enc/save-hold.svelte';
	import { api } from '$lib/party/api';
	import { party } from '$lib/party/store.svelte';
	import type { TvOnScreenSettings } from '$lib/party/phone-view';
	import { showCode } from '$lib/components/enc/qr/qr';
	import RoomShell from '$lib/client/room/RoomShell.svelte';
	import TvPreview from '$lib/client/room/TvPreview.svelte';
	import SettingsGroup from '$lib/components/enc/settings/SettingsGroup.svelte';
	import SettingsRow from '$lib/components/enc/settings/SettingsRow.svelte';
	import SingerChip from '$lib/components/enc/singer/SingerChip.svelte';
	import { slotColour } from '$lib/components/enc/singer/singer';
	import Clap from '$lib/components/enc/icons/Clap.svelte';
	import Qr from '$lib/components/enc/icons/Qr.svelte';

	type Field = keyof TvOnScreenSettings;

	const k = t.room.tvScreen;
	const settings = $derived(party.room?.settings ?? null);
	const room = $derived(settings?.tvOnScreen ?? null);

	// The preview: each field changed here shows at once and holds until the room's value catches up, someone else
	// changes it, or SaveHold's bound runs out, as its row does (#2718), so the picture and the rows end together.
	const held = <F extends Field>(f: F) => new SaveHold<TvOnScreenSettings[F] | undefined>(() => room?.[f]);
	const holds = {
		progress: held('progress'),
		next: held('next'),
		cheers: held('cheers'),
		qr: held('qr'),
		code: held('code')
	};
	const on = $derived(
		room
			? {
					progress: holds.progress.value ?? room.progress,
					next: holds.next.value ?? room.next,
					cheers: holds.cheers.value ?? room.cheers,
					qr: holds.qr.value ?? room.qr,
					code: holds.code.value ?? room.code
				}
			: null
	);

	/** One field per change; a refusal throws, so the row rolls back and says Couldn't save (C-SET-01). Only the
	 *  field's latest save settles its hold. */
	const latest: Partial<Record<Field, number>> = {};
	async function save<F extends Field>(field: F, value: TvOnScreenSettings[F]): Promise<void> {
		const hold = holds[field] as SaveHold<TvOnScreenSettings[F] | undefined>;
		const mine = (latest[field] = (latest[field] ?? 0) + 1);
		hold.begin(value);
		const res = await api.put('/api/room/settings', { patch: { tvOnScreen: { [field]: value } } });
		if (mine === latest[field]) hold.settle(res.ok);
		if (!res.ok) throw res;
	}

	const me = $derived(party.me ? party.personView(party.me.singerId) : null);
	const singer = $derived((party.now && party.personView(party.now.singer.singerId)) ?? me);
	const nextTurn = $derived(party.nextUp ? party.turns.get(party.nextUp.turnId) : undefined);
	const next = $derived((nextTurn && party.personView(nextTurn.singer.singerId)) ?? me);
	const code = $derived(showCode(party.room?.code ?? ''));
	// C-06 §3: the lyric picture at size Big with the one line (C-04's figure), the room's own letters.
	const lyr = $derived(settings ? { ...settings.tvLyrics, size: 'big' as const, lines: '0' as const } : null);
</script>

<!-- What C-06 shows around the words, over C-04's picture (TvPreview's `overlay`). -->
{#snippet pills()}
	{#if on && next}
		{#if on.next !== 'off'}
			<span class="pill next" data-pill="next">{k.nextPill} <SingerChip person={next} size="sm" truncate /></span>
		{/if}
		{#if on.cheers}
			<span class="pill cheers" data-pill="cheers"><Clap aria-hidden="true" />{k.cheers(party.cheers.people)}</span>
		{/if}
		{#if on.qr !== 'off' || on.code}
			<span class="pill qr" data-pill={on.qr !== 'off' ? 'qr' : 'code'}
				>{#if on.qr !== 'off'}<Qr aria-hidden="true" />{/if}<b>{code}</b></span
			>
		{/if}
		{#if on.progress}<span class="bar" data-pill="progress"><i></i></span>{/if}
	{/if}
{/snippet}

<RoomShell title={k.title} back="/room" control="settings" lockWhat={k.title} screen="C-06">
	{#if room && on && lyr}
		{#if singer}
			<div class="sticky" data-region="tv-preview" style:--sc={slotColour(singer.slot)}>
				<!-- As the prototype's C-06 picture: the first line, "Every light in the room" sung (23 of its 37 letters). -->
				<TvPreview lyr={lyr} singer={singer} overlay={pills} at={0} sung={23 / 37} />
			</div>
		{/if}
		<SettingsGroup title={k.duringHead}>
			<SettingsRow
				label={k.progress}
				control={{ kind: 'toggle', checked: room.progress, onchange: (v) => save('progress', v) }}
			/>
			<SettingsRow
				label={k.next}
				control={{
					kind: 'segmented',
					value: room.next,
					options: [
						{ value: 'end', label: k.nextEnd },
						{ value: 'always', label: k.always },
						{ value: 'off', label: k.off }
					],
					onchange: (v) => save('next', v as TvOnScreenSettings['next'])
				}}
			/>
			<SettingsRow
				label={k.cheersRow}
				control={{ kind: 'toggle', checked: room.cheers, onchange: (v) => save('cheers', v) }}
			/>
		</SettingsGroup>
		<SettingsGroup title={k.joinHead}>
			<SettingsRow
				label={k.qr}
				control={{
					kind: 'segmented',
					value: room.qr,
					options: [
						{ value: 'between', label: t.room.turns.group.between },
						{ value: 'always', label: k.always },
						{ value: 'off', label: k.off }
					],
					onchange: (v) => save('qr', v as TvOnScreenSettings['qr'])
				}}
			/>
			<SettingsRow
				label={t.join.code.label}
				helper={k.codeHelp(code)}
				control={{ kind: 'toggle', checked: room.code, onchange: (v) => save('code', v) }}
			/>
		</SettingsGroup>
	{/if}
</RoomShell>

<style>
	/* C-04 §3: the preview stays in view while the rows scroll under it. */
	.sticky {
		position: sticky;
		top: calc(var(--enc-space-xs) * -1);
		z-index: 3;
		padding-block: var(--enc-space-xs);
		background: var(--enc-phase-bg);
	}
	/* The pills (C-06 §3): `rem`, capped so they stay inside the picture. Next and the
	   QR sit in TvPreview's row under the lines, so the lines never run under them (#3816); cheers is up by the chip. */
	.pill {
		display: inline-flex;
		align-items: center;
		gap: var(--enc-space-3xs);
		max-width: 46%;
		padding: var(--enc-space-3xs) var(--enc-space-xs);
		border-radius: var(--enc-radius-pill);
		background: var(--enc-color-surface-glass);
		color: var(--enc-color-text-primary);
		font-size: var(--enc-font-size-phone-min);
		line-height: var(--enc-font-line-height-sign);
		white-space: nowrap;
		overflow: hidden;
	}
	.pill :global(svg) {
		flex: none;
		width: 1.1em;
		height: 1.1em;
	}
	.cheers {
		position: absolute;
		top: 3cqi;
		right: 3cqi;
	}
	/* Next takes the row the code leaves, not a fixed share, so a short name is whole at 320 (#4177); a long one
	   still truncates. */
	.next {
		max-width: none;
		min-width: 0;
	}
	/* The code never shrinks in the row; Next gives way (its name truncates). */
	.qr {
		flex: none;
		margin-inline-start: auto;
	}
	.qr b {
		font-family: var(--enc-font-family-sign);
		letter-spacing: var(--enc-font-tracking-code);
		text-transform: uppercase;
	}
	.bar {
		position: absolute;
		inset: auto 0 0;
		height: 1.2cqi;
		background: var(--enc-color-surface-base);
	}
	.bar i {
		display: block;
		width: 42%;
		height: 100%;
		background: var(--sc);
	}
</style>
