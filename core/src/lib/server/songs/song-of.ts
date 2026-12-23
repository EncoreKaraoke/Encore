// A media row as the wire's `Song` (D-01). It lives in the contract, so a phone reads `/api/library`'s rows the same
// way (ENC-NGSR-001); the server's callers keep this path.
// Relative imports only: server.ts reaches this.
export { songOf } from '../../contract/song-of';
