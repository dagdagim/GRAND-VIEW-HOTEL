import React from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { Glide } from '../../lib/motion';

export const inputClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-gold-dark focus:outline-none disabled:bg-slate-100 disabled:text-slate-500';

/** A labelled form field. Pass one input, select or textarea as the child. */
export const Field: React.FC<{
  label: string;
  hint?: React.ReactNode;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}> = ({ label, hint, required, className = '', children }) => (
  <label className={`block ${className}`}>
    <span className="mb-1 block text-xs font-semibold text-slate-700">
      {label}
      {required && <span className="text-rose-600"> *</span>}
    </span>
    {children}
    {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
  </label>
);

const variants = {
  primary: 'bg-slate-900 text-white hover:bg-slate-800',
  secondary: 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
  success: 'bg-emerald-700 text-white hover:bg-emerald-800',
  danger: 'border border-rose-200 bg-white text-rose-700 hover:bg-rose-50',
  quiet: 'text-slate-600 hover:bg-slate-100'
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
    className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${
      small ? 'min-h-[34px] px-3 py-1.5 text-xs' : 'min-h-[40px] px-4 py-2 text-sm'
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
  variant?: 'primary' | 'success';
}> = ({ onCancel, submitLabel, busy, disabled, variant = 'primary' }) => (
  <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
    <Button variant="quiet" onClick={onCancel}>
      Cancel
    </Button>
    <Button type="submit" variant={variant} busy={busy} disabled={disabled}>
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
      <h1 className="font-serif text-2xl font-bold text-slate-900">{title}</h1>
      {text && <p className="mt-0.5 text-sm text-slate-500">{text}</p>}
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
  <div role="group" aria-label={label} className="scrollbar-none relative -mx-1 flex gap-1.5 overflow-x-auto px-1 py-0.5">
    <Glide on={value} className="rounded-lg bg-slate-900" />
    {options.map((option) => (
      <button
        key={option.value}
        type="button"
        aria-pressed={value === option.value}
        data-on={value === option.value}
        onClick={() => onChange(option.value)}
        className={`relative shrink-0 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors duration-200 ${
          value === option.value
            ? 'border-transparent text-white'
            : 'border-slate-200 text-slate-600 hover:border-slate-400'
        }`}
      >
        {option.label}
        {option.count !== undefined && <span className="ml-1.5 opacity-60">{option.count}</span>}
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
    <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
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
