import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ExternalLink,
  Network,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Wifi,
} from 'lucide-react';
import type {
  ActiveConnectionDto,
  NetworkPrefsDto,
  PcHealthDto,
  PingResultDto,
  RunningProcessDto,
} from '@shared/ipc';
import { PageShell } from '../components/PageShell';
import { Button, Chip, ConfirmDialogCard } from '../components/Primitives';

function Sparkline({ values, color }: { values: readonly number[]; color: string }) {
  const path = useMemo(() => {
    if (values.length < 2) return '';
    const w = 180;
    const h = 36;
    const step = w / Math.max(1, values.length - 1);
    return values
      .map((v, i) => {
        const clamped = Math.max(0, Math.min(100, v));
        const x = i * step;
        const y = h - (clamped / 100) * (h - 4) - 2;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [values]);

  return (
    <svg viewBox="0 0 180 36" className="h-9 w-full" aria-hidden="true">
      <line x1="0" y1="34" x2="180" y2="34" stroke="var(--line)" strokeWidth="1" />
      {path && <path d={path} fill="none" stroke={color} strokeWidth="1.75" />}
    </svg>
  );
}

export function DiagnosePage() {
  const [tab, setTab] = useState<'health' | 'network' | 'connections' | 'fixers'>('health');
  const [health, setHealth] = useState<PcHealthDto | null>(null);
  const [cpuSeries, setCpuSeries] = useState<number[]>([]);
  const [ramSeries, setRamSeries] = useState<number[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loadingHealth, setLoadingHealth] = useState(true);

  const [prefs, setPrefs] = useState<NetworkPrefsDto>({
    schemaVersion: 1,
    pingHosts: [],
    statusLinks: [],
  });
  const [newHost, setNewHost] = useState('');
  const [pingResults, setPingResults] = useState<Record<string, PingResultDto>>({});
  const [pinging, setPinging] = useState(false);

  const [processes, setProcesses] = useState<RunningProcessDto[]>([]);
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [connections, setConnections] = useState<ActiveConnectionDto[]>([]);
  const [loadingConns, setLoadingConns] = useState(false);

  const [fixerOutput, setFixerOutput] = useState<{
    title: string;
    text: string;
    ok: boolean;
  } | null>(null);
  const [winsockConfirmOpen, setWinsockConfirmOpen] = useState(false);

  const refreshHealth = useCallback(async () => {
    const bridge = window.boostdeck;
    if (!bridge) return;
    setLoadingHealth(true);
    try {
      const [h, elev] = await Promise.all([
        bridge.diagnose.getHealth(),
        bridge.app.getElevationStatus(),
      ]);
      setHealth(h);
      setIsAdmin(elev.isAdmin);
    } finally {
      setLoadingHealth(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const bridge = window.boostdeck;
    if (!bridge) return;

    // Load lightweight prefs/elevation/processes immediately without waiting for WMI health.
    bridge.diagnose
      .getNetworkPrefs()
      .then((np) => {
        if (active) setPrefs(np);
      })
      .catch(() => undefined);
    bridge.app
      .getElevationStatus()
      .then((elev) => {
        if (active) setIsAdmin(elev.isAdmin);
      })
      .catch(() => undefined);
    bridge.background
      .listProcesses()
      .then((procs) => {
        if (active) setProcesses(procs);
      })
      .catch(() => undefined);

    bridge.diagnose
      .getHealth()
      .then((h) => {
        if (!active) return;
        setHealth(h);
        if (h.cpuLoadPct !== null) setCpuSeries([h.cpuLoadPct]);
        if (h.ramUsedPct !== null) setRamSeries([h.ramUsedPct]);
      })
      .finally(() => {
        if (active) setLoadingHealth(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // 1s live sparkline polling while PC Health tab is open and window is visible.
  useEffect(() => {
    if (tab !== 'health') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    const bridge = window.boostdeck;
    if (!bridge) return;
    let visible = !document.hidden;
    let timer: number | null = null;
    const sample = () => {
      void bridge.boost.getTelemetry().then((t) => {
        setCpuSeries((prev) => [...prev.slice(-29), t.cpuPct]);
        setRamSeries((prev) => [...prev.slice(-29), t.ramUsedPct]);
      });
    };
    const startTimer = () => {
      if (timer !== null || !visible) return;
      timer = window.setInterval(sample, 1000);
    };
    const stopTimer = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };
    const setVis = (next: boolean) => {
      visible = next && !document.hidden;
      if (visible) {
        sample();
        startTimer();
      } else {
        stopTimer();
      }
    };
    const onDocVis = () => setVis(!document.hidden);
    document.addEventListener('visibilitychange', onDocVis);
    const unsubWin = bridge.window.onVisibilityChanged(setVis);
    startTimer();
    return () => {
      stopTimer();
      document.removeEventListener('visibilitychange', onDocVis);
      unsubWin();
    };
  }, [tab]);

  const handleAddHost = async () => {
    const trimmed = newHost.trim();
    if (!trimmed || !window.boostdeck) return;
    const next: NetworkPrefsDto = {
      ...prefs,
      pingHosts: [...new Set([...prefs.pingHosts, trimmed])],
    };
    const saved = await window.boostdeck.diagnose.saveNetworkPrefs(next);
    setPrefs(saved);
    setNewHost('');
  };

  const handleRemoveHost = async (host: string) => {
    if (!window.boostdeck) return;
    const saved = await window.boostdeck.diagnose.saveNetworkPrefs({
      ...prefs,
      pingHosts: prefs.pingHosts.filter((h) => h !== host),
    });
    setPrefs(saved);
  };

  const handleTestAllPings = async () => {
    if (!window.boostdeck || prefs.pingHosts.length === 0) return;
    setPinging(true);
    try {
      for (const host of prefs.pingHosts) {
        const res = await window.boostdeck.diagnose.pingHost(host, 4);
        setPingResults((prev) => ({ ...prev, [host]: res }));
      }
    } finally {
      setPinging(false);
    }
  };

  const handleLoadConnections = async (pid: number) => {
    if (!window.boostdeck) return;
    setSelectedPid(pid);
    setLoadingConns(true);
    try {
      const conns = await window.boostdeck.diagnose.getConnections(pid);
      setConnections(conns);
    } finally {
      setLoadingConns(false);
    }
  };

  const handleFlushDns = async () => {
    const res = await window.boostdeck?.diagnose.flushDns();
    if (res) {
      setFixerOutput({ title: 'Flush DNS', text: res.output, ok: res.ok });
    }
  };

  const handleWinsockReset = async () => {
    setWinsockConfirmOpen(false);
    const res = await window.boostdeck?.diagnose.resetWinsock(true);
    if (res) {
      setFixerOutput({ title: 'Winsock reset', text: res.output, ok: res.ok });
    }
  };

  return (
    <PageShell
      title="Diagnose"
      subtitle="Gaming PC health, live sparklines, editable ping tests, official server links, local game connections, and network fixers."
      actions={
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={<RefreshCw size={14} strokeWidth={1.5} />}
          onClick={() => void refreshHealth()}
        >
          Refresh health
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1 border-b border-[var(--line)] pb-2">
          {(
            [
              ['health', 'PC Health', Activity],
              ['network', 'Network & Servers', Wifi],
              ['connections', 'Active Connections', Network],
              ['fixers', 'Network Fixers', ShieldAlert],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-[13px] font-medium cursor-pointer ${
                tab === id
                  ? 'border border-[var(--line-strong)] bg-[var(--raised)] text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Icon size={14} strokeWidth={1.5} />
              {label}
            </button>
          ))}
        </div>

        {tab === 'health' && (
          <div className="space-y-4">
            {loadingHealth && !health ? (
              <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-6 text-[13px] text-[var(--muted)]">
                Reading PC health telemetry…
              </div>
            ) : health ? (
              <>
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
                    <p className="text-[12px] text-[var(--muted)]">CPU load</p>
                    <p className="mt-1 font-mono-num text-[22px] font-semibold text-[var(--text)]">
                      {health.cpuLoadPct !== null
                        ? `${health.cpuLoadPct}%`
                        : 'Not available on this PC'}
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]">
                      {health.cpuModel ?? 'CPU model unavailable'}
                    </p>
                    <div className="mt-2">
                      <Sparkline values={cpuSeries} color="var(--signal)" />
                    </div>
                  </div>
                  <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
                    <p className="text-[12px] text-[var(--muted)]">Memory usage</p>
                    <p className="mt-1 font-mono-num text-[22px] font-semibold text-[var(--text)]">
                      {health.ramUsedPct !== null
                        ? `${health.ramUsedPct}%`
                        : 'Not available on this PC'}
                    </p>
                    <p className="mt-0.5 font-mono-num text-[12px] text-[var(--text-secondary)]">
                      {health.ramUsedGb !== null && health.ramTotalGb !== null
                        ? `${health.ramUsedGb} / ${health.ramTotalGb} GB`
                        : 'Not available on this PC'}
                    </p>
                    <div className="mt-2">
                      <Sparkline values={ramSeries} color="var(--info)" />
                    </div>
                  </div>
                  <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
                    <p className="text-[12px] text-[var(--muted)]">CPU temperature</p>
                    <p className="mt-1 font-mono-num text-[22px] font-semibold text-[var(--text)]">
                      {health.cpuTempC !== null
                        ? `${health.cpuTempC} °C`
                        : 'Not available on this PC'}
                    </p>
                    <p className="mt-2 text-[12px] text-[var(--text-secondary)]">
                      Power plan: {health.activePowerPlan ?? 'Not available'}
                    </p>
                    <p className="text-[12px] text-[var(--text-secondary)]">
                      Game Mode: {health.gameModeLabel} · Startup items:{' '}
                      {health.startupCount !== null ? health.startupCount : 'N/A'}
                    </p>
                  </div>
                </div>

                {/* GPUs */}
                <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
                  <h2 className="text-[13px] font-semibold text-[var(--text)]">
                    Graphics drivers (read-only)
                  </h2>
                  {health.gpus.length === 0 ? (
                    <p className="mt-2 text-[12px] text-[var(--muted)]">
                      Not available on this PC.
                    </p>
                  ) : (
                    <ul className="mt-2 divide-y divide-[var(--line)]">
                      {health.gpus.map((g, i) => (
                        <li
                          key={`${g.name}-${i}`}
                          className="flex flex-wrap justify-between gap-2 py-2 text-[13px]"
                        >
                          <span className="font-medium text-[var(--text)]">{g.name}</span>
                          <span className="font-mono-num text-[12px] text-[var(--muted)]">
                            Driver {g.driverVersion ?? 'N/A'} · {g.driverDate ?? 'date N/A'}
                            {g.driverAgeDays !== null ? ` (${g.driverAgeDays}d old)` : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Drives */}
                <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4">
                  <h2 className="text-[13px] font-semibold text-[var(--text)]">Drives</h2>
                  <div className="mt-2 space-y-2.5">
                    {health.drives.map((d) => (
                      <div key={d.mount}>
                        <div className="flex items-center justify-between text-[12px]">
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num font-medium text-[var(--text)]">
                              {d.mount}
                            </span>
                            {d.hasGames && <Chip tone="signal">Games</Chip>}
                          </div>
                          <span className="font-mono-num text-[var(--muted)]">
                            {d.freeGb} GB free of {d.totalGb} GB ({d.usedPct}% used)
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg)]">
                          <div
                            className={`h-full ${d.usedPct > 90 ? 'bg-[var(--danger)]' : 'bg-[var(--signal)]'}`}
                            style={{ width: `${Math.min(100, d.usedPct)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>

                {health.sensorNotes.length > 0 && (
                  <p className="text-[12px] text-[var(--muted)]">{health.sensorNotes.join(' ')}</p>
                )}
              </>
            ) : null}
          </div>
        )}

        {tab === 'network' && (
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14px] font-semibold text-[var(--text)]">Ping check</h2>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={pinging || prefs.pingHosts.length === 0}
                  onClick={() => void handleTestAllPings()}
                >
                  {pinging ? 'Pinging…' : 'Test hosts'}
                </Button>
              </div>
              <p className="text-[12px] text-[var(--muted)]">
                Runs Windows ping.exe only when you click Test hosts. No automatic background calls.
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newHost}
                  onChange={(e) => setNewHost(e.target.value)}
                  placeholder="Add host or IP (e.g. 9.9.9.9)"
                  className="h-8 flex-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 font-mono-num text-[12px] text-[var(--text)]"
                />
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={<Plus size={12} />}
                  onClick={() => void handleAddHost()}
                >
                  Add
                </Button>
              </div>
              <ul className="divide-y divide-[var(--line)]">
                {prefs.pingHosts.map((host) => {
                  const res = pingResults[host];
                  return (
                    <li
                      key={host}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12px]"
                    >
                      <div>
                        <span className="font-mono-num font-medium text-[var(--text)]">{host}</span>
                        {res ? (
                          <div className="font-mono-num text-[var(--muted)]">
                            {res.error
                              ? res.error
                              : `Avg ${res.avgMs ?? '—'} ms · Min ${res.minMs ?? '—'} · Max ${res.maxMs ?? '—'} · Jitter ${res.jitterMs ?? '—'} ms · Loss ${res.lossPct}%`}
                          </div>
                        ) : (
                          <div className="text-[var(--muted)]">Not tested yet</div>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove ${host}`}
                        onClick={() => void handleRemoveHost(host)}
                        className="rounded-[4px] p-1 text-[var(--muted)] hover:text-[var(--danger)] cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4 space-y-3">
              <h2 className="text-[14px] font-semibold text-[var(--text)]">
                Official game server status pages
              </h2>
              <p className="text-[12px] text-[var(--muted)]">
                Opens the official HTTPS page in your browser. BoostDeck does not scrape status
                sites.
              </p>
              <ul className="divide-y divide-[var(--line)]">
                {prefs.statusLinks.map((link) => (
                  <li key={link.id} className="flex items-center justify-between gap-2 py-2">
                    <span className="text-[13px] text-[var(--text)]">{link.name}</span>
                    <Button
                      size="sm"
                      variant="secondary"
                      leadingIcon={<ExternalLink size={12} />}
                      onClick={() => void window.boostdeck?.diagnose.openStatusUrl(link.url)}
                    >
                      Open
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}

        {tab === 'connections' && (
          <section className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[14px] font-semibold text-[var(--text)]">
                  Active TCP connections (local only)
                </h2>
                <p className="text-[12px] text-[var(--muted)]">
                  Select one running process to view its local numeric sockets. No external lookups
                  and nothing is saved.
                </p>
              </div>
              <select
                value={selectedPid ?? ''}
                onChange={(e) => {
                  const pid = Number(e.target.value);
                  if (pid > 0) void handleLoadConnections(pid);
                }}
                className="h-8 max-w-[280px] rounded-[5px] border border-[var(--line)] bg-[var(--bg)] px-2.5 text-[12px] text-[var(--text)]"
              >
                <option value="">Choose a running app…</option>
                {processes.map((p) => (
                  <option key={`${p.exe}-${p.pid}`} value={p.pid}>
                    {p.name} (PID {p.pid})
                  </option>
                ))}
              </select>
            </div>
            {loadingConns ? (
              <p className="text-[12px] text-[var(--muted)]">Reading sockets…</p>
            ) : selectedPid === null ? (
              <p className="text-[12px] text-[var(--muted)]">Select a running process above.</p>
            ) : connections.length === 0 ? (
              <p className="text-[12px] text-[var(--muted)]">
                No active Established or Listen TCP connections for PID {selectedPid}.
              </p>
            ) : (
              <table className="w-full text-left font-mono-num text-[12px]">
                <thead className="border-b border-[var(--line)] text-[var(--muted)]">
                  <tr>
                    <th className="py-1.5">Local</th>
                    <th className="py-1.5">Remote</th>
                    <th className="py-1.5">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {connections.map((c, idx) => (
                    <tr key={`${c.localPort}-${c.remoteAddress}-${c.remotePort}-${idx}`}>
                      <td className="py-1.5 text-[var(--text)]">
                        {c.localAddress}:{c.localPort}
                      </td>
                      <td className="py-1.5 text-[var(--text-secondary)]">
                        {c.remoteAddress}:{c.remotePort}
                      </td>
                      <td className="py-1.5 text-[var(--muted)]">{c.state}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        )}

        {tab === 'fixers' && (
          <div className="space-y-4">
            <section className="divide-y divide-[var(--line)] rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
              <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:flex-nowrap">
                <div className="min-w-0 flex-1">
                  <h3 className="text-[14px] font-medium text-[var(--text)]">Flush DNS cache</h3>
                  <p className="mt-0.5 text-[12px] text-[var(--muted)]">
                    Runs <code className="font-mono-num">ipconfig.exe /flushdns</code> (requires
                    Administrator on Windows 11). Windows rebuilds DNS entries automatically.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  className="shrink-0"
                  onClick={() => void handleFlushDns()}
                >
                  Flush DNS
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4 p-4 sm:flex-nowrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[14px] font-medium text-[var(--text)]">
                      Reset Winsock catalog
                    </h3>
                    <Chip tone="danger">Cannot be undone</Chip>
                  </div>
                  <p className="mt-0.5 text-[12px] text-[var(--muted)]">
                    Runs <code className="font-mono-num">netsh.exe winsock reset</code>. Requires
                    Administrator, may break VPN or proxy adapters, cannot be undone, and needs a
                    Windows restart.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="danger"
                  className="shrink-0"
                  disabled={!isAdmin}
                  onClick={() => setWinsockConfirmOpen(true)}
                >
                  Reset Winsock…
                </Button>
              </div>
            </section>

            {fixerOutput && (
              <pre
                className={`overflow-x-auto rounded-[6px] border px-4 py-3 font-mono-num text-[12px] whitespace-pre-wrap ${
                  fixerOutput.ok
                    ? 'border-[var(--line-strong)] bg-[var(--surface)] text-[var(--text)]'
                    : 'border-[var(--danger)]/40 bg-[var(--danger-soft)] text-[var(--danger)]'
                }`}
              >
                {`${fixerOutput.title}:\n${fixerOutput.text}`}
              </pre>
            )}
          </div>
        )}
      </div>

      {winsockConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-4">
          <div className="w-full max-w-[500px]">
            <ConfirmDialogCard
              title="Reset Windows Winsock catalog?"
              risk="high"
              summary="This action cannot be undone and requires a Windows restart before taking full effect."
              changes={[
                'Runs: netsh.exe winsock reset',
                'Cannot be undone — BoostDeck cannot journal or revert a Winsock reset.',
                'Can break VPN clients, proxy adapters, or custom network filters that register Layered Service Providers.',
                'Requires restarting Windows afterward.',
              ]}
              confirmLabel="Reset Winsock anyway"
              onCancel={() => setWinsockConfirmOpen(false)}
              onConfirm={() => void handleWinsockReset()}
            />
          </div>
        </div>
      )}
    </PageShell>
  );
}
