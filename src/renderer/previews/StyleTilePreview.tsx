import { useState } from 'react';
import {
  Activity,
  Archive,
  ChevronRight,
  Cpu,
  Gamepad2,
  Gauge,
  HardDrive,
  Layers,
  LayoutGrid,
  Lock,
  MemoryStick,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Trash2,
  Wrench,
} from 'lucide-react';
import { PageShell } from '../components/PageShell';
import {
  Button,
  Checkbox,
  Chip,
  ConfirmDialogCard,
  LockBadge,
  RiskChip,
  SkeletonBar,
  Toast,
  Toggle,
} from '../components/Primitives';

interface SwatchSpec {
  token: string;
  label: string;
  hexDark: string;
  hexLight: string;
  note: string;
}

const SWATCHES: SwatchSpec[] = [
  {
    token: '--bg',
    label: 'Background',
    hexDark: '#0F1113',
    hexLight: '#F1F3F5',
    note: 'Window canvas',
  },
  {
    token: '--surface',
    label: 'Surface',
    hexDark: '#16191C',
    hexLight: '#FFFFFF',
    note: 'Sidebar, panels',
  },
  {
    token: '--raised',
    label: 'Raised',
    hexDark: '#1C2024',
    hexLight: '#E8EBEF',
    note: 'Inputs, rows, popovers',
  },
  {
    token: '--line',
    label: 'Hairline',
    hexDark: '#272C31',
    hexLight: '#CFD5DC',
    note: '1 px dividers',
  },
  {
    token: '--text',
    label: 'Text',
    hexDark: '#E8EAEC',
    hexLight: '#14171A',
    note: 'Primary ink (AA+)',
  },
  {
    token: '--text-secondary',
    label: 'Secondary',
    hexDark: '#BCC2C8',
    hexLight: '#343A40',
    note: 'Body & controls',
  },
  {
    token: '--muted',
    label: 'Muted',
    hexDark: '#8A9299',
    hexLight: '#525B64',
    note: 'Labels (AA+ >= 4.5:1)',
  },
  {
    token: '--signal',
    label: 'Volt Fill',
    hexDark: '#C6F432',
    hexLight: '#B6E51C',
    note: 'Primary fill accent',
  },
  {
    token: '--signal-text',
    label: 'Signal Text',
    hexDark: '#C6F432',
    hexLight: '#2F4200',
    note: 'Dark olive on light',
  },
  {
    token: '--info',
    label: 'Info',
    hexDark: '#5AA9FF',
    hexLight: '#1354A6',
    note: 'Neutral notices',
  },
  {
    token: '--warning',
    label: 'Warning',
    hexDark: '#FFB020',
    hexLight: '#7D4500',
    note: 'Medium risk / alerts',
  },
  {
    token: '--danger',
    label: 'Danger',
    hexDark: '#FF6B6B',
    hexLight: '#B02020',
    note: 'High risk / destructive',
  },
];

const ICON_SET = [
  { name: 'Gauge', Icon: Gauge },
  { name: 'Layers', Icon: Layers },
  { name: 'LayoutGrid', Icon: LayoutGrid },
  { name: 'Trash2', Icon: Trash2 },
  { name: 'Wrench', Icon: Wrench },
  { name: 'Sliders', Icon: SlidersHorizontal },
  { name: 'Activity', Icon: Activity },
  { name: 'Archive', Icon: Archive },
  { name: 'HardDrive', Icon: HardDrive },
  { name: 'Gamepad2', Icon: Gamepad2 },
  { name: 'Cpu', Icon: Cpu },
  { name: 'Memory', Icon: MemoryStick },
  { name: 'Shield', Icon: Shield },
  { name: 'Lock', Icon: Lock },
];

interface StyleTilePreviewProps {
  theme: 'dark' | 'light';
}

export function StyleTilePreview({ theme }: StyleTilePreviewProps) {
  const [toggleA, setToggleA] = useState(true);
  const [toggleB, setToggleB] = useState(false);
  const [checkedA, setCheckedA] = useState(true);
  const [checkedB, setCheckedB] = useState(false);
  const [toastCount, setToastCount] = useState(0);

  return (
    <PageShell
      title="Design System & Style Tile"
      subtitle="Graphite precision-instrument palette, single volt signal color, 4 px grid, 1 px hairlines, 6 px radius, zero CDN fonts."
      actions={
        <>
          <Chip tone="signal">{theme === 'dark' ? 'Dark theme' : 'Light theme'}</Chip>
          <Chip>Min text: 12 px</Chip>
        </>
      }
    >
      <div className="space-y-6">
        {/* Palette + Typography */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="lg:col-span-7">
            <h2 className="font-display text-[14px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Color Tokens
            </h2>
            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {SWATCHES.map((s) => (
                <div
                  key={s.token}
                  className="overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--surface)]"
                >
                  <div
                    className="h-9 border-b border-[var(--line)]"
                    style={{ backgroundColor: `var(${s.token})` }}
                  />
                  <div className="p-2">
                    <div className="text-[12px] font-medium leading-tight text-[var(--text)]">
                      {s.label}
                    </div>
                    <div className="mt-0.5 font-mono-num text-[12px] text-[var(--muted)]">
                      {theme === 'dark' ? s.hexDark : s.hexLight}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="lg:col-span-5">
            <h2 className="font-display text-[14px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Typography (Bundled Local)
            </h2>
            <div className="mt-2.5 divide-y divide-[var(--line)] rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
              <div className="px-3 py-2.5">
                <div className="font-display text-[22px] font-semibold leading-tight text-[var(--text)]">
                  Barlow Semi Condensed
                </div>
                <div className="mt-0.5 text-[12px] text-[var(--muted)]">
                  Titles, section labels, navigation · 500 / 600 / 700
                </div>
              </div>
              <div className="px-3 py-2.5">
                <div className="text-[14px] font-medium text-[var(--text)]">
                  IBM Plex Sans — Body & tables
                </div>
                <div className="mt-0.5 text-[12px] text-[var(--muted)]">
                  Plain, tool-first copy with crisp legibility at 12–14 px.
                </div>
              </div>
              <div className="px-3 py-2.5">
                <div className="font-mono-num text-[18px] font-medium text-[var(--signal-text)]">
                  8,192 MB · 00:14:32 · 38.4%
                </div>
                <div className="mt-0.5 text-[12px] text-[var(--muted)]">
                  JetBrains Mono · tabular figures prevent jitter
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Controls & Icons */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="lg:col-span-7 space-y-4">
            <h2 className="font-display text-[14px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Buttons, Toggles & Chips
            </h2>

            <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-3.5 space-y-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary">Apply boost</Button>
                <Button variant="secondary" leadingIcon={<RotateCcw size={14} strokeWidth={1.5} />}>
                  Restore
                </Button>
                <Button variant="ghost">Cancel</Button>
                <Button variant="danger">Reset Winsock</Button>
                <Button variant="secondary" disabled>
                  Disabled
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-5 border-t border-[var(--line)] pt-3">
                <div className="flex items-center gap-2">
                  <Toggle checked={toggleA} onChange={setToggleA} label="Windows Game Mode" />
                  <span className="text-[12px] text-[var(--text-secondary)]">Game Mode</span>
                </div>
                <div className="flex items-center gap-2">
                  <Toggle checked={toggleB} onChange={setToggleB} label="Smart balance" />
                  <span className="text-[12px] text-[var(--text-secondary)]">Smart Balance</span>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox checked={checkedA} onChange={setCheckedA} ariaLabel="Power plan" />
                  <span className="text-[12px] text-[var(--text-secondary)]">Selected</span>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox checked={checkedB} onChange={setCheckedB} ariaLabel="Unchecked" />
                  <span className="text-[12px] text-[var(--text-secondary)]">Idle</span>
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox checked={false} disabled ariaLabel="Locked item" />
                  <span className="text-[12px] text-[var(--muted)]">Locked</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--line)] pt-3">
                <Chip tone="signal">Active</Chip>
                <Chip tone="info">Launcher</Chip>
                <Chip>Browser</Chip>
                <RiskChip risk="low" />
                <RiskChip risk="medium" />
                <RiskChip risk="high" />
              </div>
            </div>
          </section>

          <section className="lg:col-span-5">
            <h2 className="font-display text-[14px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Lucide Outline Icons (1.5 px stroke)
            </h2>
            <div className="mt-2.5 grid grid-cols-7 gap-1.5 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-3">
              {ICON_SET.map(({ name, Icon }) => (
                <div
                  key={name}
                  title={name}
                  className="flex h-9 items-center justify-center rounded-[4px] border border-[var(--line)] bg-[var(--bg)] text-[var(--text-secondary)]"
                >
                  <Icon size={17} strokeWidth={1.5} />
                </div>
              ))}
            </div>
            <p className="mt-1.5 text-[12px] text-[var(--muted)]">
              No emoji, no mixed icon sets, no sparkle or rocket clichés.
            </p>
          </section>
        </div>

        {/* Table row states */}
        <section>
          <h2 className="font-display text-[14px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
            Table Row States
          </h2>
          <div className="mt-2.5 overflow-hidden rounded-[6px] border border-[var(--line)] bg-[var(--surface)]">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--raised)] text-[12px] font-medium text-[var(--muted)]">
                  <th className="w-10 px-3 py-2" />
                  <th className="px-3 py-2">State / Process</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2 text-right">Memory</th>
                  <th className="px-3 py-2">Rule / Lock</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                <tr>
                  <td className="px-3 py-2">
                    <Checkbox checked={false} ariaLabel="Default row" />
                  </td>
                  <td className="px-3 py-2">
                    <div className="font-medium text-[var(--text)]">Default row · msedge.exe</div>
                  </td>
                  <td className="px-3 py-2">
                    <Chip>Browser</Chip>
                  </td>
                  <td className="px-3 py-2 text-right font-mono-num text-[var(--text-secondary)]">
                    1,248 MB
                  </td>
                  <td className="px-3 py-2 text-[12px] text-[var(--muted)]">Leave alone</td>
                </tr>
                <tr className="bg-[var(--hover)]">
                  <td className="px-3 py-2">
                    <Checkbox checked={false} ariaLabel="Hover row" />
                  </td>
                  <td className="px-3 py-2">
                    <div className="font-medium text-[var(--text)]">Hover row · Discord.exe</div>
                  </td>
                  <td className="px-3 py-2">
                    <Chip tone="info">Chat</Chip>
                  </td>
                  <td className="px-3 py-2 text-right font-mono-num text-[var(--text-secondary)]">
                    612 MB
                  </td>
                  <td className="px-3 py-2 text-[12px] text-[var(--signal-text)]">
                    Lower priority while gaming
                  </td>
                </tr>
                <tr className="bg-[var(--signal-soft)]">
                  <td className="px-3 py-2">
                    <Checkbox checked={true} ariaLabel="Selected row" />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-1.5 font-medium text-[var(--text)]">
                      <ChevronRight size={14} strokeWidth={1.5} className="rotate-90" />
                      Selected & expanded · EpicGamesLauncher.exe
                    </div>
                    <div className="mt-0.5 pl-5 text-[12px] text-[var(--muted)]">
                      Graceful close requested first; reopens automatically when Boost ends.
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <Chip>Launcher</Chip>
                  </td>
                  <td className="px-3 py-2 text-right font-mono-num text-[var(--text-secondary)]">
                    487 MB
                  </td>
                  <td className="px-3 py-2 text-[12px] text-[var(--text)]">Close & reopen</td>
                </tr>
                <tr className="bg-[var(--bg)]/60">
                  <td className="px-3 py-2">
                    <Checkbox checked={false} disabled ariaLabel="Locked row" />
                  </td>
                  <td className="px-3 py-2 text-[var(--muted)]">Locked row · MsMpEng.exe</td>
                  <td className="px-3 py-2">
                    <Chip>System</Chip>
                  </td>
                  <td className="px-3 py-2 text-right font-mono-num text-[var(--muted)]">342 MB</td>
                  <td className="px-3 py-2">
                    <LockBadge reason="Security software" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Feedback & Dialog preview */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="lg:col-span-6 space-y-3">
            <h2 className="font-display text-[14px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Undo Toast & Skeleton Loader
            </h2>
            <Toast
              message="Discord set to Lower priority while gaming"
              detail={toastCount > 0 ? `Undone ${toastCount}× (preview)` : 'Saved to rules.json'}
              onUndo={() => setToastCount((c) => c + 1)}
            />
            <div className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-3 space-y-2">
              <div className="flex items-center justify-between text-[12px] text-[var(--muted)]">
                <span>Scanning Steam shader cache…</span>
                <span className="font-mono-num">14 of 31</span>
              </div>
              <SkeletonBar className="h-2.5 w-full" />
              <SkeletonBar className="h-2.5 w-3/4" />
            </div>
          </section>

          <section className="lg:col-span-6">
            <h2 className="font-display text-[14px] font-semibold uppercase tracking-[0.06em] text-[var(--muted)]">
              Risk Confirmation Dialog
            </h2>
            <div className="mt-2.5">
              <ConfirmDialogCard
                title="Reset Winsock catalog?"
                risk="high"
                summary="Runs Windows network stack reset. Takes effect after a PC restart."
                changes={[
                  'netsh.exe winsock reset',
                  'Cannot be undone automatically — requires a PC restart',
                ]}
                confirmLabel="Reset & restart later"
              />
            </div>
          </section>
        </div>
      </div>
    </PageShell>
  );
}
