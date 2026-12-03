// Core names the folder it cannot write, who it runs as and the fix, instead of a bare SQLITE_CANTOPEN (#1438).
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stateDirProblems, unwritable, unwritableMessage } from '../../../src/lib/server/state-dirs';

const KEYS = [
	'DATA_DIR',
	'MEDIA_DIR',
	'MEDIA_STORE',
	'S3_BUCKET',
	'ENCORE_EPHEMERAL',
	'ENCORE_AUDIO_DIR',
	'ENCORE_DERIVED_DIR',
	'ENCORE_META_DIR'
];
const saved: Record<string, string | undefined> = {};
let tmp = '';
const who = { uid: 1000, gid: 1000, inContainer: true };
// Root ignores mode bits, so a 0555 folder is still writable to it and the refusal cases cannot be built.
const asRoot = process.getuid?.() === 0;

beforeEach(() => {
	tmp = mkdtempSync(join(tmpdir(), 'encore-state-dirs-'));
	for (const k of KEYS) {
		saved[k] = process.env[k];
		delete process.env[k];
	}
	process.env.DATA_DIR = join(tmp, 'data');
	process.env.MEDIA_DIR = join(tmp, 'media');
});

afterEach(() => {
	for (const k of KEYS) {
		if (saved[k] === undefined) delete process.env[k];
		else process.env[k] = saved[k];
	}
	chmodSync(tmp, 0o755);
	for (const d of ['data', 'media']) {
		try {
			chmodSync(join(tmp, d), 0o755);
		} catch {
			/* not made in this test */
		}
	}
	rmSync(tmp, { recursive: true, force: true });
});

test('writable folders, made when missing, are no problem', () => {
	expect(stateDirProblems(process.env, who)).toEqual([]);
	expect(unwritable(join(tmp, 'data'))).toBeNull();
});

test.skipIf(asRoot)('a data folder this uid cannot write is named, with its uid and the host fix', () => {
	mkdirSync(join(tmp, 'data'));
	chmodSync(join(tmp, 'data'), 0o555);
	const problems = stateDirProblems(process.env, who);
	expect(problems).toHaveLength(1);
	expect(problems[0]).toBe(
		`cannot write its data folder ${join(tmp, 'data')} (EACCES): core runs as uid 1000, gid 1000. It is a bind mount, ` +
			'so fix the HOST folder: sudo chown -R 1000:1000 <folder> (the data path ./dev.sh compose prints: ' +
			'.encore/data in the repo unless ENCORE_HOME or ENCORE_DATA_VOLUME in docker/.env says otherwise), then start again.'
	);
});

test.skipIf(asRoot)('a database file this uid cannot write is refused too, though its folder is writable', () => {
	mkdirSync(join(tmp, 'data'));
	writeFileSync(join(tmp, 'data/encore.sqlite'), '');
	chmodSync(join(tmp, 'data/encore.sqlite'), 0o444);
	expect(unwritable(join(tmp, 'data'), ['encore.sqlite'])).toBe('EACCES');
	expect(stateDirProblems(process.env, who)[0]).toStartWith(`cannot write its data folder ${join(tmp, 'data')}`);
});

test.skipIf(asRoot)('a media folder is checked on the local store only, and data not at all when ephemeral', () => {
	mkdirSync(join(tmp, 'media'));
	chmodSync(join(tmp, 'media'), 0o555);
	// One line for the media root: its class folders under it fail for the same reason.
	const media = stateDirProblems(process.env, who);
	expect(media).toHaveLength(1);
	expect(media[0]).toContain(`its media folder ${join(tmp, 'media')} (EACCES)`);
	process.env.MEDIA_STORE = 'object';
	process.env.S3_BUCKET = 'b';
	expect(stateDirProblems(process.env, who)).toEqual([]);
	chmodSync(tmp, 0o555); // DATA_DIR cannot even be made now
	process.env.ENCORE_EPHEMERAL = '1';
	expect(stateDirProblems(process.env, who)).toEqual([]);
});

test('outside a container the fix names the folder itself', () => {
	expect(unwritableMessage('data', '/srv/encore/data', 'EACCES', { uid: 501, gid: 20, inContainer: false })).toBe(
		'cannot write its data folder /srv/encore/data (EACCES): core runs as uid 501, gid 20. ' +
			'Fix: sudo chown -R 501:20 /srv/encore/data'
	);
});
