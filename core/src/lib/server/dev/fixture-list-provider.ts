// #6103's probes: an outside-list provider that answers from this file and never the network, so a hermetic box has a
// list to open. Only a build made with ENCORE_FIXTURES=1 contains it, and it is offered only with ENCORE_FIXTURES=1
// at run time (`lists/registry.ts`); off until an admin turns it on, like every provider.
import type { ListProvider, ProviderList } from '../../../../../lists/src/types';

const LIST: ProviderList = {
	key: 'mix:1',
	kind: 'generated',
	title: 'Fixture mix',
	sourceUrl: 'https://fixture.invalid/mix/1'
};

/** `seedMadeLibrary`'s first song, then one no box has. */
const TRACKS = [
	{ title: 'Song 0', artist: 'Made', durationSec: 180, sourceUrl: 'https://fixture.invalid/t/0' },
	{ title: 'Nobody Sings This', artist: 'No Such Band', durationSec: 200, sourceUrl: 'https://fixture.invalid/t/1' }
];

/** @knipignore read through the registry's build-gated `await import`, which knip doesn't follow. */
export const provider: ListProvider = {
	info: {
		id: 'fixture',
		name: 'Fixture',
		hosts: [],
		capabilities: { kinds: ['generated'], byTag: false, byRegion: false, trackIds: ['duration'] },
		auth: { kind: 'none', env: [], required: false },
		limits: {},
		terms: {
			listTtlSec: 60,
			persist: false,
			images: false,
			attribution: { text: 'Fixture', url: 'https://fixture.invalid', linkEachTrack: false },
			termsUrl: 'https://fixture.invalid/terms'
		}
	},
	async browse(q) {
		return !q.kind || q.kind === 'generated' ? [LIST] : [];
	},
	async tracks(key) {
		return key === LIST.key ? { list: LIST, tracks: TRACKS } : null;
	}
};
