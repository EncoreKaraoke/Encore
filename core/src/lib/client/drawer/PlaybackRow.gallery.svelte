<script lang="ts" module>
	import type { SectionMeta } from '$lib/gallery/enc/registry';
	export const meta: SectionMeta = { id: 'C1d', title: 'PlaybackRow', surfaces: ['app'] };
</script>

<script lang="ts">
	import type { Capability, LockView } from '$lib/party/types';
	import { t } from '$lib/copy';
	import PlaybackRow from './PlaybackRow.svelte';

	const lock: LockView = {
		by: {
			id: 'p-alex',
			name: 'Alex',
			firstName: 'Alex',
			slot: 3,
			here: true,
			away: false,
			isHost: true,
			joinedAt: '2026-12-04T20:00:00Z',
			sungTonight: 2
		}
	};
	const noop = () => {};
	const on = { onrestart: noop, onskip: noop, onlocked: noop };
	const all = (cap: Capability) => ({ canRestart: cap, canPause: cap, canSkip: cap });
	let paused = $state(false);
</script>

<div class="states">
	<div data-state-name="playing">
		<PlaybackRow paused={paused} {...all('yes')} mySong={false} ontogglepause={() => (paused = !paused)} {...on} />
	</div>
	<div data-state-name="paused">
		<PlaybackRow paused {...all('yes')} mySong={false} ontogglepause={noop} {...on} />
	</div>
	<div data-state-name="my-song">
		<PlaybackRow paused={false} {...all('yes')} mySong ontogglepause={noop} {...on} />
	</div>
	<div data-state-name="locked">
		<PlaybackRow paused={false} {...all('locked')} mySong={false} lock={lock} ontogglepause={noop} {...on} />
	</div>
	<!-- Live, playback and skip come from separate caps: a host who locked Skip only. -->
	<div data-state-name="skip-locked">
		<PlaybackRow
			paused={false}
			{...all('yes')}
			canSkip="locked"
			mySong={false}
			lock={lock}
			ontogglepause={noop}
			{...on}
		/>
	</div>
	<div data-state-name="my-song-skip-locked">
		<PlaybackRow paused={false} {...all('yes')} canSkip="locked" mySong lock={lock} ontogglepause={noop} {...on} />
	</div>
	<div data-state-name="locked-no-host">
		<PlaybackRow paused={false} {...all('locked')} mySong={false} ontogglepause={noop} {...on} />
	</div>
	<div data-state-name="offline">
		<PlaybackRow
			paused={false}
			{...all('offline')}
			mySong={false}
			disabledReason={t.state.offlineLine}
			ontogglepause={noop}
			{...on}
		/>
	</div>
	<div data-state-name="pre-party">
		<PlaybackRow paused={false} {...all('none')} mySong={false} ontogglepause={noop} {...on} />
	</div>
</div>

<style>
	.states {
		display: grid;
		gap: var(--enc-space-xl);
	}
</style>
