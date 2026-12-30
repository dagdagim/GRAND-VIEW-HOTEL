import React from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { Glide } from '../../lib/motion';

export const inputClass =
  'w-full min-h-[40px] rounded border border-edge bg-white px-3 py-2 text-sm text-ink transition-colors placeholder:text-moss hover:border-moss focus:border-pine focus:outline-none focus:ring-1 focus:ring-pine disabled:bg-mist disabled:text-moss disabled:hover:border-edge';

/** A labelled form field. Pass one input, select or textarea as the child. */
export const Field: React.FC<{
  label: string;
  hint?: React.ReactNode;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ label, hint, required, className = '', children }) => (
  <label className={`block ${className}`}>
    <span className="field-label mb-1.5 block text-[13px] font-semibold text-ink-soft">
      {label}
      {required && <span className="text-rose-600"> *</span>}
    </span>
    {children}
    {hint && <span className="mt-1 block text-[13px] text-moss">{hint}</span>}
  </label>
);

const variants = {
  primary: 'bg-pine text-white hover:bg-pine-dark',
  secondary: 'border border-edge bg-white text-ink hover:border-moss hover:bg-mist',
  danger: 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50',
  quiet: 'text-ink-soft hover:bg-mist'
};

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: keyof typeof variants;
    small?: boolean;
    busy?: boolean;
    icon?: React.ComponentType<{ className?: string }>;
  }
> = ({ variant = 'primary', small, busy, icon: Icon, className = '', children, disabled, type = 'button', ...rest }) => (
  <button
    type={type}
    disabled={disabled || busy}
    className={`inline-flex items-center justify-center gap-1.5 rounded font-semibold transition duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${
      small ? 'min-h-[40px] lg:min-h-[34px] px-3 py-1.5 text-xs' : 'min-h-[40px] px-4 py-2 text-sm'
    } ${variants[variant]} ${className}`}
    {...rest}
  >
    {busy ? <RefreshCw className="h-4 w-4 shrink-0 animate-spin" /> : Icon && <Icon className="h-4 w-4 shrink-0" />}
    {children}
  </button>
);

/** Cancel and submit buttons at the bottom of a form window. */
export const FormActions: React.FC<{
  onCancel: () => void;
  submitLabel: string;
  busy?: boolean;
  disabled?: boolean;
}> = ({ onCancel, submitLabel, busy, disabled }) => (
  <div className="flex justify-end gap-2 border-t border-line pt-4">
    <Button variant="quiet" onClick={onCancel}>
      Cancel
    </Button>
    <Button type="submit" busy={busy} disabled={disabled}>
      {submitLabel}
    </Button>
  </div>
);

export const PageHeader: React.FC<{ title: string; text?: string; children?: React.ReactNode }> = ({
  title,
  text,
  children
}) => (
  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
    <div>
      <h1 className="text-[28px] leading-tight text-ink">{title}</h1>
      {text && <p className="mt-1 text-sm text-moss">{text}</p>}
    </div>
    {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
  </div>
);

/** One-of-many filter. Scrolls sideways on phones instead of pushing the page wider. */
export const FilterTabs: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string; count?: number }[];
}> = ({ label, value, onChange, options }) => (
  <div role="group" aria-label={label} className="scrollbar-none relative -mx-1 flex gap-1 overflow-x-auto px-1 py-0.5">
    <Glide on={value} className="rounded bg-pine" />
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        aria-pressed={value === option.value}
        data-on={value === option.value}
        onClick={() => onChange(option.value)}
        className={`relative min-h-[40px] shrink-0 lg:min-h-[34px] whitespace-nowrap rounded px-3 py-1.5 text-[13px] font-semibold transition-colors duration-200 ${
          value === option.value ? 'text-white' : 'text-ink-soft hover:bg-line/60'
        }`}
      >
        {option.label}
        {option.count !== undefined && <span className="ml-1.5 font-normal tabular-nums opacity-75">{option.count}</span>}
      </button>
    ))}
  </div>
);

export const Pager: React.FC<{ page: number; pages: number; total: number; onPage: (page: number) => void }> = ({
  page,
  pages,
  total,
  onPage
}) =>
  pages > 1 ? (
    <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3 text-xs text-moss">
      <span>
        Page {page} of {pages} ({total} in total)
      </span>
      <div className="flex gap-1.5">
        <Button small variant="secondary" icon={ChevronLeft} disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button small variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  ) : null;
