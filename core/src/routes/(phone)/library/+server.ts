import { redirect } from '@sveltejs/kit';

// The Library tab is Songs' Ready chip now (#1475): an old link or bookmark lands there. 307, so no browser keeps it.
export const GET = () => redirect(307, '/');
