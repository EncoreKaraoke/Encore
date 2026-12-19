// #3844: the core <-> worker frames, checked across the two languages. The wire is written three times (the TS
// types, `validateWorkerMessage`, the worker's `protocol/frames.py`); two fixtures join them:
// - `worker-wire.core.json`: one frame of every `WorkerCommand`, from `CORE_SENDS` below, which the types make
//   complete. The worker's `test_wire_contract.py` parses each and fails on a key it silently drops.
// - `worker-wire.worker.json`: one frame of every frame the worker sends, written by that test. Here each must pass
//   `validateWorkerMessage`, and the set must be every `WorkerMessage` type.
// Regenerate the core one with `ENCORE_WRITE_WIRE=1 bun test tests/unit/contract/worker-wire.test.ts`; never
// hand-edit either.
import { expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PROTOCOL, type WorkerCommand, type WorkerMessage } from '$lib/contract';
import { validateWorkerMessage } from '$lib/server/jobs/worker-wire';

type OnePerType<U extends { type: string }> = { [K in U['type']]: Extract<U, { type: K }> };

const CORE_SENDS: OnePerType<WorkerCommand> = {
	'worker:welcome': {
		type: 'worker:welcome',
		heartbeatIntervalSec: 5,
		ackTimeoutSec: 10,
		mediaStore: { kind: 'local' },
		publishStemFormat: 'flac'
	},
	'job:assign': {
		type: 'job:assign',
		jobId: 'j1',
		processingId: 'p1',
		mediaId: 'm1',
		jobType: 'stems',
		sourceUri: 'https://www.youtube.com/watch?v=x',
		params: { engine: 'demucs', model: 'htdemucs_ft', durationSec: 200 }
	},
	'job:cancel': { type: 'job:cancel', jobId: 'j1', reason: 'the host deleted the song' },
	'job:revoked': { type: 'job:revoked', jobId: 'j1', reason: 'progress-lease-expired' },
	'job:claim-ack': { type: 'job:claim-ack', owned: ['j1'], revoked: ['j2'], unknown: ['j3'] },
	'worker:recheck': { type: 'worker:recheck' },
	'worker:config': {
		type: 'worker:config',
		configId: 'c1',
		concurrency: 2,
		threads: 8,
		device: 'cpu',
		aligner: 'whisperx',
		asrModel: 'base'
	}
};

// Every type the worker may send, so a frame type the worker drops (or core forgets) fails below.
const WORKER_SENDS: Record<WorkerMessage['type'], true> = {
	'worker:hello': true,
	'worker:catalogue': true,
	'worker:warnings': true,
	'worker:config-ack': true,
	'worker:heartbeat': true,
	'job:accept': true,
	'job:reject': true,
	'job:progress': true,
	'job:state': true,
	'job:complete': true,
	'job:failed': true,
	'job:claim': true
};

const dir = join(import.meta.dir);
const coreFile = join(dir, 'worker-wire.core.json');
const dump = () => JSON.stringify(Object.values(CORE_SENDS), null, '\t') + '\n';

test('the core fixture is one frame of every WorkerCommand, as the types say', () => {
	if (process.env.ENCORE_WRITE_WIRE === '1') writeFileSync(coreFile, dump());
	expect(readFileSync(coreFile, 'utf8')).toBe(dump());
});

test('every frame the worker sends passes validateWorkerMessage, and it sends every WorkerMessage type', () => {
	const frames = JSON.parse(readFileSync(join(dir, 'worker-wire.worker.json'), 'utf8')) as { type: string }[];
	for (const frame of frames) expect([frame.type, validateWorkerMessage(frame)]).toEqual([frame.type, null]);
	expect(frames.map((f) => f.type).sort()).toEqual(Object.keys(WORKER_SENDS).sort());
});

// #4134: the wire revision is written twice, here and in the worker's frames.py, and its hello must carry it.
test("the worker's PROTOCOL is core's, and its hello sends it", () => {
	const py = readFileSync(join(dir, '../../../../worker/encore_worker/protocol/frames.py'), 'utf8');
	expect(py.match(/^PROTOCOL: Final = (\d+)$/m)?.[1]).toBe(String(PROTOCOL));
	const frames = JSON.parse(readFileSync(join(dir, 'worker-wire.worker.json'), 'utf8')) as { type: string }[];
	expect(frames.find((f) => f.type === 'worker:hello')).toMatchObject({ protocol: PROTOCOL });
});
