// ENC-NGSET-010 AT-SET-25: This box is the Server admin's only. A host or a guest gets not found, never a locked page,
// so the route says nothing about the box to them. The admin APIs it reads check the session again.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (!locals.caller.isAdmin) error(404);
	return {};
};
