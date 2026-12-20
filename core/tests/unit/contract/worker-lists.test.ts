// #5951: core keeps its own copies of three worker lists, the settings an operator can set by hand
// (`PROFILE_SETTINGS`), the ASR engines and whisper's compute types. Core drops a hello value it does not know, so a
// name one side adds and the other does not would vanish from every attempt row without an error. The worker's
// `test_wire_contract.py` writes its lists to `worker-lists.worker.json` and checks it fresh; here core's must match.
// Regenerate with `cd worker && .venv/bin/python -m tests.test_wire_contract`; never hand-edit it.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ASR_COMPUTE_TYPES, ASR_ENGINES, PROFILE_SETTINGS } from '$lib/contract';

const worker = JSON.parse(readFileSync(join(import.meta.dir, 'worker-lists.worker.json'), 'utf8')) as {
	handSettings: string[];
	asrEngines: string[];
	asrComputeTypes: string[];
};
const sorted = (names: readonly string[]) => [...names].sort();

test("core's hand-set names are the worker's", () => {
	expect(sorted(PROFILE_SETTINGS)).toEqual(sorted(worker.handSettings));
});

test("core's ASR engines are the worker's", () => {
	expect(sorted(ASR_ENGINES)).toEqual(sorted(worker.asrEngines));
});

test("core's ASR compute types are the worker's", () => {
	expect(sorted(ASR_COMPUTE_TYPES)).toEqual(sorted(worker.asrComputeTypes));
});
