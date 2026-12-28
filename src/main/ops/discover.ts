export const DISCOVER_FEED_URL =
  'https://raw.githubusercontent.com/MeKaushal05/BoostDeck/main/docs/discover-feed.json';
export const DISCOVER_MAX_BYTES = 128 * 1024;
export const DISCOVER_TIMEOUT_MS = 8_000;

export interface DiscoverEntryDto {
  id: string;
  title: string;
  summary: string;
  releaseDate: string;
  url: string;
}

export interface DiscoverFeedDto {
  schemaVersion: 1;
  updatedAt: string;
  entries: DiscoverEntryDto[];
}

export function isValidDiscoverUrl(url: string): boolean {
  if (typeof url !== 'string' || /[\0\r\n\t]/.test(url)) return false;
  try {
    const parsed = new URL(url.trim());
    return (
      parsed.protocol === 'https:' &&
      Boolean(parsed.hostname) &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}

export function validateDiscoverFeed(raw: unknown): DiscoverFeedDto {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Discover feed must be a JSON object.');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    throw new Error(`Unsupported Discover feed schemaVersion: ${String(obj.schemaVersion)}`);
  }
  if (typeof obj.updatedAt !== 'string' || !Array.isArray(obj.entries)) {
    throw new Error('Discover feed is missing updatedAt or entries array.');
  }
  const entries: DiscoverEntryDto[] = [];
  for (const item of obj.entries) {
    if (!item || typeof item !== 'object') {
      throw new Error('Discover entry must be an object.');
    }
    const e = item as Record<string, unknown>;
    if (
      typeof e.id !== 'string' ||
      typeof e.title !== 'string' ||
      typeof e.summary !== 'string' ||
      typeof e.releaseDate !== 'string' ||
      typeof e.url !== 'string' ||
      !isValidDiscoverUrl(e.url)
    ) {
      throw new Error('Discover entry failed schema or HTTPS URL validation.');
    }
    entries.push({
      id: e.id.slice(0, 64),
      title: e.title.slice(0, 120),
      summary: e.summary.slice(0, 400),
      releaseDate: e.releaseDate.slice(0, 32),
      url: e.url,
    });
  }
  return {
    schemaVersion: 1,
    updatedAt: obj.updatedAt.slice(0, 32),
    entries,
  };
}

export async function fetchDiscoverFeed(options: {
  enabled: boolean;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
}): Promise<
  { status: 'ok'; feed: DiscoverFeedDto } | { status: 'disabled' | 'error'; message: string }
> {
  if (!options.enabled) {
    return { status: 'disabled', message: 'Discover is disabled. No network request was sent.' };
  }
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DISCOVER_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DISCOVER_MAX_BYTES;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchFn(DISCOVER_FEED_URL, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
    });
    if (!res.ok) {
      return { status: 'error', message: `Feed request failed with HTTP ${res.status}.` };
    }
    const contentLen = Number(res.headers.get('content-length') ?? 0);
    if (contentLen > maxBytes) {
      return { status: 'error', message: `Feed exceeds maximum allowed size (${maxBytes} bytes).` };
    }
    let text: string;
    if (res.body) {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            await reader.cancel().catch(() => undefined);
            return {
              status: 'error',
              message: `Feed exceeds maximum allowed size (${maxBytes} bytes).`,
            };
          }
          chunks.push(value);
        }
      }
      text = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
    } else {
      text = await res.text();
      if (Buffer.byteLength(text, 'utf8') > maxBytes) {
        return {
          status: 'error',
          message: `Feed exceeds maximum allowed size (${maxBytes} bytes).`,
        };
      }
    }
    const parsed: unknown = JSON.parse(text);
    return { status: 'ok', feed: validateDiscoverFeed(parsed) };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? `Feed request timed out after ${Math.round(timeoutMs / 1000)}s.`
        : err instanceof Error
          ? err.message
          : String(err);
    return { status: 'error', message: msg };
  } finally {
    clearTimeout(timer);
  }
}
