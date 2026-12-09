// `bun run dev` is `vite dev`, which never runs server.ts, so it skipped server.ts's boot refusals. This plugin
// runs the media-store one before the dev server serves (#4001 review), so a dev box set to MEDIA_STORE=object stops
// the way a built core does rather than serving songs no worker can make.
import type { Plugin } from 'vite';
import { mediaStoreProblem } from '../src/lib/server/media/store-problem';

export function devRefusalsPlugin(): Plugin & { check: (env: Record<string, string | undefined>) => void } {
	const check = (env: Record<string, string | undefined>) => {
		const problem = mediaStoreProblem(env);
		if (problem) throw new Error(`[core] ${problem}`);
	};
	return { name: 'encore-dev-refusals', apply: 'serve', check, configResolved: () => check(process.env) };
}
