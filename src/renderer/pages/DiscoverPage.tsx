import { useState } from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import type { DiscoverFeedDto } from '@shared/ipc';
import { PageShell } from '../components/PageShell';
import { Button } from '../components/Primitives';

const FEED_URL =
  'https://raw.githubusercontent.com/MeKaushal05/BoostDeck/main/docs/discover-feed.json';

interface DiscoverPageProps {
  onDisable: () => void;
}

export function DiscoverPage({ onDisable }: DiscoverPageProps) {
  const [consented, setConsented] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feed, setFeed] = useState<DiscoverFeedDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFetch = async () => {
    setConsented(true);
    setLoading(true);
    setError(null);
    try {
      const res = await window.boostdeck?.discover.fetchFeed(true);
      if (res?.status === 'ok') {
        setFeed(res.feed);
      } else {
        setError(res?.message ?? 'Unable to fetch feed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <PageShell
      title="Discover"
      subtitle="Optional, off-by-default static feed. Never sends game names, process lists, or identifiers."
      actions={
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setFeed(null);
            setConsented(false);
            setError(null);
            onDisable();
          }}
        >
          Disable & hide
        </Button>
      }
    >
      {!consented ? (
        <section className="max-w-[640px] space-y-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-center gap-2 text-[var(--text)]">
            <Globe size={18} strokeWidth={1.5} className="text-[var(--signal-text)]" />
            <h2 className="font-display text-[18px] font-semibold">Before any network request</h2>
          </div>
          <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
            Clicking <strong>Fetch static feed</strong> sends a single read-only HTTPS GET request
            with no cookies, no user identifiers, and no telemetry to:
          </p>
          <p className="break-all rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 font-mono-num text-[12px] text-[var(--text)]">
            {FEED_URL}
          </p>
          <p className="text-[12px] text-[var(--muted)]">
            Responses are capped at 128 KB, timed out after 8 seconds, validated against a strict
            JSON schema, and rendered strictly as plain text. Links open only over HTTPS in your
            system browser.
          </p>
          <div className="pt-1">
            <Button
              size="sm"
              variant="primary"
              disabled={loading}
              onClick={() => void handleFetch()}
            >
              Fetch static feed
            </Button>
          </div>
        </section>
      ) : loading ? (
        <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-6 text-[13px] text-[var(--muted)]">
          Fetching public feed…
        </div>
      ) : error ? (
        <div className="rounded-[6px] border border-[var(--danger)]/40 bg-[var(--danger-soft)] p-4 text-[13px] text-[var(--danger)]">
          {error}
        </div>
      ) : !feed || feed.entries.length === 0 ? (
        <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-6 text-[13px] text-[var(--muted)]">
          No entries yet.{feed ? ` Last checked feed date: ${feed.updatedAt}.` : ''}
        </div>
      ) : (
        <ul className="space-y-3">
          {feed.entries.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4"
            >
              <div>
                <h3 className="text-[14px] font-medium text-[var(--text)]">{entry.title}</h3>
                <p className="mt-0.5 text-[12px] text-[var(--muted)]">{entry.summary}</p>
                <p className="mt-1 font-mono-num text-[12px] text-[var(--text-secondary)]">
                  {entry.releaseDate}
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<ExternalLink size={12} />}
                onClick={() => void window.boostdeck?.discover.openUrl(entry.url)}
              >
                Open link
              </Button>
            </li>
          ))}
        </ul>
      )}
    </PageShell>
  );
}
