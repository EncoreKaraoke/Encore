import { errorLine } from '../error-report';

/** #3808: `fn` as a callback a throw cannot escape. A socket handler or timer that throws is an uncaught exception,
 *  and core has no handler for one: SQLITE_BUSY or SQLITE_FULL in a beat tick stopped the party. Logged under
 *  `label`; the next frame or tick runs as usual. */
export function guarded<A extends unknown[]>(label: string, fn: (...args: A) => void): (...args: A) => void {
	return (...args) => {
		try {
			fn(...args);
		} catch (err) {
			console.error(`[${label}] failed, carrying on: ${errorLine(err)}`);
		}
	};
}
