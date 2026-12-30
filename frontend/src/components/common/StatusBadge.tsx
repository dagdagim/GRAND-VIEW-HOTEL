import React from 'react';
import { readable } from '../../lib/labels';

/** Which words share a colour. Lamp light means that somebody is in, as in the hotel drawing on the dashboard. */
const LOOKS: [string, string[]][] = [
  ['bg-lamp/25 text-lamp-ink', ['OCCUPIED', 'CHECKED_IN', 'SERVED']],
  ['bg-sky-100 text-sky-900', ['RESERVED', 'CONFIRMED']],
  ['bg-emerald-100/70 text-emerald-900', ['AVAILABLE', 'READY', 'CLEAN', 'INSPECTED', 'RESOLVED', 'CLOSED', 'SETTLED', 'PAID', 'COMPLETED', 'SUCCESS']],
  ['bg-cyan-100/70 text-cyan-900', ['CLEANING', 'IN_PROGRESS', 'PREPARING']],
  ['bg-orange-100/80 text-orange-900', ['DIRTY', 'PENDING', 'NEW', 'OPEN', 'PARTIAL']],
  ['bg-violet-100/80 text-violet-900', ['MAINTENANCE', 'ASSIGNED']],
  ['bg-rose-100/80 text-rose-900', ['OUT_OF_SERVICE', 'CANCELLED', 'NO_SHOW', 'UNPAID', 'URGENT', 'FAILED', 'CRITICAL', 'HIGH']]
];

export const StatusBadge: React.FC<{ status: string; className?: string }> = ({ status, className = '' }) => {
  const look = LOOKS.find(([, names]) => names.includes((status || '').toUpperCase()))?.[0] || 'bg-mist text-ink-soft';
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-0.5 text-xs font-semibold transition-colors duration-300 ${look} ${className}`}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-70" />
      {readable(status) || 'Unknown'}
    </span>
  );
};
