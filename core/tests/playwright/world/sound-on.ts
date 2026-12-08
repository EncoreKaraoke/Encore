// A leaf, so fixtures.ts (openTv) and tv-room.ts (openTvRoom) can both install it without importing each other.

/**
 * A TV whose sound has had its press. In the pinned image the page's AudioContext resumes on load only when a
 * Playwright CDP call happened to grant the frame activation first (docs/E2E.md#autoplay), so now and then it stays
 * `suspended` and the new TV rightly shows T-07 a second on (#2117), failing a spec of another screen. This resumes the
 * REAL context once the frame has that activation (any CDP read grants it), unless the app suspended it itself. It
 * never fakes `state`: a faked `running` stopped the clock's own resume and froze songs at 0:00 (#3164). Without
 * activation the resume is refused and T-07 still shows. T-07's real-path test uses world/autoplay.ts's policy.
 */
export function soundOn() {
	const held = new WeakSet<AudioContext>();
	const { resume, suspend } = AudioContext.prototype;
	AudioContext.prototype.suspend = function (this: AudioContext) {
		held.add(this);
		return suspend.call(this);
	};
	AudioContext.prototype.resume = function (this: AudioContext) {
		held.delete(this);
		return resume.call(this);
	};
	window.AudioContext = class extends AudioContext {
		constructor(o?: AudioContextOptions) {
			super(o);
			// The harness's own handle on the page's newest context, for `resumeStageAudio` on a build without
			// stageAudio's `encStageAudio` (ENCORE_TV_FIXTURES=0, #3785).
			(globalThis as { __soundOnContext?: AudioContext }).__soundOnContext = this;
			const t = setInterval(() => {
				if (this.state === 'closed') clearInterval(t);
				else if (this.state === 'suspended' && !held.has(this) && navigator.userActivation?.hasBeenActive)
					void resume.call(this).catch(() => {});
			}, 200);
		}
	};
}
