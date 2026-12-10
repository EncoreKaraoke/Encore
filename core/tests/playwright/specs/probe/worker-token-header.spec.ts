// #4640: a worker's token rides in `Authorization: Bearer`, not the /ws URL a proxy's access log keeps. The URL form
// still works for one release, so a newer core takes an older worker, and says so in the log once, never the token.
import { test, expect } from '@playwright/test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { startCore } from '../../world/core';

const TOKEN = 'h3ader-not-query-0123456789abcdef';

const dial = (baseURL: string, { query, bearer }: { query?: string; bearer?: string }) =>
	new Promise<number | 'open'>((resolve) => {
		const q = query === undefined ? '' : `&token=${encodeURIComponent(query)}`;
		const headers = bearer === undefined ? {} : { Authorization: `Bearer ${bearer}` };
		const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=worker${q}`, { headers });
		ws.once('open', () => (ws.close(), resolve('open')));
		ws.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
		ws.once('error', () => resolve(0));
		setTimeout(() => resolve(0), 5_000);
	});

test('the header is the way in; the URL form still opens, warns once, and the token is never logged', async () => {
	const root = mkdtempSync(join(tmpdir(), 'enc-wt-header-'));
	const mediaDir = join(root, 'media');
	mkdirSync(mediaDir);
	try {
		const core = await startCore({ mediaDir, env: { ENCORE_WORKER_TOKEN: TOKEN } });
		try {
			const warning = 'a worker sent its token in the /ws URL';
			expect(await dial(core.baseURL, { bearer: TOKEN }), 'header, no query').toBe('open');
			expect(core.log(), 'the header form is not warned about').not.toContain(warning);
			expect(await dial(core.baseURL, {}), 'neither').toBe(401);
			expect(await dial(core.baseURL, { bearer: `${TOKEN}x` }), 'a wrong header').toBe(401);
			expect(await dial(core.baseURL, { bearer: 'wrong', query: TOKEN }), 'a header wins over the query').toBe(401);
			expect(await dial(core.baseURL, { query: TOKEN }), 'query, from an older worker').toBe('open');
			expect(await dial(core.baseURL, { query: TOKEN })).toBe('open');
			await expect.poll(() => core.log()).toContain(warning);
			expect(core.log().split(warning).length - 1, 'once a boot, not per reconnect').toBe(1);
			expect(core.log()).not.toContain(TOKEN);
		} finally {
			await core.stop();
		}
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
