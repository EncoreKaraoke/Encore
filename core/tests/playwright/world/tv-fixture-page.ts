// A TV harness fixture page (ENC-TVP-001): a whole document at the TV's root size (04 TV-02), served by a route so
// init scripts (watchQuality) run as on a real load. Each harness helper is proved against one that passes and one
// that fails it.
import type { Page } from '@playwright/test';

const ORIGIN = 'http://tv-fixture.test';

export async function openTvFixture(page: Page, body: string, css = '', script = ''): Promise<void> {
	const html = `<!doctype html><html><head><meta charset="utf-8"><style>
html{font-size:min(calc(100vw / 60),calc(100vh / 33.75))}
body{margin:0;background:#0b0b12;color:#fff;font-family:sans-serif;font-size:1.5rem}
main{position:absolute;inset:27px 48px}
${css}</style></head><body><main data-ui="enc-tv">${body}</main>${script ? `<script>${script}</script>` : ''}</body></html>`;
	await page.route(`${ORIGIN}/**`, (r) => r.fulfill({ contentType: 'text/html', body: html }));
	await page.goto(`${ORIGIN}/`);
}
