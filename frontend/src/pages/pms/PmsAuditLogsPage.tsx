import React, { useCallback, useEffect, useState } from 'react';
import { Search, ShieldCheck } from 'lucide-react';
import { inputClass, PageHeader } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingRows } from '../../components/common/PageStates';
import { formatDateTime } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { readable } from '../../lib/labels';
import api from '../../api/client';

const RESOURCES = [
  { value: 'ALL', label: 'Everything' },
  { value: 'Reservation', label: 'Bookings' },
  { value: 'Stay', label: 'Check-in and check-out' },
  { value: 'Folio', label: 'Bills' },
  { value: 'Payment', label: 'Payments' },
  { value: 'Room', label: 'Rooms' },
  { value: 'RoomType', label: 'Room types' },
  { value: 'HousekeepingTask', label: 'Housekeeping' },
  { value: 'MaintenanceTicket', label: 'Maintenance' },
  { value: 'RestaurantOrder', label: 'Restaurant' },
  { value: 'GuestServiceRequest', label: 'Guest requests' },
  { value: 'Guest', label: 'Guests' },
  { value: 'User', label: 'Staff accounts' },
  { value: 'HotelSettings', label: 'Hotel settings' }
];

export const PmsAuditLogsPage: React.FC = () => {
  const [logs, setLogs] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [resource, setResource] = useState('ALL');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setError('');
    setLogs(null);
    try {
      setLogs((await api.get('/pms/audit-logs', { params: { resource, limit: 300 } })).data.logs);
    } catch (err) {
      setError(errorMessage(err, 'The activity could not be loaded.'));
    }
  }, [resource]);

  useEffect(() => {
    load();
  }, [load]);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (logs || []).filter((log) => {
    const text = `${log.userName} ${log.user?.name} ${log.action.replace(/_/g, ' ')} ${log.details}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Staff activity" text="Who did what, newest first. The latest 300 entries are shown." />

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search activity"
            placeholder="Staff name, room or booking number"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          aria-label="Kind of activity"
          value={resource}
          onChange={(event) => setResource(event.target.value)}
          className={`${inputClass} sm:w-60`}
        >
          {RESOURCES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !logs ? (
          <LoadingRows label="Loading activity" />
        ) : shown.length === 0 ? (
          <EmptyState icon={ShieldCheck} title="No activity found" text="Try another search or kind of activity." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.map((log) => (
              <li key={log._id} className="gap-4 px-4 py-3 sm:flex sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm text-slate-900">{log.details || readable(log.action)}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    <span className="font-semibold text-slate-700">{log.userName || log.user?.name || 'System'}</span>
                    {log.user?.role && ` (${readable(log.user.role)})`}, {readable(log.action)}
                  </p>
                </div>
                <time dateTime={log.createdAt} className="shrink-0 whitespace-nowrap text-xs text-slate-500">
                  {formatDateTime(log.createdAt)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
