export type ProcessCategory =
  'Game' | 'Launcher' | 'Overlay' | 'Browser' | 'Chat' | 'Cloud sync' | 'Updater' | 'System';

export type BackgroundRule = 'leave' | 'lower_priority' | 'close_reopen' | 'disable_startup';

export const RULE_LABELS: Record<BackgroundRule, string> = {
  leave: 'Leave alone',
  lower_priority: 'Lower priority',
  close_reopen: 'Close & reopen',
  disable_startup: 'Keep off at startup',
};

export interface SampleProcess {
  id: string;
  name: string;
  exe: string;
  publisher: string;
  description: string;
  category: ProcessCategory;
  memoryMb: number;
  cpuPct: number;
  pid: number;
  threads: number;
  defaultRule: BackgroundRule;
  lockedReason?: string;
  pathHint: string;
  forceCloseDefault?: boolean;
}

export const SAMPLE_PROCESSES: SampleProcess[] = [
  {
    id: 'cs2',
    name: 'Counter-Strike 2',
    exe: 'cs2.exe',
    publisher: 'Valve',
    description: 'Active foreground game detected from process list.',
    category: 'Game',
    memoryMb: 4186,
    cpuPct: 38.4,
    pid: 14820,
    threads: 62,
    defaultRule: 'leave',
    lockedReason: 'Active game',
    pathHint: 'D:\\SteamLibrary\\steamapps\\common\\Counter-Strike Global Offensive',
  },
  {
    id: 'edge',
    name: 'Microsoft Edge',
    exe: 'msedge.exe',
    publisher: 'Microsoft Corporation',
    description: 'Web browser (11 tabs open). Closing may lose unsaved form text.',
    category: 'Browser',
    memoryMb: 1248,
    cpuPct: 3.1,
    pid: 9312,
    threads: 48,
    defaultRule: 'leave',
    pathHint: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application',
  },
  {
    id: 'discord',
    name: 'Discord',
    exe: 'Discord.exe',
    publisher: 'Discord Inc.',
    description: 'Voice and text chat client. Safe to lower priority during play.',
    category: 'Chat',
    memoryMb: 612,
    cpuPct: 2.4,
    pid: 7408,
    threads: 31,
    defaultRule: 'lower_priority',
    pathHint: '%LOCALAPPDATA%\\Discord\\app-1.0.9175',
  },
  {
    id: 'epic',
    name: 'Epic Games Launcher',
    exe: 'EpicGamesLauncher.exe',
    publisher: 'Epic Games, Inc.',
    description: 'Game store client running idle in the notification area.',
    category: 'Launcher',
    memoryMb: 487,
    cpuPct: 0.9,
    pid: 11264,
    threads: 26,
    defaultRule: 'close_reopen',
    pathHint: 'C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\Binaries\\Win64',
  },
  {
    id: 'steamweb',
    name: 'Steam Client WebHelper',
    exe: 'steamwebhelper.exe',
    publisher: 'Valve',
    description: 'Launcher UI required by the active Steam game session.',
    category: 'Launcher',
    memoryMb: 438,
    cpuPct: 1.2,
    pid: 6140,
    threads: 24,
    defaultRule: 'leave',
    lockedReason: 'Active launcher',
    pathHint: 'D:\\tools\\bin\\cef\\cef.win64',
  },
  {
    id: 'defender',
    name: 'Microsoft Defender Antivirus',
    exe: 'MsMpEng.exe',
    publisher: 'Microsoft Corporation',
    description: 'Real-time Windows security service. Never modified by BoostDeck.',
    category: 'System',
    memoryMb: 342,
    cpuPct: 1.7,
    pid: 4188,
    threads: 34,
    defaultRule: 'leave',
    lockedReason: 'Security software',
    pathHint: 'C:\\ProgramData\\Microsoft\\Windows Defender\\Platform',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    exe: 'Spotify.exe',
    publisher: 'Spotify AB',
    description: 'Music streaming client. Lowering priority keeps audio smooth.',
    category: 'Chat',
    memoryMb: 294,
    cpuPct: 0.8,
    pid: 10528,
    threads: 22,
    defaultRule: 'lower_priority',
    pathHint: '%APPDATA%\\Spotify',
  },
  {
    id: 'obs',
    name: 'OBS Studio',
    exe: 'obs64.exe',
    publisher: 'OBS Project',
    description: 'Screen recording and streaming tool. Leave alone when capturing.',
    category: 'Overlay',
    memoryMb: 263,
    cpuPct: 4.3,
    pid: 12904,
    threads: 29,
    defaultRule: 'leave',
    pathHint: 'C:\\Program Files\\obs-studio\\bin\\64bit',
  },
  {
    id: 'onedrive',
    name: 'Microsoft OneDrive',
    exe: 'OneDrive.exe',
    publisher: 'Microsoft Corporation',
    description: 'Cloud file sync client. BoostDeck never reads synced folders.',
    category: 'Cloud sync',
    memoryMb: 196,
    cpuPct: 0.3,
    pid: 8824,
    threads: 19,
    defaultRule: 'leave',
    pathHint: '%LOCALAPPDATA%\\Microsoft\\OneDrive',
  },
  {
    id: 'nvoverlay',
    name: 'NVIDIA Overlay',
    exe: 'NVIDIA Overlay.exe',
    publisher: 'NVIDIA Corporation',
    description: 'GPU overlay and instant replay helper process.',
    category: 'Overlay',
    memoryMb: 184,
    cpuPct: 0.6,
    pid: 5512,
    threads: 16,
    defaultRule: 'leave',
    pathHint: 'C:\\Program Files\\NVIDIA Corporation\\NVIDIA App',
  },
  {
    id: 'steelseries',
    name: 'SteelSeries GG Updater',
    exe: 'SteelSeriesGGUpdate.exe',
    publisher: 'SteelSeries ApS',
    description: 'Background updater for headset and mouse profiles.',
    category: 'Updater',
    memoryMb: 142,
    cpuPct: 0.2,
    pid: 13416,
    threads: 11,
    defaultRule: 'close_reopen',
    pathHint: 'C:\\Program Files\\SteelSeries\\GG',
  },
  {
    id: 'vgc',
    name: 'Riot Vanguard Service',
    exe: 'vgc.exe',
    publisher: 'Riot Games, Inc.',
    description: 'Kernel anti-cheat component. Protected and never touched.',
    category: 'System',
    memoryMb: 78,
    cpuPct: 0.4,
    pid: 3740,
    threads: 9,
    defaultRule: 'leave',
    lockedReason: 'Anti-cheat',
    pathHint: 'C:\\Program Files\\Riot Vanguard',
  },
  {
    id: 'audiodg',
    name: 'Windows Audio Device Graph',
    exe: 'audiodg.exe',
    publisher: 'Microsoft Corporation',
    description: 'System audio engine handling active playback endpoints.',
    category: 'System',
    memoryMb: 46,
    cpuPct: 0.5,
    pid: 2816,
    threads: 8,
    defaultRule: 'leave',
    lockedReason: 'Audio driver',
    pathHint: 'C:\\Windows\\System32',
  },
];

export interface SampleStartupItem {
  id: string;
  name: string;
  publisher: string;
  source: 'HKCU Run' | 'Startup folder' | 'Logon task';
  impact: 'High' | 'Medium' | 'Low';
  enabled: boolean;
  lockedReason?: string;
}

export const SAMPLE_STARTUP: SampleStartupItem[] = [
  {
    id: 'st-epic',
    name: 'Epic Games Launcher',
    publisher: 'Epic Games, Inc.',
    source: 'HKCU Run',
    impact: 'High',
    enabled: false,
  },
  {
    id: 'st-discord',
    name: 'Discord',
    publisher: 'Discord Inc.',
    source: 'HKCU Run',
    impact: 'Medium',
    enabled: true,
  },
  {
    id: 'st-steam',
    name: 'Steam',
    publisher: 'Valve',
    source: 'HKCU Run',
    impact: 'High',
    enabled: true,
  },
  {
    id: 'st-spotify',
    name: 'Spotify',
    publisher: 'Spotify AB',
    source: 'Startup folder',
    impact: 'Medium',
    enabled: false,
  },
  {
    id: 'st-gg',
    name: 'SteelSeries GG',
    publisher: 'SteelSeries ApS',
    source: 'Logon task',
    impact: 'Low',
    enabled: true,
  },
  {
    id: 'st-sec',
    name: 'Windows Security notification icon',
    publisher: 'Microsoft Corporation',
    source: 'HKCU Run',
    impact: 'Low',
    enabled: true,
    lockedReason: 'Security software',
  },
];

export interface SampleServiceItem {
  name: string;
  displayName: string;
  status: 'Running' | 'Stopped';
  startup: 'Automatic' | 'Manual';
  explanation: string;
}

export const SAMPLE_SERVICES: SampleServiceItem[] = [
  {
    name: 'Audiosrv',
    displayName: 'Windows Audio',
    status: 'Running',
    startup: 'Automatic',
    explanation: 'Manages audio for Windows applications and games.',
  },
  {
    name: 'NVDisplay.ContainerLocalSystem',
    displayName: 'NVIDIA Display Container LS',
    status: 'Running',
    startup: 'Automatic',
    explanation: 'Runs GPU driver display tasks and control panel hooks.',
  },
  {
    name: 'WSearch',
    displayName: 'Windows Search',
    status: 'Running',
    startup: 'Automatic',
    explanation: 'Indexes files for Windows Search. View-only in v1.',
  },
  {
    name: 'Spooler',
    displayName: 'Print Spooler',
    status: 'Stopped',
    startup: 'Manual',
    explanation: 'Queues print jobs. Idle unless printing.',
  },
  {
    name: 'WinDefend',
    displayName: 'Microsoft Defender Antivirus Service',
    status: 'Running',
    startup: 'Automatic',
    explanation: 'Core antivirus protection. Never stopped by BoostDeck.',
  },
];

export interface BoostChecklistItem {
  id: string;
  label: string;
  before: string;
  after: string;
  note?: string;
  risk: 'low' | 'medium';
  enabled: boolean;
}

export const SAMPLE_BOOST_CHECKLIST: BoostChecklistItem[] = [
  {
    id: 'power',
    label: 'Switch power plan',
    before: 'Balanced',
    after: 'High perf.',
    note: 'powercfg /list',
    risk: 'low',
    enabled: true,
  },
  {
    id: 'gamemode',
    label: 'Enable Windows Game Mode',
    before: 'Off',
    after: 'On',
    note: 'GameBar key',
    risk: 'low',
    enabled: true,
  },
  {
    id: 'notifications',
    label: 'Pause Windows notifications',
    before: 'All on',
    after: 'Priority only',
    note: 'Restored on exit',
    risk: 'low',
    enabled: true,
  },
  {
    id: 'standby',
    label: 'Free memory from ticked apps',
    before: '3 apps',
    after: 'Trim',
    note: 'May page back',
    risk: 'low',
    enabled: true,
  },
  {
    id: 'rules',
    label: 'Apply background rules',
    before: '2 lower · 2 close',
    after: '4 apps',
    note: 'Reopens on Restore',
    risk: 'medium',
    enabled: true,
  },
];
