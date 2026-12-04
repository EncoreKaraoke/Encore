<!-- TV component variants (ENC-TVF-008, SHARED §3, §7): chips, bubbles, QR plate, signs, neon words and the host
  chip, TV frame only (DL-BLD-08). -->
<script module lang="ts">
	import type { SectionMeta } from '$lib/gallery/enc/registry';

	export const meta: SectionMeta = { id: 'TV-parts', title: 'TV chips, QR, signs and host', surfaces: ['tv'] };
</script>

<script lang="ts">
	import type { Slot } from '$lib/contract';
	import type { PersonView } from '$lib/party/types';
	import { QUIET_ZONE, qrShape } from '$lib/components/enc/qr/qr';
	import TvChip from './chips/TvChip.svelte';
	import TvBubbles from './chips/TvBubbles.svelte';
	import TvQr from './qr/TvQr.svelte';
	import SignPlate from './signs/SignPlate.svelte';
	import NeonWord from './signs/NeonWord.svelte';
	import HostChip from './notices/HostChip.svelte';

	const person = (id: string, firstName: string, slot: Slot, isHost = false): PersonView => ({
		id,
		name: firstName,
		firstName,
		slot,
		here: true,
		away: false,
		isHost,
		joinedAt: '2026-12-04T20:00:00Z',
		sungTonight: 1
	});
	const alex = person('p-alex', 'Alex', 1, true);
	const theo = person('p-theo', 'Theo', 2);
	const jo = person('p-jo', 'Jo', 3);
	// 04 TV-09's 63-character single word.
	const long = person('p-long', 'Maximilianaroseannabellegwendolynchristabelseraphinaoctaviaxxxx', 4);
	const crowd = [
		jo,
		theo,
		alex,
		long,
		...['Sam', 'Ruth', 'Ana', 'Lee', 'Kim'].map((n, i) => person(`p-${n}`, n, (i + 5) as Slot))
	];
	// The server's QR string (tv-snapshot.ts `qrSvg`), built the same way here.
	const qr = (() => {
		const { size, d } = qrShape('http://192.168.1.20:3000/?room=PINE42');
		const side = size + 2 * QUIET_ZONE;
		return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-QUIET_ZONE} ${-QUIET_ZONE} ${side} ${side}" shape-rendering="crispEdges"><path d="${d}"/></svg>`;
	})();
</script>

<div class="parts">
	<div class="row" data-part="chips">
		<TvChip person={theo} size="sm" />
		<TvChip person={theo} size="md" lit />
		<TvChip person={alex} size="md" showHost />
		<TvChip person={jo} partner={theo} size="md" lit />
		<TvChip person={jo} size="lg" arriving />
		<span data-part="long"><TvChip person={long} size="md" /></span>
	</div>
	<div class="row" data-part="bubbles"><TvBubbles people={crowd} count={13} newcomer={jo} /></div>
	<div class="row" data-part="qr">
		<TvQr svg={qr} code="PINE42" size="tv-mid" />
		<TvQr svg={qr} code="PINE42" size="tv-corner" />
		<TvQr svg={qr} code="PINE42" size="tv-mid" state="expired" />
	</div>
	<div class="row" data-part="signs">
		<SignPlate word="open" lit />
		<SignPlate word="up-next" lit={false} />
		<SignPlate word="last-call" lit />
		<SignPlate word="full" lit={false} />
	</div>
	<div class="row" data-part="neon">
		<span data-neon="heading"><NeonWord text="Peak" size="heading" glow="phase" /></span>
		<span data-neon="lyric"><NeonWord text="Sing" size="lyric" glow="pink" /></span>
		<span data-neon="stage"><NeonWord text="Theo" size="heading" glow={2} stage /></span>
	</div>
	<div class="row" data-part="host">
		<span data-host-case="none"><HostChip host={null} locks={[]} /></span>
		<span data-host-case="open"><HostChip host={alex} locks={[]} /></span>
		<span data-host-case="locks"><HostChip host={alex} locks={['line', 'skip']} sayLocks /></span>
		<span data-host-case="quiet"><HostChip host={alex} locks={['skip']} /></span>
	</div>
</div>

<style>
	.parts {
		display: grid;
		gap: var(--enc-space-md);
		padding: var(--enc-size-tv-safe-y) var(--enc-size-tv-safe-x);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--enc-space-md);
	}
</style>
