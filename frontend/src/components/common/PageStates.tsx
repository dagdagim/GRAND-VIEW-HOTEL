import React from 'react';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';

/** Grey placeholder rows shown while a list or page loads. */
export const LoadingRows: React.FC<{ rows?: number; label?: string }> = ({ rows = 5, label = 'Loading' }) => (
  <div role="status" aria-label={label} className="sheen space-y-3 p-5">
    {Array.from({ length: rows }, (_, index) => (
      <div key={index} className="flex items-center gap-4">
        <div className="h-9 w-9 shrink-0 rounded bg-line" />
        <div className="flex-1 space-y-2">
          <div className="h-3 w-1/3 rounded bg-line" />
          <div className="h-3 w-2/3 rounded bg-mist" />
        </div>
      </div>
    ))}
  </div>
);

/** Grey placeholder cards shown while a card grid loads. */
export const LoadingCards: React.FC<{ cards?: number; label?: string; className?: string }> = ({
  cards = 6,
  label = 'Loading',
  className = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'
}) => (
  <div role="status" aria-label={label} className={className}>
    {Array.from({ length: cards }, (_, index) => (
      <div key={index} className="sheen space-y-3 rounded-md border border-line bg-white p-5">
        <div className="h-5 w-1/3 rounded bg-line" />
        <div className="h-3 w-2/3 rounded bg-mist" />
        <div className="h-3 w-1/2 rounded bg-mist" />
        <div className="h-9 w-full rounded bg-mist" />
      </div>
    ))}
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  text?: string;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
}> = ({ title, text, icon: Icon = Inbox, action }) => (
  <div className="flex flex-col items-center px-6 py-14 text-center">
    <span className="mb-3 rounded-full bg-mist p-3 text-moss">
      <Icon className="w-6 h-6" />
    </span>
    <p className="text-sm font-semibold text-ink">{title}</p>
    {text && <p className="mt-1 max-w-sm text-sm text-moss">{text}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const ErrorState: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div role="alert" className="flex flex-col items-center px-6 py-14 text-center">
    <span className="mb-3 rounded-full bg-rose-50 p-3 text-rose-600">
      <AlertTriangle className="w-6 h-6" />
    </span>
    <p className="max-w-md text-sm font-semibold text-ink">{message}</p>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex items-center gap-2 rounded border border-edge bg-white px-4 py-2 text-sm font-semibold text-ink-soft hover:bg-mist"
      >
        <RefreshCw className="w-4 h-4" />
        Try again
      </button>
    )}
  </div>
);
