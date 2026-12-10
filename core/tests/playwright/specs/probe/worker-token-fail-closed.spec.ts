// ENC-API-152 (D-15, DL-BLD-35): a core that cannot read or make its worker token still boots, says so once,
// and refuses every role=worker upgrade. Before this, it booted with the gate open.
import { test, expect } from '@playwright/test';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { startCore } from '../../world/core';

const dial = (baseURL: string, token: string | null) =>
	new Promise<number | 'open'>((resolve) => {
		const headers = token === null ? {} : { authorization: `Bearer ${token}` };
		const ws = new WebSocket(`${baseURL.replace(/^http/, 'ws')}/ws?role=worker`, { headers });
		ws.once('open', () => (ws.close(), resolve('open')));
		ws.once('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
		ws.once('error', () => resolve(0));
		setTimeout(() => resolve(0), 5_000);
	});

const cases: { name: string; tokenFile: (root: string) => string; code: RegExp }[] = [
	{
		name: 'an unwritable token path',
		// Its parent is a plain file, so neither mkdir nor write can succeed, as root or not.
		tokenFile: (root) => (writeFileSync(join(root, 'blocker'), ''), join(root, 'blocker', 'worker-token')),
		code: /\((ENOTDIR|EEXIST)\)/ // Bun's recursive mkdir says EEXIST
	},
	{
		name: 'an unreadable existing token file',
		// A directory where the file should be reads as EISDIR for every uid; a 0000 file would not stop root.
		tokenFile: (root) => {
			const file = join(root, 'auth', 'worker-token');
			mkdirSync(file, { recursive: true });
			chmodSync(file, 0o700);
			return file;
		},
		code: /\(EISDIR\)/
	}
];

for (const { name, tokenFile, code } of cases) {
	test(`with ${name}, core boots, logs it once, and refuses every worker socket`, async () => {
		const root = mkdtempSync(join(tmpdir(), 'enc-wt-closed-'));
		const mediaDir = join(root, 'media');
		mkdirSync(mediaDir);
		const file = tokenFile(root);
		try {
			const core = await startCore({ mediaDir, env: { ENCORE_WORKER_TOKEN: '', ENCORE_WORKER_TOKEN_FILE: file } });
			try {
				const line = 'every role=worker socket is refused';
				await expect.poll(() => core.log(), { message: 'the failure is logged at boot' }).toContain(line);
				expect(core.log().split(line).length - 1, 'logged once').toBe(1);
				expect(core.log()).toMatch(code);
				expect(core.log()).not.toContain('UNAUTHENTICATED');
				for (const token of [null, '', 'null', 'x'.repeat(43)]) {
					expect(await dial(core.baseURL, token), `token=${JSON.stringify(token)}`).toBe(401);
				}
				// Still once: a refused upgrade adds no log line.
				expect(core.log().split(line).length - 1).toBe(1);
				expect((await fetch(`${core.baseURL}/health`)).status, 'the rest of the box still serves').toBe(200);
			} finally {
				await core.stop();
			}
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
}
