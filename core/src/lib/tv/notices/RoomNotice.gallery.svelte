<!-- ENC-TVF-009 (SHARED §6.1): room-action notices in a screen's bottom row, TV frame only. Each case is a row: the
  actor's chip inside the sentence, `{b}` as a plain name, the host lead and second line, "+n more", and one queue
  timed from the page's load so a test can move the clock past each notice. -->
<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'TV-notices', title: 'TV room notices', surfaces: ['tv'] };
</script>

<script lang="ts">
	import type { Slot } from '$lib/party/tv-view';
	import type { PersonView, TvNoticeView } from '$lib/party/types';
	import { t } from '$lib/copy/en-tv';
	import NoticeBand from './NoticeBand.svelte';
	import type { Band } from './queue';
	import RoomNotice from './RoomNotice.svelte';

	const person = (id: string, firstName: string, slot: Slot): PersonView => ({
		id,
		name: firstName,
		firstName,
		slot,
		here: true,
		away: false,
		isHost: false,
		joinedAt: '2026-12-04T20:00:00Z',
		sungTonight: 1
	});
	const alex = person('p-alex', 'Alex', 1);
	const theo = person('p-theo', 'Theo', 2);
	const FAR = '2099-01-01T00:00:00Z';
	const at = '2026-12-04T21:01:20Z';
	const n = (id: string, key: string, by: PersonView, more: Partial<TvNoticeView> = {}): TvNoticeView => ({
		id,
		key,
		by,
		at,
		expiresAt: FAR,
		...more
	});

	// The queue: the newest ends 2 min after load, the older at 4 min; then the row's own content is back.
	const loaded = Date.now();
	const min = (m: number) => new Date(loaded + m * 60_000).toISOString();
	const cases: { id: string; notices: TvNoticeView[] }[] = [
		{ id: 'join', notices: [n('j', 'notice.join', alex)] },
		{ id: 'line', notices: [n('l', 'notice.line', alex, { what: 'remove', name: 'Jo' })] },
		{ id: 'release', notices: [n('r', 'notice.release', theo)] },
		{ id: 'two', notices: [n('a', 'notice.lock', alex, { what: 'skip' }), n('b', 'notice.host', theo)] },
		{ id: 'band-only', notices: [n('s', 'notice.skip', alex)] },
		{
			id: 'queue',
			notices: [
				n('q2', 'notice.phase', alex, { what: 'late', expiresAt: min(2) }),
				n('q1', 'notice.join', theo, { expiresAt: min(4) })
			]
		}
	];
	const bands: { id: string; band: Band }[] = [
		{ id: 'band-paused', band: { kind: 'paused', by: theo } },
		{ id: 'band-paused-anon', band: { kind: 'paused' } },
		{ id: 'band-failed', band: { kind: 'failed', by: theo } },
		{ id: 'band-failed-anon', band: { kind: 'failed' } },
		{ id: 'band-skipped', band: { kind: 'skipped', by: alex } },
		{ id: 'band-back', band: { kind: 'back' } }
	];
</script>

<div class="rows">
	{#each cases as c (c.id)}
		<div class="bottom" data-case={c.id}>
			<RoomNotice notices={c.notices}>
				<p class="own">{t.tv.here.label(3)}</p>
			</RoomNotice>
		</div>
	{/each}
	<!-- T-06's band (#5110), as TvApp lays it across the top of a screen: each kind, by a named person and by no one. -->
	{#each bands as b (b.id)}
		<div class="top" data-case={b.id}><NoticeBand band={b.band} /></div>
	{/each}
</div>

<style>
	.rows {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-space-lg);
	}
	.bottom {
		min-height: 3rem;
		display: flex;
		align-items: center;
		padding: 0 var(--enc-space-md);
		border-top: var(--enc-border-hairline) solid var(--enc-color-border-subtle);
	}
	/* The band is absolute over the screen's top: a full-bleed box as tall as it, with the screen's background. */
	.top {
		position: relative;
		inline-size: 100vw;
		margin-inline-start: calc(50% - 50vw);
		block-size: calc(var(--enc-size-tv-safe-y) + 3rem);
		background: var(--enc-color-bg);
	}
	.own {
		margin: 0;
		color: var(--enc-color-text-secondary);
	}
</style>
