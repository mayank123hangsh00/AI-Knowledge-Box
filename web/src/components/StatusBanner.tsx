import { AlertCircle, AlertTriangle, CheckCircle2, X } from 'lucide-react';

export interface StatusBannerProps {
  variant: 'error' | 'warning' | 'success';
  message: string;
  requestId?: string;
  onDismiss?: () => void;
}

const STYLES = {
  error: {
    bg: 'var(--bg-error-soft)',
    border: 'var(--border-error)',
    text: 'var(--text-error)',
    Icon: AlertCircle,
  },
  warning: {
    bg: 'var(--bg-warn-soft)',
    border: 'var(--border-warn)',
    text: 'var(--text-warn)',
    Icon: AlertTriangle,
  },
  success: {
    bg: 'var(--bg-ok-soft)',
    border: 'var(--border-ok)',
    text: 'var(--text-ok)',
    Icon: CheckCircle2,
  },
} as const;

export function StatusBanner({ variant, message, requestId, onDismiss }: StatusBannerProps) {
  const { bg, border, text, Icon } = STYLES[variant];

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className="flex items-start gap-2.5 px-3 py-2.5 text-sm"
      style={{
        backgroundColor: bg,
        border: `1px solid ${border}`,
        borderRadius: 'var(--radius-md)',
        color: text,
      }}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="break-words">{message}</p>
        {requestId ? (
          <p className="font-mono-meta mt-1 text-xs opacity-80">Request ID: {requestId}</p>
        ) : null}
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="interactive-control -mr-1 rounded p-0.5 opacity-75 hover:opacity-100"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
