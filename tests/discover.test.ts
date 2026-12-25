import { describe, expect, it } from 'vitest';
import {
  DISCOVER_FEED_URL,
  fetchDiscoverFeed,
  validateDiscoverFeed,
} from '../src/main/ops/discover';

describe('Discover opt-in static feed', () => {
  it('never sends a network request when disabled', async () => {
    let called = false;
    const res = await fetchDiscoverFeed({
      enabled: false,
      fetchFn: async () => {
        called = true;
        throw new Error('must not be called');
      },
    });
    expect(called).toBe(false);
    expect(res.status).toBe('disabled');
  });

  it('accepts an empty valid feed and rejects oversized or invalid schemas/links', async () => {
    const empty = validateDiscoverFeed({
      schemaVersion: 1,
      updatedAt: '2026-12-25',
      entries: [],
    });
    expect(empty.entries).toEqual([]);

    expect(() =>
      validateDiscoverFeed({
        schemaVersion: 1,
        updatedAt: '2026-12-25',
        entries: [
          {
            id: '1',
            title: 'Bad',
            summary: 'Insecure',
            releaseDate: '2026',
            url: 'http://example.com',
          },
        ],
      }),
    ).toThrow();

    let requestedUrl = '';
    const ok = await fetchDiscoverFeed({
      enabled: true,
      fetchFn: async (url) => {
        requestedUrl = String(url);
        return new Response(
          JSON.stringify({ schemaVersion: 1, updatedAt: '2026-12-25', entries: [] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
    });
    expect(requestedUrl).toBe(DISCOVER_FEED_URL);
    expect(ok.status).toBe('ok');

    const tooBig = await fetchDiscoverFeed({
      enabled: true,
      maxBytes: 100,
      fetchFn: async () => new Response('x'.repeat(200), { status: 200 }),
    });
    expect(tooBig.status).toBe('error');
  });
});
