import React from 'react';
import { Count } from '../../lib/motion';

interface StatCardProps {
  title: string;
  value: string | number;
  subtext?: string;
  icon: React.ComponentType<{ className?: string }>;
  trend?: {
    value: string;
    isPositive: boolean;
  };
  className?: string;
  onClick?: () => void;
}

export const StatCard: React.FC<StatCardProps> = ({
  title,
  value,
  subtext,
  icon: Icon,
  trend,
  className = '',
  onClick
}) => {
  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold text-slate-500 leading-snug">{title}</span>
        <span className="shrink-0 p-1.5 rounded-lg bg-slate-50 border border-slate-100 text-slate-500">
          <Icon className="w-4 h-4" />
        </span>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight tabular-nums">
          <Count value={value} />
        </span>
        {trend && (
          <span className={`text-xs font-medium ${trend.isPositive ? 'text-emerald-700' : 'text-rose-700'}`}>
            {trend.isPositive ? '↑' : '↓'} {trend.value}
          </span>
        )}
      </div>
      {subtext && <p className="text-xs text-slate-500 mt-1">{subtext}</p>}
    </>
  );
  const box = `block w-full text-left bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs ${className}`;

  return onClick ? (
    <button type="button" onClick={onClick} className={`${box} transition duration-200 hover:-translate-y-0.5 hover:border-slate-400 hover:shadow-md active:translate-y-0`}>
      {body}
    </button>
  ) : (
    <div className={box}>{body}</div>
  );
};
