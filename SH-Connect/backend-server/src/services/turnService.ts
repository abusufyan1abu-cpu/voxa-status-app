import crypto from 'node:crypto';
import { config } from '../config/env.js';

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

function meteredDomain(): string {
  const domain = (process.env.METERED_TURN_DOMAIN || '').trim().toLowerCase();
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.metered\.live$/.test(domain) ? domain : '';
}

export function turnProvider(): 'metered' | 'coturn' | null {
  if (meteredDomain() && process.env.METERED_TURN_API_KEY?.trim()) return 'metered';
  if (config.turnServerUrl && config.turnSharedSecret) return 'coturn';
  return null;
}

// Cache only briefly; an expired/disabled provider credential must be fetched again.
let cached: { identity: string; until: number; servers: IceServer[] } | undefined;
let pending: { identity: string; value: Promise<IceServer[]> } | undefined;

function parseServers(body: unknown): IceServer[] {
  if (!Array.isArray(body) || body.length === 0 || body.length > 16) throw new Error('TURN provider unavailable.');
  const servers: IceServer[] = [];
  for (const entry of body) {
    if (!entry || typeof entry !== 'object') throw new Error('TURN provider unavailable.');
    const urls = Array.isArray(entry.urls) ? entry.urls : [entry.urls];
    if (urls.length === 0 || urls.length > 8 || urls.some((url: unknown) =>
      typeof url !== 'string' || url.length > 1024 || !/^(?:stun|stuns|turn|turns):[a-z0-9.-]+(?::\d{1,5})?(?:\?transport=(?:udp|tcp))?$/i.test(url))) {
      throw new Error('TURN provider unavailable.');
    }
    if (urls.some((url: string) => /^turns?:/i.test(url))) {
      if (typeof entry.username !== 'string' || !entry.username || entry.username.length > 1024 ||
          typeof entry.credential !== 'string' || !entry.credential || entry.credential.length > 2048) {
        throw new Error('TURN provider unavailable.');
      }
      servers.push({ urls, username: entry.username, credential: entry.credential });
    } else {
      servers.push({ urls });
    }
  }
  if (!servers.some(server => (server.urls as string[]).some(url => /^turns?:/i.test(url)))) {
    throw new Error('TURN provider unavailable.');
  }
  return servers;
}

async function meteredServers(): Promise<IceServer[]> {
  const domain = meteredDomain();
  const key = process.env.METERED_TURN_API_KEY!.trim();
  const identity = `${domain}:${key}`;
  if (cached?.identity === identity && cached.until > Date.now()) return cached.servers;
  if (pending?.identity === identity) return pending.value;
  const value = (async () => {
    try {
      const endpoint = new URL(`https://${domain}/api/v1/turn/credentials`);
      endpoint.searchParams.set('apiKey', key);
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(5000), redirect: 'error', cache: 'no-store' });
      if (!response.ok) throw new Error('TURN provider unavailable.');
      const text = await response.text();
      if (text.length > 32768) throw new Error('TURN provider unavailable.');
      const servers = parseServers(JSON.parse(text));
      cached = { identity, servers, until: Date.now() + 30000 };
      return servers;
    } catch {
      // Never propagate provider URLs, API keys, response bodies or fetch errors to logs/clients.
      throw new Error('TURN provider unavailable.');
    }
  })();
  pending = { identity, value };
  try { return await value; } finally { if (pending?.value === value) pending = undefined; }
}

export async function callIceConfiguration(userId: string, protectIp: boolean) {
  const provider = turnProvider();
  let servers: IceServer[] = [];
  if (provider === 'metered') servers = await meteredServers();
  if (provider === 'coturn') {
    const username = `${Math.floor(Date.now() / 1000) + 3600}:${userId}`;
    servers = [{ urls: config.turnServerUrl, username,
      credential: crypto.createHmac('sha1', config.turnSharedSecret).update(username).digest('base64') }];
  }
  if (protectIp) {
    if (!provider) throw new Error('TURN relay is not configured.');
    servers = servers.map(server => ({ ...server,
      urls: (Array.isArray(server.urls) ? server.urls : [server.urls]).filter(url => /^turns?:/i.test(url)),
    })).filter(server => server.urls.length > 0);
  } else if (!servers.some(server => (Array.isArray(server.urls) ? server.urls : [server.urls]).some(url => /^stuns?:/i.test(url)))) {
    servers.unshift({ urls: config.stunServerUrl || 'stun:stun.cloudflare.com:3478' });
  }
  return { iceServers: servers, iceTransportPolicy: protectIp ? 'relay' as const : 'all' as const };
}
