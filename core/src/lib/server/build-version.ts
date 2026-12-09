// #4133: SvelteKit's build version of the client this core serves, the same `version` `$app/environment` gives a page
// of that build. The sockets put it on a TV's and a phone's snapshot, so a page left open on an older build knows.
import { readFileSync } from 'node:fs';

/** The adapter's `build/client/_app/version.json`, beside src/ in a checkout and in the image. */
const VERSION_FILE = new URL('../../../build/client/_app/version.json', import.meta.url);

/** The build's version, or undefined with no build (tests, a checkout before `bun run build`): then nobody reloads. */
export function readBuildVersion(file: URL | string = VERSION_FILE): string | undefined {
	try {
		const { version } = JSON.parse(readFileSync(file, 'utf8')) as { version?: unknown };
		return typeof version === 'string' && version ? version : undefined;
	} catch {
		return undefined;
	}
}

/** Read once at boot: a core serves one build for its life. A test sets `version` to its own. */
export const servedBuild: { version: string | undefined } = { version: readBuildVersion() };
