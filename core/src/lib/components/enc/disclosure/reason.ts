// Lean §3.6b P3: a dimmed control says why when someone reaches for it, as one toast at most every 1.5 s (S-01).
import type { Component } from 'svelte';
import { offlineLine } from './tap-offline';
import Wifi from '$lib/components/enc/icons/Wifi.svelte';
import { toast } from '$lib/components/enc/toast/toast';

export const REASON_GAP_MS = 1500;

let lastAt = -Infinity;

/** Shows `reason` as an info toast unless one showed in the last 1.5 s; true when it showed. */
export function tapReason(reason: string, icon?: Component, now = Date.now()): boolean {
	if (now - lastAt < REASON_GAP_MS) return false;
	lastAt = now;
	toast.info(reason, icon ? { icon } : {});
	return true;
}

/** The reason for a control the connection dimmed, and only those: any other dimmed control keeps its own. */
export const tapOffline = (now = Date.now()): boolean => tapReason(offlineLine(), Wifi, now);
