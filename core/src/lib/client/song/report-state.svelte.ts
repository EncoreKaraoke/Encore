// G-10 Report a lyrics problem (D-29): what the sheet and the canvas's centre page (ENC-NGW-008) share, so they
// can't drift: the reason, the note, the send and its outcome. A failure, offline included, keeps the note.
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import { request } from '$lib/party/api';
import { REASONS, reportBody, sentFrom, type Reason } from './report';
import { songName, type SongName } from './detail';

export class ReportState {
	reason = $state<Reason | null>(null);
	note = $state('');
	sending = $state(false);
	outcome = $state<'sent' | 'failed' | null>(null);
	/** The song's name: the store's copy when it has one, else the detail's (D-36). */
	named = $state<SongName | null>(null);

	readonly #id: () => string;
	readonly #line: () => string | null;

	// `line`: the lyric line on screen when the guest opened this from their song (/turn); sent, never shown.
	constructor(id: () => string, line: () => string | null = () => null) {
		this.#id = id;
		this.#line = line;
		$effect(() => {
			const asked = this.#id();
			void songName(asked).then((n) => {
				if (asked === this.#id()) this.named = n;
			});
		});
	}

	get sub(): string | undefined {
		return this.named ? t.song.report.sub(this.named.title, this.named.artist) : undefined;
	}

	pick(next: Reason): void {
		this.reason = next;
		if (this.outcome === 'failed') this.outcome = null;
	}

	/** Arrows step through the reasons (a radio group, §6); the next reason, or null for any other key. */
	step(key: string): Reason | null {
		const by = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 0;
		if (!by) return null;
		const at = this.reason ? REASONS.indexOf(this.reason) : -1;
		const next = REASONS[(at + by + REASONS.length) % REASONS.length]!;
		this.pick(next);
		return next;
	}

	async send(): Promise<void> {
		if (!this.reason || this.sending) return;
		// Offline it fails at once to its plate (§5): a report never waits on the phone.
		if (party.connection !== 'online') {
			this.outcome = 'failed';
			return;
		}
		this.sending = true;
		const ctl = new AbortController();
		const timer = setTimeout(() => ctl.abort(), 10_000);
		const res = await request(`/api/songs/${encodeURIComponent(this.#id())}/lyrics-report`, {
			method: 'POST',
			body: JSON.stringify(reportBody(this.reason, this.note, this.#line())),
			signal: ctl.signal
		});
		clearTimeout(timer);
		this.sending = false;
		this.outcome = sentFrom(res) ? 'sent' : 'failed';
	}
}
