// `bun run db:reset [path]`: remakes the dev database from the baseline. A path, when given, must be the dev database.
import { resetDevDb } from '../src/lib/server/db/reset';

try {
	console.log(`db:reset: fresh database at ${resetDevDb(process.argv[2])}`);
} catch (e) {
	console.error((e as Error).message);
	process.exit(1);
}
