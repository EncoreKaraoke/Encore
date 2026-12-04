// ENC-DS-006 (DS-14, DS-21, DS-21a): the motion helper of 02 §5.3.
import { describe, expect, test } from 'bun:test';
import { createMotion, IGNITION_CHIP_MS, IGNITION_SIGN_MS, motion, MOTION_EXCEPTIONS } from '$lib/design/motion';
import { durations } from '$lib/design/tokens';
import { MOTION_EXCEPTIONS as GATE_EXCEPTIONS } from '../../playwright/specs/gate/speed-measure';

const root = (motionAttr?: string) => ({ dataset: motionAttr ? { motion: motionAttr } : {} });
const make = (os: () => boolean, el: ReturnType<typeof root>) => createMotion(os, () => el);

describe('motion.ms (DS-14)', () => {
	test('returns the token duration when nothing asks for reduced motion', () => {
		const m = make(() => false, root());
		expect(m.reduced).toBe(false);
		expect(m.ms('ui')).toBe(320);
		expect(m.ms('tap')).toBe(180);
		expect(m.ms('phase')).toBe(8000);
		expect(m.ms('ui')).toBe(durations.ui);
	});

	test('is 0 with the OS setting on', () => {
		const m = make(() => true, root());
		expect(m.reduced).toBe(true);
		expect(m.ms('ui')).toBe(0);
		expect(m.ms('phase')).toBe(0);
	});

	test("is 0 with G-35's Reduce motion on (html[data-motion=reduce])", () => {
		const m = make(() => false, root('reduce'));
		expect(m.reduced).toBe(true);
		expect(m.ms('ui')).toBe(0);
	});

	test('reads both sources live, not once', () => {
		let os = false;
		const el = root();
		const m = make(() => os, el);
		expect(m.ms('ui')).toBe(320);
		os = true;
		expect(m.ms('ui')).toBe(0);
		os = false;
		el.dataset.motion = 'reduce';
		expect(m.ms('ui')).toBe(0);
	});

	test('the shared helper loads with no document (SSR, bun) and reads as not reduced', () => {
		expect(motion.reduced).toBe(false);
		expect(motion.ms('tap')).toBe(180);
	});
});

describe('the two motion exceptions (DS-21, DS-21a)', () => {
	test("are exactly You're up and the sign flicker-on, and the gate's claim 14 skips the same two", () => {
		expect([...MOTION_EXCEPTIONS]).toEqual(['youre-up', 'flicker-on']);
		expect([...GATE_EXCEPTIONS]).toEqual([...MOTION_EXCEPTIONS]);
	});

	test("the You're-up ignition delays are named constants, not tokens", () => {
		expect([IGNITION_CHIP_MS, IGNITION_SIGN_MS]).toEqual([200, 450]);
		expect(Object.values(durations)).not.toContain(IGNITION_SIGN_MS);
	});
});
