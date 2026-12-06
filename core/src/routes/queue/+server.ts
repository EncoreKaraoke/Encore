// `/queue` went with the old dock: a phone that still has it open lands on the Line instead of a 404 when it reloads.
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => redirect(307, '/line');
