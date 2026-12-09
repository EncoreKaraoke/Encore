// The release this build is (#4134), one for the whole repo; the worker's `release_version` (host/config.py) reads it
// the same way. `ENCORE_VERSION`, which the image stamps from its build arg (it has no .git), else `git describe` of
// the checkout it runs in (`v0.2.0-148-gef83168`), else `dev`. vite.config.ts stamps it into the client bundle as
// `__APP_VERSION__`. Not SvelteKit's build hash, which tells two builds apart for a reload (build-version.ts, #4133).
import { execFileSync } from 'node:child_process';

const SHAPE = /^[\w.+-]{1,64}$/;
/** Release tags only (`v0.2.0`): the repo keeps working tags too (`bench-data-v1`), which name no release. */
const DESCRIBE = ['--tags', '--always', '--match', 'v[0-9]*'];

function described(): string | null {
	try {
		return execFileSync('git', ['describe', ...DESCRIBE], {
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'ignore'],
			timeout: 5000
		}).trim();
	} catch {
		return null;
	}
}

/** The stamped version if it is one, else the described one if it is one, else `dev`. */
export function versionOf(stamped: string | undefined, describe: () => string | null): string {
	const s = stamped?.trim() ?? '';
	if (SHAPE.test(s)) return s;
	const d = describe();
	return d && SHAPE.test(d) ? d : 'dev';
}

let cached: string | undefined;

export function releaseVersion(): string {
	return (cached ??= versionOf(process.env.ENCORE_VERSION, described));
}
