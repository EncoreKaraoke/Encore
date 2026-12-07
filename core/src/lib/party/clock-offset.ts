// Core's clock as a page reads it: the TV's `tv:ping` / `tv:pong` and a phone's `hb` (#3586) each give one sample.

const OFFSET_SAMPLES = 8;

/** Core's clock minus this page's, from the minimum-RTT ping of the last 8 (NTP's rule: the least-queued sample). */
export class ClockOffset {
	#samples: { rtt: number; offset: number }[] = [];

	add(t0: number, serverAt: number, t1: number): void {
		const rtt = t1 - t0;
		if (!Number.isFinite(rtt) || rtt < 0) return;
		this.#samples.push({ rtt, offset: serverAt - (t0 + rtt / 2) });
		if (this.#samples.length > OFFSET_SAMPLES) this.#samples.shift();
	}

	/** Null until the first pong. */
	get offsetMs(): number | null {
		if (this.#samples.length === 0) return null;
		return this.#samples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).offset;
	}
}
