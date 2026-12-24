// #6103's "a fourth provider is one adapter" check: a whole provider in one module, as a file in providers/ would be.
// It is a test fixture only, never in providers/.
import type { ListProvider } from '$lib/server/lists/types';

export const REPLY = {
	mix: { title: 'Fourth mix', songs: [{ name: 'Plastic Love', by: 'Mariya Takeuchi', secs: 293 }] }
};

export const provider: ListProvider = {
	info: {
		id: 'fourth',
		name: 'Fourth',
		hosts: ['api.fourth.test'],
		capabilities: { kinds: ['generated'], byTag: false, byRegion: false, trackIds: ['duration'] },
		auth: { kind: 'none', env: [], required: false },
		limits: { perSecond: 5 },
		terms: {
			listTtlSec: 600,
			persist: false,
			images: false,
			attribution: { text: 'Fourth', url: 'https://fourth.test', linkEachTrack: false },
			termsUrl: 'https://fourth.test/terms'
		}
	},
	async browse() {
		return [
			{
				key: 'mix:1',
				kind: 'generated',
				title: 'Fourth mix',
				sourceUrl: 'https://fourth.test/mix/1',
				art: 'https://fourth.test/a.png'
			}
		];
	},
	async tracks(key, ctx) {
		if (key !== 'mix:1') return null;
		const res = (await ctx.get('https://api.fourth.test/mix/1')) as typeof REPLY;
		return {
			list: { key, kind: 'generated', title: res.mix.title, sourceUrl: 'https://fourth.test/mix/1' },
			tracks: res.mix.songs.map((s) => ({
				title: s.name,
				artist: s.by,
				durationSec: s.secs,
				sourceUrl: 'https://fourth.test'
			}))
		};
	}
};
