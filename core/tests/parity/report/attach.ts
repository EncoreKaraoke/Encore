// QA-07: what a parity spec hands the report. The report reads these by name; Playwright's own comparator
// attachments (`<name>-expected.png`, `-actual.png`, `-diff.png`) are picked up without any call.
import type { TestInfo } from '@playwright/test';

export const PAIR = 'parity-pair';
export const PROTO_SHOT = 'parity-proto.png';
export const APP_SHOT = 'parity-app.png';
export const SEMANTIC = 'parity-semantic.json';

/** Tests with the same screen, name and viewport (the prototype side and the app side) share one section. */
export interface PairLabel {
	screen: string;
	name?: string;
	viewport?: string;
	mode?: 'visual' | 'behaviour';
	proto?: string | null;
	app?: string | null;
}

/** Names the pair this test checks, so its report section is titled by screen rather than by test title. */
export function labelPair(info: TestInfo, pair: PairLabel): void {
	info.annotations.push({ type: PAIR, description: JSON.stringify(pair) });
}

/** Both screenshots, so a passing pair shows them too; a failing comparison already attaches its own. */
export async function attachShots(info: TestInfo, proto: Buffer, app: Buffer): Promise<void> {
	await info.attach(PROTO_SHOT, { body: proto, contentType: 'image/png' });
	await info.attach(APP_SHOT, { body: app, contentType: 'image/png' });
}

/** Behaviour mode's two semantic snapshots; the report shows the paths that differ. */
export async function attachSemantic(info: TestInfo, proto: unknown, app: unknown): Promise<void> {
	await info.attach(SEMANTIC, { body: JSON.stringify({ proto, app }), contentType: 'application/json' });
}
