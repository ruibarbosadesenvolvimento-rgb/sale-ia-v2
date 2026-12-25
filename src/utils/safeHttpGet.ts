import axios, { AxiosResponse } from 'axios';
import { lookup as dnsLookup } from 'dns/promises';
import { isIP } from 'net';

type SafeGetOptions = {
  timeoutMs?: number;
  maxBytes?: number;
  headers?: Record<string, string>;
  responseType?: 'arraybuffer' | 'text';
};

function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168)) ||
      (a === 192 && b === 88 && c === 99) ||
      (a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) ||
      (a === 203 && b === 0 && c === 113));
  }

  if (version === 6) {
    const normalized = address.toLowerCase().replace(/^\[|\]$/g, '');
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (isIP(mapped) === 4) return isPublicAddress(mapped);
      const groups = mapped.split(':');
      const last = Number.parseInt(groups[groups.length - 1], 16);
      const previous = Number.parseInt(groups[groups.length - 2] || '0', 16);
      return isPublicAddress([previous >> 8, previous & 255, last >> 8, last & 255].join('.'));
    }

    const expanded = normalized.includes('::')
      ? (() => {
          const halves = normalized.split('::');
          const left = halves[0] ? halves[0].split(':') : [];
          const right = halves[1] ? halves[1].split(':') : [];
          return [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
        })()
      : normalized.split(':');
    if (expanded.length !== 8) return false;
    const first = Number.parseInt(expanded[0], 16);
    const second = Number.parseInt(expanded[1], 16);
    return (first & 0xe000) === 0x2000 && first !== 0x2002 &&
      !(first === 0x2001 && (second <= 0x01ff || second === 0x0db8));
  }

  return false;
}

async function resolvePublicAddress(hostname: string): Promise<{ address: string; family: number }> {
  if (isIP(hostname)) {
    if (!isPublicAddress(hostname)) throw new Error('UNSAFE_TARGET_ADDRESS');
    return { address: hostname, family: isIP(hostname) };
  }

  const records = await dnsLookup(hostname, { all: true, verbatim: true });
  const publicRecord = records.find(record => isPublicAddress(record.address));
  if (!publicRecord) throw new Error('UNSAFE_OR_UNRESOLVABLE_TARGET');
  return { address: publicRecord.address, family: publicRecord.family };
}

function validateTarget(raw: string): URL {
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol) ||
      !url.hostname ||
      url.username ||
      url.password ||
      (url.port && !((url.protocol === 'http:' && url.port === '80') ||
        (url.protocol === 'https:' && url.port === '443')))) {
    throw new Error('UNSAFE_TARGET_URL');
  }
  return url;
}

/** GET an external resource with DNS pinning, private-IP blocking and redirect revalidation. */
export async function safeHttpGet<T = any>(
  rawUrl: string,
  options: SafeGetOptions = {},
): Promise<AxiosResponse<T> & { finalUrl?: string }> {
  let current = validateTarget(rawUrl);
  const timeout = options.timeoutMs ?? 10000;
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;

  for (let redirect = 0; redirect <= 5; redirect++) {
    const resolved = await resolvePublicAddress(current.hostname);
    const pinnedLookup = ((
      _hostname: string,
      lookupOptions: any,
      callback: (...args: any[]) => void,
    ) => {
      if (lookupOptions?.all) callback(null, [{ address: resolved.address, family: resolved.family }]);
      else callback(null, resolved.address, resolved.family);
    }) as any;

    const response = await axios.get<T>(current.toString(), {
      timeout,
      maxRedirects: 0,
      maxContentLength: maxBytes,
      maxBodyLength: maxBytes,
      proxy: false,
      ...(options.responseType ? { responseType: options.responseType } : {}),
      validateStatus: () => true,
      headers: { 'User-Agent': 'SALE-IA-V2-SafeFetcher/1.0', ...options.headers },
      lookup: pinnedLookup,
    });

    const location = response.headers?.location;
    if (response.status >= 300 && response.status < 400 && location) {
      if (redirect === 5) throw new Error('TOO_MANY_REDIRECTS');
      const next = new URL(location, current);
      if (current.protocol === 'https:' && next.protocol !== 'https:') throw new Error('UNSAFE_REDIRECT_DOWNGRADE');
      current = validateTarget(next.toString());
      continue;
    }
    return Object.assign(response, { finalUrl: current.toString() });
  }
  throw new Error('TOO_MANY_REDIRECTS');
}
