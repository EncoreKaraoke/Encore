// AR-36: guest and shared components import `t` from here. The TV imports $lib/copy/en-tv, admin $lib/copy/en-admin.
import { en } from './en';
import { BOX_KEYS, NOTICE_KEYS, type BoxKey, type NoticeArgs, type NoticeKey } from './keys';

export const t = en;
export { ord, plural, mmss } from './format';
export { BOX_KEYS, NOTICE_KEYS, type BoxKey, type NoticeArgs, type NoticeKey };

/** AR-39: the phone's sentence for a server notice `{ key: 'notice.<k>', ... }`; null for a key this build doesn't know. */
export function renderNotice(key: string, args: NoticeArgs): string | null {
	const k = key.startsWith('notice.') ? key.slice(7) : key;
	return (NOTICE_KEYS as readonly string[]).includes(k) ? en.notice[k as NoticeKey](args) : null;
}

/** AR-39: the phone's line for a box warning key (`box.maker`); null when unknown. */
export function renderBox(key: string): string | null {
	const k = key.startsWith('box.') ? key.slice(4) : key;
	return (BOX_KEYS as readonly string[]).includes(k) ? en.box[k as BoxKey].phone : null;
}
