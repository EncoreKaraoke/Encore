// The redesign's HTTP envelope (03 §1.3): every new `/api/…` handler answers ApiOk or ApiError through these two.
import { json } from '@sveltejs/kit';
import type { ApiError, ApiOk, ErrorCode } from '$lib/contract';

export const apiOk = <T>(data: T) => json({ ok: true, data } satisfies ApiOk<T>);

export const apiFail = (
	status: number,
	code: ErrorCode,
	retryable = false,
	headers?: HeadersInit,
	detail?: Record<string, string>
) => json({ ok: false, code, retryable, ...(detail ? { detail } : {}) } satisfies ApiError, { status, headers });
