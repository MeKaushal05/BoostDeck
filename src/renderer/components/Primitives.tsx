import { useEffect, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Check, Lock, RotateCcw, ShieldAlert, X } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leadingIcon?: ReactNode;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  leadingIcon,
  className = '',
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  const sizeClass = size === 'sm' ? 'h-8 px-3 text-[12px] gap-1.5' : 'h-9 px-3.5 text-[13px] gap-2';

  const variantClass =
    variant === 'primary'
      ? 'bg-[var(--signal)] text-[var(--signal-ink)] font-semibold hover:bg-[var(--signal-hover)] border border-transparent disabled:bg-[var(--raised)] disabled:text-[var(--muted)] disabled:border-[var(--line)] disabled:font-medium disabled:opacity-80'
      : variant === 'danger'
        ? 'bg-[var(--danger-soft)] text-[var(--danger)] border border-[var(--danger)]/40 hover:bg-[var(--danger)]/20 font-medium disabled:opacity-45'
        : variant === 'ghost'
          ? 'bg-transparent text-[var(--text-secondary)] border border-transparent hover:bg-[var(--hover)] hover:text-[var(--text)] font-medium disabled:opacity-45'
          : 'bg-[var(--raised)] text-[var(--text)] border border-[var(--line-strong)] hover:bg-[var(--hover)] font-medium disabled:opacity-45';

  return (
    <button
      type={type}
      className={`inline-flex shrink-0 items-center justify-center rounded-[6px] transition-[background-color,border-color,color,transform] duration-150 ease-[var(--ease-out)] active:translate-y-px disabled:pointer-events-none cursor-pointer select-none ${sizeClass} ${variantClass} ${className}`}
      {...props}
    >
      {leadingIcon}
      {children}
    </button>
  );
}

interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label: string;
}

export function Toggle({ checked, onChange, disabled = false, label }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150 ease-[var(--ease-out)] cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${
        checked
          ? 'border-[var(--signal-border)] bg-[var(--signal)]'
          : 'border-[var(--line-strong)] bg-[var(--raised)]'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150 ease-[var(--ease-out)] ${
          checked
            ? 'translate-x-[18px] bg-[var(--signal-ink)]'
            : 'translate-x-[2px] bg-[var(--muted)]'
        }`}
      />
    </button>
  );
}

interface CheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange?: (checked: boolean) => void;
  ariaLabel: string;
}

export function Checkbox({
  checked,
  indeterminate = false,
  disabled = false,
  onChange,
  ariaLabel,
}: CheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled && onChange) onChange(!checked);
      }}
      className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-150 ${
        disabled
          ? 'cursor-not-allowed border-[var(--line-strong)] bg-[var(--bg)] opacity-60'
          : checked || indeterminate
            ? 'cursor-pointer border-[var(--signal-border)] bg-[var(--signal)] text-[var(--signal-ink)]'
            : 'cursor-pointer border-[var(--muted)]/80 bg-[var(--bg)] hover:border-[var(--text-secondary)]'
      }`}
    >
      {checked && !indeterminate && <Check size={12} strokeWidth={2.5} />}
      {indeterminate && <span className="h-[2px] w-2 bg-[var(--signal-ink)]" />}
    </button>
  );
}

export type ChipTone = 'neutral' | 'signal' | 'info' | 'warning' | 'danger';

interface ChipProps {
  tone?: ChipTone;
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
}

export function Chip({ tone = 'neutral', children, icon, className = '' }: ChipProps) {
  const toneClass =
    tone === 'signal'
      ? 'bg-[var(--signal-soft)] text-[var(--signal-text)] border-[var(--signal-border)]'
      : tone === 'info'
        ? 'bg-[var(--info-soft)] text-[var(--info)] border-[var(--info)]/30'
        : tone === 'warning'
          ? 'bg-[var(--warning-soft)] text-[var(--warning)] border-[var(--warning)]/35'
          : tone === 'danger'
            ? 'bg-[var(--danger-soft)] text-[var(--danger)] border-[var(--danger)]/35'
            : 'bg-[var(--raised)] text-[var(--text-secondary)] border-[var(--line)]';

  return (
    <span
      className={`inline-flex h-6 items-center gap-1 rounded-[4px] border px-2 text-[12px] font-medium leading-none whitespace-nowrap ${toneClass} ${className}`}
    >
      {icon}
      {children}
    </span>
  );
}

export function RiskChip({ risk }: { risk: 'low' | 'medium' | 'high' }) {
  const tone: ChipTone = risk === 'high' ? 'danger' : risk === 'medium' ? 'warning' : 'neutral';
  const label = risk === 'high' ? 'High risk' : risk === 'medium' ? 'Medium risk' : 'Low risk';
  return <Chip tone={tone}>{label}</Chip>;
}

export function LockBadge({ reason }: { reason: string }) {
  return (
    <span
      title={`Locked: ${reason}`}
      className="inline-flex max-w-full min-w-0 items-center gap-1.5 text-[12px] whitespace-nowrap text-[var(--muted)]"
    >
      <Lock size={13} strokeWidth={1.5} className="shrink-0 text-[var(--muted)]" />
      <span className="truncate">{reason}</span>
    </span>
  );
}

interface ToastProps {
  message: string;
  detail?: string;
  onUndo?: () => void;
  onDismiss?: () => void;
  floating?: boolean;
}

export function Toast({ message, detail, onUndo, onDismiss, floating = false }: ToastProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex items-center gap-3 rounded-[6px] bg-[var(--raised)] px-3.5 py-2.5 text-[13px] text-[var(--text)] ${
        floating ? 'shadow-[var(--shadow-popover)]' : 'border border-[var(--line-strong)]'
      }`}
    >
      <span className="h-2 w-2 shrink-0 rounded-full bg-[var(--signal)]" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium leading-tight">{message}</div>
        {detail && <div className="mt-0.5 truncate text-[12px] text-[var(--muted)]">{detail}</div>}
      </div>
      {onUndo && (
        <button
          type="button"
          onClick={onUndo}
          className="inline-flex shrink-0 items-center gap-1 rounded-[4px] border border-[var(--line-strong)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--signal-text)] hover:bg-[var(--hover)] cursor-pointer"
        >
          <RotateCcw size={13} strokeWidth={1.5} />
          Undo
        </button>
      )}
      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={onDismiss}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--text)] cursor-pointer"
        >
          <X size={14} strokeWidth={1.5} />
        </button>
      )}
    </div>
  );
}

interface ConfirmDialogCardProps {
  title: string;
  risk: 'medium' | 'high';
  summary: string;
  changes: string[];
  confirmLabel?: string;
  onCancel?: () => void;
  onConfirm?: () => void;
}

export function ConfirmDialogCard({
  title,
  risk,
  summary,
  changes,
  confirmLabel = 'Apply change',
  onCancel,
  onConfirm,
}: ConfirmDialogCardProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <div className="rounded-[6px] bg-[var(--surface)] p-4 shadow-[var(--shadow-popover)]">
      <div className="flex items-start gap-2.5">
        <ShieldAlert
          size={18}
          strokeWidth={1.5}
          className={`mt-0.5 shrink-0 ${risk === 'high' ? 'text-[var(--danger)]' : 'text-[var(--warning)]'}`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="font-[var(--font-display)] text-[16px] font-semibold tracking-tight text-[var(--text)]">
              {title}
            </h4>
            <RiskChip risk={risk} />
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-[var(--muted)]">{summary}</p>
          <ul className="mt-2.5 space-y-1 rounded-[4px] border border-[var(--line)] bg-[var(--bg)] px-3 py-2 font-[var(--font-mono)] text-[12px] text-[var(--text-secondary)]">
            {changes.map((line) => (
              <li key={line} className="break-words">
                {line}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
            <Button variant={risk === 'high' ? 'danger' : 'primary'} size="sm" onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SkeletonBar({ className = '' }: { className?: string }) {
  return <div className={`rounded-[4px] bg-[var(--raised)] skeleton-shimmer ${className}`} />;
}
