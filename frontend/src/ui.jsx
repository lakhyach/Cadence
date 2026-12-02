import React, { cloneElement, isValidElement, useEffect, useId, useRef, useState } from 'react';
import { useTheme } from './theme';
import { IconAlert, IconClose, IconMoon, IconSparkles, IconSun } from './icons';

// Branded error boundary — a render throw must never blank the whole clinical
// app. Falls back to a calm recovery screen with a reload affordance.
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // Structured, non-sensitive log (no patient data, no tokens).
    console.error('Cadence UI error:', error.message, info?.componentStack?.slice(0, 200));
  }

  render() {
    if (this.state.error) {
      return (
        <div className="error-screen">
          <div className="error-screen__card">
            <div className="eyebrow eyebrow--accent">Something went wrong</div>
            <h1>Unexpected interface error</h1>
            <p className="muted">
              Cadence hit an unexpected error while rendering this view. Your data was not
              affected. Reload to return to a clean workspace.
            </p>
            <Button onClick={() => window.location.reload()}>Reload workspace</Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function ThemeToggle({ className = 'theme-toggle' }) {
  const { theme, toggle } = useTheme();
  return (
    <button className={className} onClick={toggle} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} title="Toggle theme">
      {theme === 'dark' ? <IconSun size={18} /> : <IconMoon size={18} />}
    </button>
  );
}

export function Button({ variant = 'primary', size, block, children, className = '', ...rest }) {
  const cls = [
    'btn',
    `btn--${variant}`,
    size ? `btn--${size}` : '',
    block ? 'btn--block' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button className={cls} {...rest}>
      {children}
    </button>
  );
}

export function Card({ children, className = '', ...rest }) {
  return (
    <div className={`card ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page__head row row--between row--wrap">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions ? <div className="row">{actions}</div> : null}
    </div>
  );
}

export function Field({ label, hint, error, required, children }) {
  const generatedId = useId();
  const controlId = `field-${generatedId.replace(/:/g, '')}`;
  const hintId = `${controlId}-hint`;
  const errorId = `${controlId}-error`;
  const descriptions = [hint && !error ? hintId : null, error ? errorId : null].filter(Boolean);
  let bound = false;
  let labelControlId = controlId;
  const bindControl = (node) => {
    if (!isValidElement(node)) return node;
    if (!bound && ['input', 'select', 'textarea'].includes(String(node.type))) {
      bound = true;
      const existing = node.props['aria-describedby'];
      labelControlId = node.props.id || controlId;
      return cloneElement(node, {
        id: labelControlId,
        required: required ? true : node.props.required,
        'aria-invalid': error ? true : node.props['aria-invalid'],
        'aria-describedby': [...new Set([existing, ...descriptions].filter(Boolean).flatMap((value) => String(value).split(/\s+/)))].join(' ') || undefined,
      });
    }
    if (node.props?.children) return cloneElement(node, {}, React.Children.map(node.props.children, bindControl));
    return node;
  };
  const boundChildren = React.Children.map(children, bindControl);
  return (
    <div className="field">
      {label ? (
        <label htmlFor={labelControlId}>
          {label}
          {required ? ' *' : ''}
        </label>
      ) : null}
      {boundChildren}
      {hint && !error ? <span className="field__hint" id={hintId}>{hint}</span> : null}
      {error ? <span className="field__error" id={errorId} role="alert">{error}</span> : null}
    </div>
  );
}

const LEVEL_CLASS = { critical: 'badge--critical', urgent: 'badge--urgent', routine: 'badge--routine' };

export function TriageBadge({ level }) {
  if (!level) return <span className="badge badge--neutral"><span className="badge__dot" />Unassessed</span>;
  const cls = LEVEL_CLASS[level] || 'badge--neutral';
  return (
    <span className={`badge ${cls}`}>
      <span className="badge__dot" />
      {level}
    </span>
  );
}

export function StatusBadge({ status }) {
  const map = {
    pending: 'badge--info',
    in_progress: 'badge--urgent',
    completed: 'badge--routine',
    cancelled: 'badge--neutral',
    unavailable: 'badge--neutral',
    failed: 'badge--critical',
  };
  const label = (status || 'pending').replace(/_/g, ' ');
  return <span className={`badge ${map[status] || 'badge--neutral'}`}>{label}</span>;
}

export function Spinner({ label }) {
  return (
    <div className="row" style={{ gap: 10, color: 'var(--ink-muted)' }}>
      <span className="spinner" role="status" aria-label="Loading" />
      {label ? <span>{label}</span> : null}
    </div>
  );
}

export function LoadingBlock({ label = 'Loading…' }) {
  return (
    <div className="card" style={{ display: 'grid', placeItems: 'center', padding: 'var(--s-8)' }}>
      <Spinner label={label} />
    </div>
  );
}

export function EmptyState({ icon, title, message, action }) {
  return (
    <div className="empty">
      {icon ? <div className="empty__icon">{icon}</div> : null}
      <div className="empty__title">{title}</div>
      {message ? <p>{message}</p> : null}
      {action ? <div style={{ marginTop: 'var(--s-3)' }}>{action}</div> : null}
    </div>
  );
}

export function Alert({ kind = 'error', children }) {
  return (
    <div className={`alert alert--${kind}`} role="alert">
      {kind === 'error' ? <IconAlert size={18} /> : null}
      <div>{children}</div>
    </div>
  );
}

// Stat tiles count up on mount (and re-ramp when the number changes) — the
// small motion reads as "live data". Non-numeric values render as-is, and
// prefers-reduced-motion jumps straight to the final value.
export function StatTile({ value, label }) {
  const numeric = typeof value === 'number' && Number.isFinite(value);
  const [display, setDisplay] = useState(numeric ? 0 : value);
  const lastRef = useRef(0);

  useEffect(() => {
    if (!numeric) {
      setDisplay(value);
      return undefined;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setDisplay(value);
      lastRef.current = value;
      return undefined;
    }
    const from = lastRef.current;
    const start = performance.now();
    const duration = 700;
    let raf;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
      setDisplay(Math.round(from + (value - from) * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
      else lastRef.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [numeric, value]);

  return (
    <div className="stat">
      <div className="stat__value tnum">{display}</div>
      <div className="stat__label">{label}</div>
    </div>
  );
}

// Honest, non-fabricated notice shown when no clinical AI model is configured.
export function AiUnavailableNotice({ children }) {
  return (
    <div className="ai-banner">
      <IconSparkles size={18} />
      <div>
        {children ||
          'No clinical AI model is connected on this deployment. AI-assisted interpretation is disabled — results below come from a deterministic prioritisation aid, not a diagnosis.'}
      </div>
    </div>
  );
}

export function Modal({ open, title, onClose, children, footer }) {
  const dialogRef = useRef(null);

  const focusables = () =>
    [...(dialogRef.current?.querySelectorAll(
      'a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
    ) || [])];

  // Move focus into the dialog on open and return it to the opener on close.
  // Keyed on `open` alone so a parent re-render (new onClose identity, data
  // arrival) never steals focus back to the top of the dialog.
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    focusables()[0]?.focus();
    return () => {
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [open]);

  // Escape dismisses; Tab is trapped inside the dialog while it is open.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        onClose && onClose();
        return;
      }
      if (e.key === 'Tab') {
        const f = focusables();
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal__scrim" onMouseDown={onClose}>
      <div ref={dialogRef} className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal__head">
          <h3 id="modal-title">{title}</h3>
          <button className="btn btn--ghost btn--sm" onClick={onClose} aria-label="Close dialog">
            <IconClose size={18} />
          </button>
        </div>
        <div className="modal__body">{children}</div>
        {footer ? <div className="modal__foot">{footer}</div> : null}
      </div>
    </div>
  );
}
