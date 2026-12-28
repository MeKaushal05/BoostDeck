export interface LockStatus {
  locked: boolean;
  reason?: string;
}

const SYSTEM_EXES = new Set([
  'system',
  'system idle process',
  'idle',
  'secure system',
  'registry',
  'memory compression',
  'smss.exe',
  'csrss.exe',
  'wininit.exe',
  'winlogon.exe',
  'services.exe',
  'lsass.exe',
  'lsaiso.exe',
  'lsm.exe',
  'svchost.exe',
  'dwm.exe',
  'explorer.exe',
  'fontdrvhost.exe',
  'sihost.exe',
  'taskhostw.exe',
  'ctfmon.exe',
  'runtimebroker.exe',
  'shellexperiencehost.exe',
  'startmenuexperiencehost.exe',
  'searchhost.exe',
  'searchindexer.exe',
  'textinputhost.exe',
  'applicationframehost.exe',
  'dllhost.exe',
  'conhost.exe',
  'spoolsv.exe',
  'wudfhost.exe',
  'dashost.exe',
  'wmiprvse.exe',
  'msdtc.exe',
  'sppsvc.exe',
  'tiworker.exe',
  'trustedinstaller.exe',
  'wuauclt.exe',
  'usocoreworker.exe',
  'musnotification.exe',
  'lockapp.exe',
  'logonui.exe',
  'userinit.exe',
  'sihclient.exe',
  'compattelrunner.exe',
  'werfault.exe',
  'wermgr.exe',
  'taskmgr.exe',
  'mmc.exe',
  'regedit.exe',
  'cmd.exe',
  'powershell.exe',
  'pwsh.exe',
  'windowsterminal.exe',
  'wt.exe',
  'openconsole.exe',
  'consent.exe',
  'reg.exe',
  'sc.exe',
  'bcdedit.exe',
  'vssadmin.exe',
  'winver.exe',
  'net.exe',
  'netsh.exe',
  'wlanext.exe',
  'ngciso.exe',
  'sgrmbroker.exe',
  'gamingservices.exe',
  'gamingservicesnet.exe',
  'msedgewebview2.exe',
]);

const SECURITY_EXES = new Set([
  'msmpeng.exe',
  'mssense.exe',
  'nissrv.exe',
  'mpcmdrun.exe',
  'securityhealthservice.exe',
  'securityhealthsystray.exe',
  'smartscreen.exe',
  'mbamservice.exe',
  'mbam.exe',
  'avp.exe',
  'avgui.exe',
  'avastui.exe',
  'avastsvc.exe',
  'ekrn.exe',
  'egui.exe',
  'bdagent.exe',
  'vsserv.exe',
  'mcshield.exe',
  'nortonsecurity.exe',
  'ccsvchst.exe',
  'savservice.exe',
  'sentinelagent.exe',
  'csfalconservice.exe',
]);

const DRIVER_AND_AUDIO_EXES = new Set([
  'audiodg.exe',
  'nvdisplay.container.exe',
  'nvcontainer.exe',
  'nvtelemetrycontainer.exe',
  'amdrsserv.exe',
  'atiesrxx.exe',
  'atieclxx.exe',
  'igfxem.exe',
  'igfxhk.exe',
  'igfxtray.exe',
  'intelcphdcpsvc.exe',
  'rtkauduservice64.exe',
  'rtkngui64.exe',
  'ravbg64.exe',
  'nahimicservice.exe',
  'dax3api.exe',
  'etdctrl.exe',
  'asusoptimization.exe',
  'asussystemanalysis.exe',
  'asussystemdiagnosis.exe',
  'armourycrate.service.exe',
  'logi_lamparray_service.exe',
  'ipf_uf.exe',
  'ipfsvc.exe',
]);

const ANTI_CHEAT_EXES = new Set([
  'vgc.exe',
  'vgtray.exe',
  'easyanticheat.exe',
  'easyanticheat_eos.exe',
  'easyanticheat_setup.exe',
  'beservice.exe',
  'beclient.exe',
  'beclient_x64.exe',
  'punkbstr.exe',
  'pnkbstra.exe',
  'pnkbstrb.exe',
  'eaanticheat.gameservice.exe',
  'eaanticheat.installer.exe',
  'faceitclient.exe',
  'faceitservice.exe',
  'sguard64.exe',
]);

const SECURITY_SUBSTRINGS = [
  'defender',
  'antivirus',
  'malwarebytes',
  'sophos',
  'kaspersky',
  'bitdefender',
  'crowdstrike',
  'securityhealth',
  'windows security',
];

const ANTI_CHEAT_SUBSTRINGS = [
  'anticheat',
  'anti-cheat',
  'battleye',
  'vanguard',
  'ricochet',
  'xigncode',
  'gameguard',
  'mhyprot',
];

const DRIVER_SUBSTRINGS = ['realtek', 'nahimic', 'dolby', 'synaptics', 'nvdisplay'];

export function normalizeExeKey(exeName: string): string {
  const trimmed = exeName.trim().toLowerCase();
  const base = trimmed.split(/[/\\]/).pop() ?? trimmed;
  return base.replace(/[. ]+$/, '');
}

export interface ProcessLockContext {
  pid?: number;
  selfPid?: number;
  category?: string;
  activeGameExes?: ReadonlySet<string>;
  activeLauncherExes?: ReadonlySet<string>;
}

/**
 * Single source of truth for locked processes. Used by process listing,
 * rules persistence, rules execution, memory trim, and every IPC handler.
 */
export function evaluateProcessLock(exeName: string, context: ProcessLockContext = {}): LockStatus {
  const exe = normalizeExeKey(exeName);
  const selfPid = context.selfPid ?? process.pid;

  if (context.pid !== undefined && context.pid === selfPid) {
    return { locked: true, reason: 'BoostDeck itself' };
  }
  if (context.pid === 0 || context.pid === 4) {
    return { locked: true, reason: 'System process' };
  }
  if (exe === 'boostdeck.exe') {
    return { locked: true, reason: 'BoostDeck itself' };
  }

  if (context.activeGameExes?.has(exe)) {
    return { locked: true, reason: 'The game you are playing' };
  }
  if (context.category === 'Game') {
    return { locked: true, reason: 'The game you are playing' };
  }
  if (context.activeLauncherExes?.has(exe)) {
    return { locked: true, reason: 'Launcher for active game' };
  }

  if (ANTI_CHEAT_EXES.has(exe) || ANTI_CHEAT_SUBSTRINGS.some((s) => exe.includes(s))) {
    return { locked: true, reason: 'Anti-cheat' };
  }
  if (SECURITY_EXES.has(exe) || SECURITY_SUBSTRINGS.some((s) => exe.includes(s))) {
    return { locked: true, reason: 'Security software' };
  }
  if (DRIVER_AND_AUDIO_EXES.has(exe) || DRIVER_SUBSTRINGS.some((s) => exe.includes(s))) {
    return { locked: true, reason: 'Audio / hardware driver' };
  }
  if (SYSTEM_EXES.has(exe)) {
    return { locked: true, reason: 'System process' };
  }

  return { locked: false };
}

/**
 * Evaluates whether a startup item (Run key, Startup folder entry, or logon
 * scheduled task) is protected and must stay untouched.
 */
export function evaluateStartupLock(input: {
  name: string;
  command: string;
  source: string;
}): LockStatus {
  const hay = `${input.name} ${input.command}`.toLowerCase();

  if (/\bboostdeck(\.exe)?\b/i.test(input.name) || /\bboostdeck\.exe\b/i.test(input.command)) {
    return { locked: true, reason: 'BoostDeck itself' };
  }
  if (ANTI_CHEAT_SUBSTRINGS.some((s) => hay.includes(s)) || hay.includes('vgtray')) {
    return { locked: true, reason: 'Anti-cheat' };
  }
  if (SECURITY_SUBSTRINGS.some((s) => hay.includes(s)) || hay.includes('msmpeng')) {
    return { locked: true, reason: 'Security software' };
  }
  if (
    DRIVER_SUBSTRINGS.some((s) => hay.includes(s)) ||
    hay.includes('rtkauduservice') ||
    hay.includes('igfxtray')
  ) {
    return { locked: true, reason: 'Audio / hardware driver' };
  }
  if (input.source === 'Logon Task' && hay.includes('\\microsoft\\windows\\')) {
    return { locked: true, reason: 'Windows system task' };
  }

  return { locked: false };
}
