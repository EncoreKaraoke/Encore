// G-15: a cold load of `/save/[mediaId]` renders Discover with the sheet open over it (AR-32), so it takes Discover's
// load (the layout's gate first, then the streamed lists).
export { load } from '../../discover/+page.server';
