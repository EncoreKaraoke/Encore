// ADM-SH-10: an admin URL with no screen yet still goes through the layout gate, so signed out it lands on sign-in
// (and never says which screens exist). shortcut: each A-* PR adds its own route, which wins over this one.
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent }) => {
	await parent();
	error(404);
};
