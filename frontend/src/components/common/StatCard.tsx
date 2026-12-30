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
        <span className="text-[13px] font-medium leading-snug text-ink-soft">{title}</span>
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-moss" />
      </div>
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="text-xl font-semibold tabular-nums text-ink sm:text-[26px] sm:leading-tight">
          <Count value={value} />
        </span>
        {trend && (
          <span className={`text-xs font-medium ${trend.isPositive ? 'text-emerald-700' : 'text-rose-700'}`}>
            {trend.isPositive ? '↑' : '↓'} {trend.value}
          </span>
        )}
      </div>
      {subtext && <p className="text-xs text-moss mt-1">{subtext}</p>}
    </>
  );
  const box = `block w-full text-left bg-white border border-line rounded-md p-4 sm:p-5 ${className}`;

  return onClick ? (
    <button type="button" onClick={onClick} className={`${box} transition duration-200 hover:-translate-y-0.5 hover:border-moss hover:shadow-md active:translate-y-0`}>
      {body}
    </button>
  ) : (
    <div className={box}>{body}</div>
  );
};
