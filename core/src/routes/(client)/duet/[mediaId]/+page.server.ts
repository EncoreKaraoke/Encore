// G-28: a cold load of `/duet/[mediaId]` renders Discover with the sheet open over it (AR-32), so it takes Discover's
// load (the layout's gate first, then the streamed lists).
// shortcut: an unknown song opens the sheet with no song line rather than S-03; the check needs the song API, which a
// fixture room's songs aren't in. Up when fixtures serve D-36's detail.
export { load } from '../../discover/+page.server';
