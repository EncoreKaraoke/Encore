// What every /api/me/playlists handler shares (03 D-08, §1.3): the caller from the session, never from the request;
// 03's write cap on the one shared bucket; and a 500 that names no detail (withCaller, #3839).
import type { EncoreApp } from '../app';
import { withCaller, writerKey, type CallerEvent } from '../http/with-caller';
import { historyOwner } from '../nights/service';
import type { HistoryOwner } from '../nights/repository';

export function asCaller(
	event: CallerEvent,
	kind: 'read' | 'write',
	fn: (app: EncoreApp, owner: HistoryOwner) => Response | Promise<Response>
): Promise<Response> {
	return withCaller(
		event,
		{
			tag: 'playlists',
			who: (app, e) => historyOwner(app, e.cookies, e),
			cap: kind === 'write' ? 'write' : undefined,
			writer: (c) => writerKey(c.me)
		},
		(app, caller) => fn(app, caller.owner)
	);
}
