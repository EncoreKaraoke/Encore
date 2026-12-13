// #5577: one read, shared by its API handler and the page loads that show it, so a load calls the service instead of
// fetching the app's own `/api`. A fixture build answers a read from the served fixture room first (fixture-first.ts).
import type { ErrorCode } from '$lib/contract';
import type { CallerEvent } from '../http/with-caller';
import { apiFail, apiOk } from '../http/api';

export type Read<T> = { ok: true; data: T } | { ok: false; status: number; code: ErrorCode };

export const readOk = <T>(data: T): Read<T> => ({ ok: true, data });
export const readFail = (status: number, code: ErrorCode): Read<never> => ({ ok: false, status, code });

/** The handler's answer, on the 03 §1.3 envelope. */
export const readResponse = <T>(r: Read<T>): Response => (r.ok ? apiOk(r.data) : apiFail(r.status, r.code));

/** The load's answer: the data, or null for a refusal (the page shows its error line). */
export const readData = <T>(r: Read<T>): T | null => (r.ok ? r.data : null);

/** What a read and the fixture door need from a request: the caller, and where it came from. */
export type ReadEvent = CallerEvent & { getClientAddress(): string };

/** The reads a fixture room can answer. */
export type ReadKey = { kind: 'crates'; query: URLSearchParams } | { kind: 'crate'; id: string };
