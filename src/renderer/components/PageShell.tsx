import type { ReactNode } from 'react';

interface PageShellProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  subHeader?: ReactNode;
  footer?: ReactNode;
  /** Fill viewport height (for sticky-header tables like Background Manager). */
  fillHeight?: boolean;
  children: ReactNode;
}

/**
 * Shared layout frame so every route has the exact same left edge, padding,
 * max content width, and header baseline.
 */
export function PageShell({
  title,
  subtitle,
  actions,
  subHeader,
  footer,
  fillHeight = false,
  children,
}: PageShellProps) {
  return (
    <div
      className={`flex w-full max-w-[1160px] flex-col px-5 py-4 ${
        fillHeight ? 'h-full min-h-0' : 'min-h-full'
      }`}
    >
      <header className="shrink-0 border-b border-[var(--line)] pb-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div className="min-w-0">
            <h1 className="font-display text-[24px] font-semibold leading-none tracking-[0.01em] text-[var(--text)]">
              {title}
            </h1>
            {subtitle && (
              <p className="mt-1 text-[12px] leading-snug text-[var(--muted)]">{subtitle}</p>
            )}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
        {subHeader && <div className="mt-2.5">{subHeader}</div>}
      </header>

      <div className={`mt-4 flex flex-col ${fillHeight ? 'min-h-0 flex-1' : ''}`}>{children}</div>

      {footer && <footer className="mt-3 shrink-0">{footer}</footer>}
    </div>
  );
}
