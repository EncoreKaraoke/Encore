import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/** Each virtual module is the URL of one lazy chunk, by its source path under `src/`. */
const CHUNKS: Record<string, string> = {
	'virtual:toaster-url': 'lib/components/ui/sonner/index.ts',
	// The same chunk as the phone's: a retry must re-fetch sonner's code itself (see ui/sonner/index.ts).
	'virtual:enc-toaster-url': 'lib/components/ui/sonner/index.ts',
	'virtual:tv-tonight-url': 'lib/tv/TvTonight.svelte'
};

/** The chunks' sources, for `optimizeDeps.entries`: no route imports them, so the dev scan must be told (#3136). */
export const chunkEntries = [...new Set(Object.values(CHUNKS))].map((src) => `src/${src}`);

/** A lazy chunk imported by its URL can be retried as `?retry=N`: a browser keeps a failed `import()` of one URL
 *  failed for the page's life (#1309, #1424). */
export function chunkUrlPlugin(): Plugin {
	let serve = false;
	return {
		name: 'encore-chunk-url',
		configResolved: (config) => void (serve = config.command === 'serve'),
		resolveId: (id) => (id in CHUNKS ? `\0${id}` : undefined),
		load(id, options) {
			const src = id.startsWith('\0') ? CHUNKS[id.slice(1)] : undefined;
			if (!src) return;
			// The dev server serves the module at its own path; the server never loads these chunks.
			if (serve || options?.ssr) return `export default ${JSON.stringify(`/src/${src}`)};`;
			const ref = this.emitFile({ type: 'chunk', id: fileURLToPath(new URL(`../src/${src}`, import.meta.url)) });
			return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
		}
	};
}
