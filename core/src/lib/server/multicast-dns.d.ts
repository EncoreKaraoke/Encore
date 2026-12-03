// The slice of multicast-dns (MIT) that mdns.ts uses; the package ships no types.
declare module 'multicast-dns' {
	import type { EventEmitter } from 'node:events';

	export interface MdnsQuestion {
		name: string;
		type: string;
		/** `IN`, or `UNKNOWN_32769` when the unicast-response (QU) bit is set: dns-packet 5 keeps that bit. */
		class?: string;
	}
	export interface MdnsRecord {
		name: string;
		type: string;
		ttl?: number;
		class?: string;
		flush?: boolean;
		data?: unknown;
	}
	export interface MdnsPacket {
		id?: number;
		type: 'query' | 'response';
		flags?: number;
		questions?: MdnsQuestion[];
		answers?: MdnsRecord[];
		authorities?: MdnsRecord[];
		additionals?: MdnsRecord[];
	}
	export interface RemoteInfo {
		address: string;
		port: number;
	}
	export interface MulticastDns extends EventEmitter {
		send(packet: MdnsPacket, rinfo?: { address: string; port: number }, cb?: (err?: Error) => void): void;
		respond(packet: Omit<MdnsPacket, 'type'>, rinfo?: { address: string; port: number }, cb?: () => void): void;
		destroy(cb?: () => void): void;
	}
	export default function multicastDns(opts?: {
		port?: number;
		ip?: string;
		interface?: string;
		bind?: string | false;
		reuseAddr?: boolean;
		loopback?: boolean;
		ttl?: number;
		multicast?: boolean;
	}): MulticastDns;
}
