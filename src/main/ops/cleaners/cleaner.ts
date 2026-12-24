import path from 'node:path';
import type { CleanCleanerResultDto, CleanExecuteResultDto, CleanRunLogDto } from '@shared/ipc';
import { getDefaultPrivacyGuard, type PrivacyGuard } from '../privacyGuard';
import { createCleanLogStore, type CleanLogStore } from './cleanLog';
import {
  findBlockingProcess,
  getRunningProcessExeSet,
  isOlderThanMinAge,
  matchesPattern,
  type InternalCleanScanSnapshot,
} from './scanner';

const MAX_LOGGED_PATHS = 100;

export interface ExecuteCleanOptions {
  cleanerIds: readonly string[];
  confirmed: boolean;
  snapshot: InternalCleanScanSnapshot | null;
  guard?: PrivacyGuard;
  logStore?: CleanLogStore;
  runningExesFn?: () => Promise<ReadonlySet<string>>;
  nowMs?: number;
}

/**
 * Executes permanent cache deletion strictly for user-selected cleaners from
 * a prior preview snapshot, after explicit confirmation. Re-verifies running
 * process blocks, allowlisted roots, privacyGuard, symlinks/junctions, file
 * patterns, and all three age timestamps immediately before each unlink.
 */
export async function executeClean(options: ExecuteCleanOptions): Promise<CleanExecuteResultDto> {
  if (options.confirmed !== true) {
    return {
      status: 'error',
      message: 'Cleaning requires explicit confirmation after reviewing the preview.',
    };
  }
  if (!options.snapshot) {
    return {
      status: 'error',
      message: 'Run a cache preview scan before cleaning.',
    };
  }
  if (!Array.isArray(options.cleanerIds) || options.cleanerIds.length === 0) {
    return {
      status: 'error',
      message: 'Select at least one cleaner to run.',
    };
  }

  const guard = options.guard ?? getDefaultPrivacyGuard();
  const logStore = options.logStore ?? createCleanLogStore({ guard });
  const nowMs = options.nowMs ?? Date.now();
  const runningExes = options.runningExesFn
    ? await options.runningExesFn()
    : await getRunningProcessExeSet().catch(() => new Set<string>());

  const cleanerResults: CleanCleanerResultDto[] = [];
  let totalDeletedCount = 0;
  let totalFreedBytes = 0;
  let totalSkippedCount = 0;

  const uniqueIds = [...new Set(options.cleanerIds)];
  for (const id of uniqueIds) {
    const entry = options.snapshot.byId.get(id);
    if (!entry) {
      cleanerResults.push({
        id,
        name: id,
        deletedCount: 0,
        freedBytes: 0,
        skippedCount: 0,
        blockedByProcess: null,
        deletedPaths: [],
        skippedItems: [{ path: id, reason: 'Cleaner ID is not in the scanned allowlist.' }],
      });
      continue;
    }

    const blockingApp = findBlockingProcess(entry.def, runningExes);
    if (blockingApp) {
      cleanerResults.push({
        id,
        name: entry.def.name,
        deletedCount: 0,
        freedBytes: 0,
        skippedCount: entry.eligibleFiles.length,
        blockedByProcess: blockingApp,
        deletedPaths: [],
        skippedItems: [
          {
            path: entry.def.name,
            reason: `Close ${blockingApp} to clean this.`,
          },
        ],
      });
      totalSkippedCount += entry.eligibleFiles.length;
      continue;
    }

    const allowedRootsSet = new Set(entry.dto.roots.map((r) => path.resolve(r).toLowerCase()));
    let deletedCount = 0;
    let freedBytes = 0;
    let skippedCount = 0;
    const deletedPaths: string[] = [];
    const skippedItems: Array<{ path: string; reason: string }> = [];

    for (const file of entry.eligibleFiles) {
      const rootResolved = path.resolve(file.rootPath);
      if (!allowedRootsSet.has(rootResolved.toLowerCase())) {
        skippedCount += 1;
        if (skippedItems.length < MAX_LOGGED_PATHS) {
          skippedItems.push({ path: file.filePath, reason: 'Root is not in allowlist.' });
        }
        continue;
      }

      if (!matchesPattern(path.basename(file.filePath), entry.def.patterns)) {
        skippedCount += 1;
        if (skippedItems.length < MAX_LOGGED_PATHS) {
          skippedItems.push({ path: file.filePath, reason: 'File does not match pattern.' });
        }
        continue;
      }

      // Re-verify all three timestamps (mtime, ctime, birthtime) right before unlink.
      if (entry.def.minAgeDays > 0) {
        let freshStat;
        try {
          freshStat = await guard.lstatEntry(file.filePath);
        } catch {
          freshStat = null;
        }
        if (!freshStat || !freshStat.isFile || freshStat.isSymbolicLink) {
          skippedCount += 1;
          if (skippedItems.length < MAX_LOGGED_PATHS) {
            skippedItems.push({
              path: file.filePath,
              reason: 'File changed, is a link, or is inaccessible.',
            });
          }
          continue;
        }
        if (!isOlderThanMinAge(freshStat, entry.def.minAgeDays, nowMs)) {
          skippedCount += 1;
          if (skippedItems.length < MAX_LOGGED_PATHS) {
            skippedItems.push({
              path: file.filePath,
              reason: `Newer than ${entry.def.minAgeDays} days (checked modified, changed, created).`,
            });
          }
          continue;
        }
      }

      const outcome = await guard.deleteFileUnderRoot(file.filePath, rootResolved);
      if (outcome.deleted) {
        deletedCount += 1;
        freedBytes += file.size;
        if (deletedPaths.length < MAX_LOGGED_PATHS) {
          deletedPaths.push(outcome.path);
        }
      } else {
        skippedCount += 1;
        if (skippedItems.length < MAX_LOGGED_PATHS) {
          skippedItems.push({
            path: file.filePath,
            reason: outcome.reason ?? 'Skipped.',
          });
        }
      }
    }

    totalDeletedCount += deletedCount;
    totalFreedBytes += freedBytes;
    totalSkippedCount += skippedCount;

    cleanerResults.push({
      id,
      name: entry.def.name,
      deletedCount,
      freedBytes,
      skippedCount,
      blockedByProcess: null,
      deletedPaths,
      skippedItems,
    });
  }

  const logEntry: CleanRunLogDto = {
    timestamp: new Date(nowMs).toISOString(),
    totalDeletedCount,
    totalFreedBytes,
    totalSkippedCount,
    cleaners: cleanerResults,
  };
  await logStore.save(logEntry).catch(() => undefined);

  return {
    status: 'completed',
    log: logEntry,
  };
}
