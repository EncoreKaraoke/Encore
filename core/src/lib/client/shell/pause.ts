// H-05 §6: Pause or Resume the song on stage, from the drawer's card, the Singing sheet or the singer's mini-bar
// (#5615). The toast lands on the ack, with the TV's line and its Undo while the song is unchanged.
import { t } from '$lib/copy';
import { party } from '$lib/party/store.svelte';
import { ops } from './session';

export function togglePause(): void {
	const turnId = party.now?.turnId;
	if (!turnId) return;
	const me = party.me?.singerId;
	const by = (me && party.people.get(me)?.firstName) || t.state.someone;
	const inverseWhile = () => party.now?.turnId === turnId;
	if (party.now?.state === 'paused')
		ops()?.run(
			{ op: 'play.resume' },
			{
				// #4641: a Resume that put the song back in its intro played nothing: no toast (read once its deltas are in).
				message: () => (party.now?.state === 'intro' ? '' : t.toast.playing),
				tv: t.notice.play({ by }),
				inverse: { op: 'play.pause' },
				inverseWhile
			}
		);
	else
		ops()?.run(
			{ op: 'play.pause' },
			{ message: t.toast.paused, tv: t.notice.pause({ by }), inverse: { op: 'play.resume' }, inverseWhile }
		);
}
