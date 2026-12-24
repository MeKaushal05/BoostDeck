import { Play, RefreshCw, Plus } from 'lucide-react';
import { PageShell } from '../components/PageShell';
import { Button, Chip } from '../components/Primitives';

const SAMPLE_GAMES = [
  {
    id: 's1',
    name: 'Sample Racing Sim',
    launcher: 'Steam',
    exe: 'SampleRacing.exe',
    priority: 'high',
  },
  {
    id: 's2',
    name: 'Sample Arena FPS',
    launcher: 'Epic',
    exe: 'ArenaClient.exe',
    priority: 'normal',
    antiCheat: true,
  },
  {
    id: 's3',
    name: 'Sample Sandbox',
    launcher: 'Manual',
    exe: 'SandboxGame.exe',
    priority: 'above-normal',
  },
];

export function LibraryPreview() {
  return (
    <PageShell
      title="Library"
      subtitle="Sample dataset preview for layout review. Shows launcher counts and per-game priority controls."
      actions={
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" leadingIcon={<RefreshCw size={14} />}>
            Rescan
          </Button>
          <Button size="sm" variant="primary" leadingIcon={<Plus size={14} />}>
            Add .exe
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Chip tone="signal">All launchers</Chip>
          <Chip tone="neutral">Steam: 1</Chip>
          <Chip tone="neutral">Epic: 1</Chip>
          <Chip tone="neutral">Xbox / Store: 0</Chip>
          <Chip tone="neutral">EA App: 0</Chip>
          <Chip tone="neutral">Ubisoft: 0</Chip>
          <Chip tone="neutral">Roblox: 0</Chip>
          <Chip tone="neutral">GOG: 0</Chip>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SAMPLE_GAMES.map((g) => (
            <article
              key={g.id}
              className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] p-3.5"
            >
              <h3 className="text-[14px] font-medium text-[var(--text)]">{g.name}</h3>
              <div className="mt-1 flex flex-wrap gap-1.5">
                <Chip tone="neutral">{g.launcher}</Chip>
                {g.priority !== 'normal' && <Chip tone="signal">{g.priority}</Chip>}
                {g.antiCheat && <Chip tone="warning">Anti-cheat detected</Chip>}
              </div>
              <p className="mt-2 font-mono-num text-[12px] text-[var(--muted)]">{g.exe}</p>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="primary" leadingIcon={<Play size={12} />}>
                  Launch
                </Button>
                <Button size="sm" variant="secondary">
                  Profile
                </Button>
              </div>
            </article>
          ))}
        </div>
      </div>
    </PageShell>
  );
}
