import { runInternalPowerShell, type ExecRunner } from './exec';

export interface AccountContext {
  currentUser: string;
  currentSid: string | null;
  interactiveUsers: string[];
  interactiveSids: string[];
  mismatch: boolean;
  reason?: string;
}

/**
 * Checks whether the current process token differs from the signed-in
 * desktop user (for example when a standard user elevates via a separate
 * administrator account). On mismatch, HKCU and APPDATA point to the wrong
 * account and user-scoped tweaks must refuse to write.
 */
export async function checkAccountContext(exec?: ExecRunner): Promise<AccountContext> {
  if (process.platform !== 'win32') {
    return {
      currentUser: process.env.USER ?? 'unknown',
      currentSid: null,
      interactiveUsers: [],
      interactiveSids: [],
      mismatch: false,
    };
  }

  try {
    const res = await runInternalPowerShell('getAccountContext', { timeoutMs: 5000 }, exec);
    if (res.dryRun || !res.stdout.trim()) {
      return {
        currentUser: process.env.USERNAME ?? 'unknown',
        currentSid: null,
        interactiveUsers: [],
        interactiveSids: [],
        mismatch: false,
      };
    }

    const parsed = JSON.parse(res.stdout.trim()) as {
      currentUser?: string;
      currentSid?: string;
      interactiveUsers?: string | string[];
      interactiveSids?: string | string[];
      mismatch?: boolean;
    };

    const interactiveUsers = Array.isArray(parsed.interactiveUsers)
      ? parsed.interactiveUsers
      : parsed.interactiveUsers
        ? [parsed.interactiveUsers]
        : [];
    const interactiveSids = Array.isArray(parsed.interactiveSids)
      ? parsed.interactiveSids
      : parsed.interactiveSids
        ? [parsed.interactiveSids]
        : [];
    const currentUser = parsed.currentUser ?? process.env.USERNAME ?? 'unknown';
    const currentSid = parsed.currentSid ?? null;
    const mismatch = Boolean(
      parsed.mismatch &&
      interactiveSids.length > 0 &&
      currentSid &&
      !interactiveSids.includes(currentSid),
    );

    if (mismatch) {
      const signedIn = interactiveUsers.join(', ') || interactiveSids.join(', ');
      return {
        currentUser,
        currentSid,
        interactiveUsers,
        interactiveSids,
        mismatch: true,
        reason: `Running elevated as ${currentUser}, which differs from signed-in user ${signedIn}. Refusing to change per-user settings so the wrong account is not modified.`,
      };
    }

    return {
      currentUser,
      currentSid,
      interactiveUsers,
      interactiveSids,
      mismatch: false,
    };
  } catch (err) {
    // Fail closed when WMI/CIM cannot confirm the elevated token matches the signed-in user.
    const detail = err instanceof Error ? err.message : String(err);
    return {
      currentUser: process.env.USERNAME ?? 'unknown',
      currentSid: null,
      interactiveUsers: [],
      interactiveSids: [],
      mismatch: true,
      reason: `Unable to verify whether the elevated account matches the signed-in user (${detail}). Refusing per-user changes to protect the wrong account.`,
    };
  }
}
