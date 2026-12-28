import path from 'node:path';
import { runExec, runInternalPowerShell, type ExecRunner } from '../exec';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';

export interface PingResultDto {
  host: string;
  sent: number;
  received: number;
  lossPct: number;
  minMs: number | null;
  avgMs: number | null;
  maxMs: number | null;
  jitterMs: number | null;
  samplesMs: number[];
  error?: string;
}

export interface ServerStatusLinkDto {
  id: string;
  name: string;
  url: string;
}

export interface NetworkPrefsFile {
  schemaVersion: 1;
  pingHosts: string[];
  statusLinks: ServerStatusLinkDto[];
}

export interface ActiveConnectionDto {
  localAddress: string;
  localPort: number;
  remoteAddress: string;
  remotePort: number;
  state: string;
}

export const DEFAULT_NETWORK_PREFS: NetworkPrefsFile = {
  schemaVersion: 1,
  pingHosts: ['1.1.1.1', '8.8.8.8', 'dns.google'],
  statusLinks: [
    { id: 'steam', name: 'Steam Status', url: 'https://steamstat.us' },
    { id: 'xbox', name: 'Xbox Status', url: 'https://support.xbox.com/xbox-live-status' },
    { id: 'epic', name: 'Epic Games Status', url: 'https://status.epicgames.com' },
    { id: 'riot', name: 'Riot Games Status', url: 'https://status.riotgames.com' },
    { id: 'ea', name: 'EA Help Status', url: 'https://help.ea.com/en/ea-help/' },
    { id: 'ubisoft', name: 'Ubisoft Status', url: 'https://www.ubisoft.com/en-us/help' },
    { id: 'roblox', name: 'Roblox Status', url: 'https://status.roblox.com' },
  ],
};

const SAFE_PING_HOST_RE =
  /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*|[0-9a-fA-F:]{2,45})$/;

export function isValidPingHost(host: string): boolean {
  if (typeof host !== 'string') return false;
  const trimmed = host.trim();
  if (!trimmed || trimmed.length > 253 || trimmed.startsWith('-')) return false;
  return SAFE_PING_HOST_RE.test(trimmed);
}

export function isValidHttpsStatusUrl(url: string): boolean {
  if (typeof url !== 'string' || !url.trim() || /[\0\r\n\t]/.test(url)) return false;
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

export function parseWindowsPingOutput(
  host: string,
  stdout: string,
  sentCount: number,
): PingResultDto {
  const samplesMs: number[] = [];
  const replyRe = /time[=<]\s*(\d+(?:\.\d+)?)\s*ms/gi;
  let m: RegExpExecArray | null;
  while ((m = replyRe.exec(stdout)) !== null) {
    samplesMs.push(Number(m[1]));
  }

  const received = samplesMs.length;
  const lossMatch = stdout.match(/\((\d+)%\s*loss\)/i);
  const lossPct = lossMatch
    ? Number(lossMatch[1])
    : sentCount > 0
      ? Math.round(((sentCount - received) / sentCount) * 100)
      : 100;

  let minMs: number | null = null;
  let maxMs: number | null = null;
  let avgMs: number | null = null;
  let jitterMs: number | null = null;

  if (received > 0) {
    minMs = Math.min(...samplesMs);
    maxMs = Math.max(...samplesMs);
    avgMs = Number((samplesMs.reduce((a, b) => a + b, 0) / received).toFixed(1));
    if (received > 1) {
      let diffSum = 0;
      for (let i = 1; i < received; i++) {
        diffSum += Math.abs(samplesMs[i] - samplesMs[i - 1]);
      }
      jitterMs = Number((diffSum / (received - 1)).toFixed(1));
    } else {
      jitterMs = 0;
    }
  }

  return {
    host,
    sent: sentCount,
    received,
    lossPct,
    minMs,
    avgMs,
    maxMs,
    jitterMs,
    samplesMs,
  };
}

export async function pingHost(
  host: string,
  options: { count?: number; timeoutMs?: number; exec?: ExecRunner } = {},
): Promise<PingResultDto> {
  const trimmed = host.trim();
  if (!isValidPingHost(trimmed)) {
    return {
      host: trimmed,
      sent: 0,
      received: 0,
      lossPct: 100,
      minMs: null,
      avgMs: null,
      maxMs: null,
      jitterMs: null,
      samplesMs: [],
      error: 'Invalid hostname or IP address.',
    };
  }
  const count = Math.min(10, Math.max(1, Math.round(options.count ?? 4)));
  const timeoutMs = Math.min(5000, Math.max(200, Math.round(options.timeoutMs ?? 1500)));
  const exec = options.exec ?? runExec;

  try {
    const res = await exec('ping.exe', ['-n', String(count), '-w', String(timeoutMs), trimmed], {
      allowNonZeroExit: true,
      timeoutMs: count * timeoutMs + 5000,
    });
    return parseWindowsPingOutput(trimmed, res.stdout, count);
  } catch (err) {
    return {
      host: trimmed,
      sent: count,
      received: 0,
      lossPct: 100,
      minMs: null,
      avgMs: null,
      maxMs: null,
      jitterMs: null,
      samplesMs: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function getConnectionsForPid(
  pid: number,
  exec?: ExecRunner,
): Promise<ActiveConnectionDto[]> {
  if (!Number.isInteger(pid) || pid <= 0) return [];
  const res = await runInternalPowerShell(
    'getActiveTcpConnections',
    { env: { BOOSTDECK_TARGET_PID: String(pid) }, timeoutMs: 10_000, allowNonZeroExit: true },
    exec,
  );
  if (res.dryRun || !res.stdout.trim()) return [];
  try {
    const parsed = JSON.parse(res.stdout.trim());
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

export async function flushDnsCache(
  exec: ExecRunner = runExec,
): Promise<{ ok: boolean; output: string }> {
  try {
    const res = await exec('ipconfig.exe', ['/flushdns'], {
      timeoutMs: 10_000,
      allowNonZeroExit: true,
    });
    const combined = `${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim();
    return {
      ok: res.exitCode === 0,
      output:
        combined ||
        (res.exitCode === 0
          ? 'DNS Resolver Cache flushed.'
          : `ipconfig.exe /flushdns exited with code ${res.exitCode}.`),
    };
  } catch (err) {
    return { ok: false, output: err instanceof Error ? err.message : String(err) };
  }
}

export async function resetWinsockStack(options: {
  confirmed: boolean;
  isAdmin: boolean;
  exec?: ExecRunner;
}): Promise<{ ok: boolean; output: string }> {
  if (options.confirmed !== true) {
    return {
      ok: false,
      output:
        'Winsock reset requires explicit confirmation (cannot be undone and needs a restart).',
    };
  }
  if (!options.isAdmin) {
    return {
      ok: false,
      output: 'Administrator rights are required to run netsh winsock reset.',
    };
  }
  const exec = options.exec ?? runExec;
  try {
    const res = await exec('netsh.exe', ['winsock', 'reset'], { timeoutMs: 15_000 });
    return {
      ok: res.exitCode === 0,
      output: (
        res.stdout ||
        res.stderr ||
        'Winsock reset completed. Restart Windows to apply.'
      ).trim(),
    };
  } catch (err) {
    return { ok: false, output: err instanceof Error ? err.message : String(err) };
  }
}

export function getDefaultNetworkPrefsPath(): string {
  const appData = process.env.APPDATA;
  if (!appData) {
    throw new Error('APPDATA environment variable is not set.');
  }
  return path.join(appData, 'BoostDeck', 'network.json');
}

export function createNetworkPrefsStore(options: { filePath?: string; guard?: PrivacyGuard } = {}) {
  const filePath = options.filePath ?? getDefaultNetworkPrefsPath();
  const guard = options.guard ?? getDefaultPrivacyGuard();

  return {
    filePath,
    async load(): Promise<NetworkPrefsFile> {
      try {
        const raw = await guard.readFile(filePath, 'utf8');
        const parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as Partial<NetworkPrefsFile>;
        const pingHosts = Array.isArray(parsed.pingHosts)
          ? parsed.pingHosts.filter((h): h is string => typeof h === 'string' && isValidPingHost(h))
          : DEFAULT_NETWORK_PREFS.pingHosts;
        const statusLinks = Array.isArray(parsed.statusLinks)
          ? parsed.statusLinks.filter(
              (l): l is ServerStatusLinkDto =>
                Boolean(l) &&
                typeof l.id === 'string' &&
                typeof l.name === 'string' &&
                typeof l.url === 'string' &&
                isValidHttpsStatusUrl(l.url),
            )
          : DEFAULT_NETWORK_PREFS.statusLinks;
        return { schemaVersion: 1, pingHosts, statusLinks };
      } catch {
        return {
          schemaVersion: 1,
          pingHosts: [...DEFAULT_NETWORK_PREFS.pingHosts],
          statusLinks: [...DEFAULT_NETWORK_PREFS.statusLinks],
        };
      }
    },
    async save(prefs: NetworkPrefsFile): Promise<NetworkPrefsFile> {
      const raw = prefs as unknown as Record<string, unknown>;
      const rawHosts = Array.isArray(raw?.pingHosts) ? raw.pingHosts : [];
      const rawLinks = Array.isArray(raw?.statusLinks) ? raw.statusLinks : [];
      const safe: NetworkPrefsFile = {
        schemaVersion: 1,
        pingHosts: rawHosts
          .filter((h): h is string => typeof h === 'string' && isValidPingHost(h))
          .slice(0, 32),
        statusLinks: rawLinks
          .filter(
            (l): l is ServerStatusLinkDto =>
              Boolean(l) &&
              typeof l === 'object' &&
              typeof (l as ServerStatusLinkDto).id === 'string' &&
              typeof (l as ServerStatusLinkDto).name === 'string' &&
              typeof (l as ServerStatusLinkDto).url === 'string' &&
              isValidHttpsStatusUrl((l as ServerStatusLinkDto).url),
          )
          .slice(0, 32)
          .map((l) => ({
            id: l.id.trim().slice(0, 48),
            name: l.name.trim().slice(0, 80),
            url: l.url.trim().slice(0, 300),
          })),
      };
      await guard.writeFile(filePath, JSON.stringify(safe, null, 2) + '\n', {
        ensureParentDir: true,
      });
      return safe;
    },
  };
}
