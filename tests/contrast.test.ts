import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

type RGB = [number, number, number];
type RGBA = [number, number, number, number];

function parseBlock(css: string, marker: string): Record<string, string> {
  const start = css.indexOf(marker);
  if (start === -1) throw new Error(`Missing token block: ${marker}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  const body = css.slice(open + 1, close);
  const tokens: Record<string, string> = {};
  for (const match of body.matchAll(/(--[a-z-]+)\s*:\s*([^;]+);/g)) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

function parseHex(value: string): RGB {
  const h = value.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function parseRgba(value: string): RGBA {
  const m = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/);
  if (!m) throw new Error(`Unsupported color: ${value}`);
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ? Number(m[4]) : 1];
}

function composite(over: RGBA, under: RGB): RGB {
  const a = over[3];
  return [
    Math.round(over[0] * a + under[0] * (1 - a)),
    Math.round(over[1] * a + under[1] * (1 - a)),
    Math.round(over[2] * a + under[2] * (1 - a)),
  ];
}

function relativeLuminance([r, g, b]: RGB): number {
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(fg: RGB, bg: RGB): number {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

describe('theme WCAG AA contrast (>= 4.5:1)', () => {
  const css = readFileSync(resolve(__dirname, '../src/renderer/styles/tokens.css'), 'utf8');
  const dark = parseBlock(css, "[data-theme='dark']");
  const light = parseBlock(css, "[data-theme='light']");

  for (const [name, t] of [
    ['dark', dark],
    ['light', light],
  ] as const) {
    it(`${name} theme meets 4.5:1 across text, chips, tags, and dropdowns`, () => {
      const bg = parseHex(t['--bg']);
      const surface = parseHex(t['--surface']);
      const raised = parseHex(t['--raised']);
      const text = parseHex(t['--text']);
      const textSec = parseHex(t['--text-secondary']);
      const muted = parseHex(t['--muted']);
      const signal = parseHex(t['--signal']);
      const signalInk = parseHex(t['--signal-ink']);
      const signalText = parseHex(t['--signal-text']);
      const signalSoft = parseRgba(t['--signal-soft']);
      const info = parseHex(t['--info']);
      const infoSoft = parseRgba(t['--info-soft']);
      const warning = parseHex(t['--warning']);
      const warningSoft = parseRgba(t['--warning-soft']);
      const danger = parseHex(t['--danger']);
      const dangerSoft = parseRgba(t['--danger-soft']);

      const checks: Array<[string, RGB, RGB]> = [
        ['text on bg', text, bg],
        ['text on surface', text, surface],
        ['text on raised', text, raised],
        ['text-secondary on raised (neutral chip)', textSec, raised],
        ['text-secondary on bg (dropdown)', textSec, bg],
        ['muted on bg (phase tag)', muted, bg],
        ['muted on surface (sidebar dimmed item)', muted, surface],
        ['muted on raised (table header)', muted, raised],
        ['signal-ink on signal (primary button)', signalInk, signal],
        ['signal-text on bg (active dropdown)', signalText, bg],
        ['signal-text on surface', signalText, surface],
        ['signal-text on signal-soft/bg (active chip)', signalText, composite(signalSoft, bg)],
        [
          'signal-text on signal-soft/surface (active chip)',
          signalText,
          composite(signalSoft, surface),
        ],
        [
          'signal-text on signal-soft/raised (hover chip)',
          signalText,
          composite(signalSoft, raised),
        ],
        ['info on info-soft/surface (chip)', info, composite(infoSoft, surface)],
        ['info on info-soft/raised (chip)', info, composite(infoSoft, raised)],
        ['warning on warning-soft/surface (chip)', warning, composite(warningSoft, surface)],
        ['warning on warning-soft/raised (chip)', warning, composite(warningSoft, raised)],
        ['danger on danger-soft/surface (chip)', danger, composite(dangerSoft, surface)],
        ['danger on danger-soft/raised (chip)', danger, composite(dangerSoft, raised)],
      ];

      for (const [label, fg, backdrop] of checks) {
        const ratio = contrastRatio(fg, backdrop);
        expect(ratio, `${name}: ${label} was ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
