<!-- ENC-NGTV-001: the next-gen TV header in every moment and header state, each in the safe frame's width at 960 × 540
  (tv.md §1: between-empty, between-next, between-cheers, singing, singing-ondeck, singing-duet, lastcall, offline,
  couldntplay). Gallery only until R-TV's switch. -->
<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'NG-TV-header', title: 'Next-gen TV header', surfaces: ['tv'] };
</script>

<script lang="ts">
	import type { Slot } from '$lib/party/tv-view';
	import type { PersonView, TvNoticeView } from '$lib/party/types';
	import TvHeader from './TvHeader.svelte';
	import { headerOf, type HeaderState, type Moment } from './header';

	const person = (id: string, firstName: string, slot: Slot): PersonView => ({
		id,
		name: firstName,
		firstName,
		slot,
		here: true,
		away: false,
		isHost: false,
		joinedAt: '2026-12-22T20:00:00Z',
		sungTonight: 1
	});
	const maya = person('p-maya', 'Maya', 1);
	const sam = person('p-sam', 'Sam', 2);
	const priya = person('p-priya', 'Priya', 3);
	const bo = person('p-bo', 'Bo', 7);
	const kai = person('p-kai', 'Kai', 8);
	const africa = { title: 'Africa', artist: 'Toto' };

	// #6142: a notice whose named object is too long for the slot, cut to the glyph.
	const longNotice: TvNoticeView[] = [
		{
			id: 'g-long',
			key: 'notice.line',
			by: maya,
			what: 'remove',
			name: 'Bartholomew-Jane Montgomery-Fitzwilliam of the Upper Valley Choir',
			at: '2026-12-22T20:00:00Z',
			expiresAt: '2099-01-01T00:00:00Z'
		}
	];

	const variants: {
		id: string;
		moment: Moment;
		state?: HeaderState;
		progress?: number;
		notices?: TvNoticeView[];
	}[] = [
		{ id: 'open-mic', moment: { kind: 'open-mic' } },
		{ id: 'up-next', moment: { kind: 'up-next' } },
		{ id: 'nice-one', moment: { kind: 'nice-one', who: maya, song: { title: 'Dancing Queen', artist: 'ABBA' } } },
		{ id: 'singing', moment: { kind: 'singing', who: sam, song: africa }, progress: 0.4 },
		{
			id: 'get-ready',
			moment: { kind: 'get-ready', who: priya, song: { title: 'Zombie', artist: 'The Cranberries' } },
			progress: 0.93
		},
		{
			id: 'duet',
			moment: {
				kind: 'singing',
				who: bo,
				partner: kai,
				song: { title: 'Shallow', artist: 'Lady Gaga & Bradley Cooper' }
			},
			progress: 0.2
		},
		{ id: 'last-call', moment: { kind: 'up-next' }, state: { kind: 'last-call', left: 3 } },
		{ id: 'offline', moment: { kind: 'up-next' }, state: { kind: 'offline', retryInSec: 8 } },
		{ id: 'couldnt-play', moment: { kind: 'up-next' }, state: { kind: 'couldnt-play', name: 'Sam' } },
		{ id: 'paused', moment: { kind: 'singing', who: sam, song: africa }, state: { kind: 'paused', by: priya } },
		{ id: 'notice-long', moment: { kind: 'up-next' }, notices: longNotice }
	];
</script>

<div class="list">
	{#each variants as v (v.id)}
		<div class="safe" data-part={v.id}>
			<TvHeader
				header={headerOf(v.moment, v.state ?? null)}
				code="PINE42"
				here={14}
				progress={v.progress}
				notices={v.notices}
			/>
		</div>
	{/each}
</div>

<style>
	.list {
		display: grid;
		gap: var(--enc-space-lg);
	}
	/* The safe frame's width at 960 (960 - 2 × 48). */
	.safe {
		inline-size: calc(60rem - 2 * var(--enc-size-tv-safe-x));
	}
</style>
