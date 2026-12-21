// Sentence parts more than one copy/phone/ file says. Relative imports only: server code loads the phone copy at
// runtime, where no `$lib` alias resolves.
import type { Phase, RoomControl } from '../../contract';
import { plural } from '../format';

export const people = (n: number) => plural(n, 'person', 'people');
export const checks = (n: number) => (n === 1 ? 'check' : 'checks');
export const controls = (n: number) => (n === 1 ? 'control' : 'controls');
export const PHASE: Record<Phase, string> = { warmup: 'Warm-up', peak: 'Peak', late: 'Late night' };
// `notice.lock`'s `what`: the host.control labels, as they read mid-sentence.
export const CONTROL: Record<RoomControl, string> = {
	skip: 'skip',
	playback: 'pause and restart',
	sound: 'key and guide',
	line: 'the line',
	settings: 'turns and TV look',
	phases: 'night phases',
	crates: 'crates',
	screens: 'screens',
	people: 'people',
	night: 'end the night'
};
// #5676 `skip.part.*`: the break a skip names. "solo" is any break between two lines; an unknown part reads as one.
export const part = (what?: string) => (what === 'intro' || what === 'outro' ? what : 'solo');
