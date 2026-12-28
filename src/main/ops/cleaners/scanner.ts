import path from 'node:path';
import si from 'systeminformation';
import type { CleanPreviewCleanerDto, CleanScanResultDto } from '@shared/ipc';
import { normalizeExeKey } from '../background/locked';
import { AUTO_BOOST_GAME_EXES } from '../boost/autoBoostWatcher';
import type { ExecRunner } from '../exec';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import {
  getBundledCleanersManifest,
  resolveCleanerRoots,
  type CleanerDefinition,
  type CleanerEnv,
  type CleanersManifest,
} from './cleanersLoader';

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_SAMPLE_PATHS = 20;

export interface ScannedCandidateFile {
  filePath: string;
  rootPath: string;
  size: number;
  mtimeMs: number;
  ctimeMs: number;
  birthtimeMs: number;
}

export interface InternalCleanerPreview {
  dto: CleanPreviewCleanerDto;
  def: CleanerDefinition;
  eligibleFiles: ScannedCandidateFile[];
}

export interface InternalCleanScanSnapshot {
  result: CleanScanResultDto;
  byId: Map<string, InternalCleanerPreview>;
  scannedAtMs: number;
}

export function matchesPattern(fileName: string, patterns: readonly string[]): boolean {
  const lowerName = fileName.toLowerCase();
  return patterns.some((pattern) => {
    const p = pattern.trim().toLowerCase();
    if (p === '*' || p === '*.*') return true;
    // Linear-time iterative glob matcher (* and ?) — avoids regex backtracking (ReDoS).
    let ni = 0;
    let pi = 0;
    let starIdx = -1;
    let matchIdx = 0;
    while (ni < lowerName.length) {
      if (pi < p.length && (p[pi] === '?' || p[pi] === lowerName[ni])) {
        ni += 1;
        pi += 1;
      } else if (pi < p.length && p[pi] === '*') {
        starIdx = pi;
        matchIdx = ni;
        pi += 1;
      } else if (starIdx !== -1) {
        pi = starIdx + 1;
        matchIdx += 1;
        ni = matchIdx;
      } else {
        return false;
      }
    }
    while (pi < p.length && p[pi] === '*') pi += 1;
    return pi === p.length;
  });
}

/**
 * A file is eligible ONLY when modified (mtime), metadata-changed (ctime),
 * AND created (birthtime) timestamps are ALL older than `minAgeDays`.
 */
export function isOlderThanMinAge(
  entry: { mtimeMs: number; ctimeMs: number; birthtimeMs: number },
  minAgeDays: number,
  nowMs: number,
): boolean {
  if (minAgeDays <= 0) return true;
  const cutoffMs = nowMs - minAgeDays * MS_PER_DAY;
  if (!Number.isFinite(entry.mtimeMs) || entry.mtimeMs >= cutoffMs) return false;
  if (!Number.isFinite(entry.ctimeMs) || entry.ctimeMs >= cutoffMs) return false;
  if (
    Number.isFinite(entry.birthtimeMs) &&
    entry.birthtimeMs > 0 &&
    entry.birthtimeMs >= cutoffMs
  ) {
    return false;
  }
  return true;
}

export async function getRunningProcessExeSet(): Promise<Set<string>> {
  const data = await si.processes();
  const set = new Set<string>();
  for (const proc of data.list) {
    if (proc.name) {
      set.add(normalizeExeKey(proc.name));
    }
  }
  return set;
}

export function findBlockingProcess(
  def: CleanerDefinition,
  runningExes: ReadonlySet<string>,
): string | null {
  for (const blocked of def.blockedWhileRunning) {
    const key = normalizeExeKey(blocked);
    if (runningExes.has(key)) {
      return blocked;
    }
  }
  if (def.blockedWhileAnyGameRunning) {
    for (const gameExe of AUTO_BOOST_GAME_EXES) {
      if (runningExes.has(gameExe)) {
        return gameExe;
      }
    }
  }
  return null;
}

export async function scanCleaners(
  options: {
    manifest?: CleanersManifest;
    guard?: PrivacyGuard;
    exec?: ExecRunner;
    env?: CleanerEnv;
    steamPathOverride?: string | null;
    runningExesFn?: () => Promise<ReadonlySet<string>>;
    nowMs?: number;
  } = {},
): Promise<InternalCleanScanSnapshot> {
  const manifest = options.manifest ?? getBundledCleanersManifest();
  const guard = options.guard ?? getDefaultPrivacyGuard();
  const nowMs = options.nowMs ?? Date.now();

  const [resolved, runningExes] = await Promise.all([
    resolveCleanerRoots(manifest, {
      guard,
      exec: options.exec,
      env: options.env,
      steamPathOverride: options.steamPathOverride,
    }),
    options.runningExesFn
      ? options.runningExesFn()
      : getRunningProcessExeSet().catch(() => new Set<string>()),
  ]);

  const cleanerDtos: CleanPreviewCleanerDto[] = [];
  const byId = new Map<string, InternalCleanerPreview>();
  let totalEligibleBytes = 0;
  let totalEligibleFiles = 0;

  for (const entry of resolved.cleaners) {
    const { def, roots } = entry;
    const blockingApp = findBlockingProcess(def, runningExes);
    const eligibleFiles: ScannedCandidateFile[] = [];
    const samplePaths: string[] = [];
    const existingRoots: string[] = [];
    const skippedRootReasons: Array<{ path: string; reason: string }> = [];

    let totalSeenFiles = 0;
    let totalSeenBytes = 0;
    let skippedTooNewCount = 0;
    let skippedSymlinkCount = 0;
    let skippedUnreadableCount = 0;
    let skippedPatternCount = 0;

    for (const rootInfo of roots) {
      if (!rootInfo.resolvedPath) {
        skippedRootReasons.push({
          path: rootInfo.template,
          reason: rootInfo.skipReason ?? 'Root skipped.',
        });
        continue;
      }

      const rootPath = rootInfo.resolvedPath;
      let rootStat;
      try {
        rootStat = await guard.lstatEntry(rootPath);
      } catch {
        skippedRootReasons.push({ path: rootPath, reason: 'Inaccessible as current user.' });
        continue;
      }

      if (!rootStat || !rootStat.isDirectory) {
        continue;
      }
      if (rootStat.isSymbolicLink) {
        skippedSymlinkCount += 1;
        skippedRootReasons.push({
          path: rootPath,
          reason: 'Root is a symbolic link or junction; refused.',
        });
        continue;
      }

      const canonicalRootPath = rootStat.fullPath;
      existingRoots.push(canonicalRootPath);
      const stack: string[] = [canonicalRootPath];

      while (stack.length > 0) {
        const dir = stack.pop()!;
        let children;
        try {
          children = await guard.listDirEntries(dir);
        } catch {
          skippedUnreadableCount += 1;
          continue;
        }

        for (const child of children) {
          if (child.isSymbolicLink) {
            skippedSymlinkCount += 1;
            continue;
          }
          if (child.isDirectory) {
            stack.push(child.fullPath);
            continue;
          }
          if (!child.isFile) {
            continue;
          }

          totalSeenFiles += 1;
          totalSeenBytes += child.size;

          if (!matchesPattern(child.name, def.patterns)) {
            skippedPatternCount += 1;
            continue;
          }

          if (!isOlderThanMinAge(child, def.minAgeDays, nowMs)) {
            skippedTooNewCount += 1;
            continue;
          }

          // Double-check each candidate file with privacyGuard read/delete check (read-only).
          const fileCheck = await guard.checkPath(path.resolve(child.fullPath), 'delete');
          if (!fileCheck.allowed) {
            skippedUnreadableCount += 1;
            continue;
          }

          eligibleFiles.push({
            filePath: child.fullPath,
            rootPath: canonicalRootPath,
            size: child.size,
            mtimeMs: child.mtimeMs,
            ctimeMs: child.ctimeMs,
            birthtimeMs: child.birthtimeMs,
          });
          if (samplePaths.length < MAX_SAMPLE_PATHS) {
            samplePaths.push(child.fullPath);
          }
        }
      }
    }

    const eligibleBytes = eligibleFiles.reduce((sum, f) => sum + f.size, 0);
    totalEligibleBytes += eligibleBytes;
    totalEligibleFiles += eligibleFiles.length;

    let status: CleanPreviewCleanerDto['status'];
    if (blockingApp) {
      status = 'blocked-running';
    } else if (existingRoots.length === 0) {
      status =
        skippedRootReasons.length > 0 &&
        skippedRootReasons.some((r) => /privacy|steam\.exe|token|traversal|link/i.test(r.reason))
          ? 'skipped'
          : 'not-found';
    } else if (eligibleFiles.length > 0) {
      status = 'ready';
    } else if (totalSeenFiles > 0 && skippedTooNewCount > 0) {
      status = 'all-recent';
    } else {
      status = 'empty';
    }

    const dto: CleanPreviewCleanerDto = {
      id: def.id,
      name: def.name,
      group: def.group,
      description: def.description,
      rebuildNote: def.rebuildNote,
      risk: def.risk,
      minAgeDays: def.minAgeDays,
      verifiedOnMachine: def.verifiedOnMachine,
      status,
      blockedByProcess: blockingApp,
      roots: existingRoots,
      skippedRoots: skippedRootReasons,
      eligibleFileCount: eligibleFiles.length,
      eligibleBytes,
      totalSeenFileCount: totalSeenFiles,
      totalSeenBytes,
      skippedTooNewCount,
      skippedSymlinkCount,
      skippedUnreadableCount,
      skippedPatternCount,
      samplePaths,
    };

    cleanerDtos.push(dto);
    byId.set(def.id, { dto, def, eligibleFiles });
  }

  return {
    result: {
      scannedAt: new Date(nowMs).toISOString(),
      cleaners: cleanerDtos,
      skippedMixedFolders: resolved.skippedMixedFolders.map((s) => ({
        path: s.path,
        reason: s.reason,
      })),
      totalEligibleBytes,
      totalEligibleFiles,
      steamSkipReason: resolved.steamSkipReason,
    },
    byId,
    scannedAtMs: nowMs,
  };
}
