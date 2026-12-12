// `bun tests/component/fixture-snapshot.ts <at> [state]`: prints the room the fixture door builds for `?at=&state=`,
// as a real core's hub sends a phone (D-32). For component specs on `vite dev`, which has no socket, to send their own
// stand-in: Playwright's loader can't import the door (its JSON imports), so they run this under Bun.
import { buildFixture, parseFixtureRequest } from '$lib/server/dev/fixtures';

const [at, state] = process.argv.slice(2);
const asked = parseFixtureRequest(at, state, {});
if (!asked.ok) throw new Error(`bad fixture ${asked.field}`);
process.stdout.write(JSON.stringify(buildFixture(asked.value, Date.now()).snapshot));
