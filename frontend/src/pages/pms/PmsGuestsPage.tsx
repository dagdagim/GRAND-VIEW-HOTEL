import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { StatusBadge } from '../../components/common/StatusBadge';
import { inputClass, PageHeader, Pager } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingRows } from '../../components/common/PageStates';
import { formatShortDay, formatDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { guestName, readable } from '../../lib/labels';
import { birr } from '../../lib/money';
import api from '../../api/client';

const PAGE_SIZE = 25;
const LEVELS = ['STANDARD', 'SILVER', 'GOLD', 'PLATINUM'];
const LEVEL_STYLE: Record<string, string> = {
  SILVER: 'bg-line text-ink',
  GOLD: 'bg-lamp/25 text-lamp-ink',
  PLATINUM: 'bg-pine-dark text-white'
};

/** Walk-in guests without an email get a placeholder address, which staff should not see. */
const emailOf = (guest: any): string => (guest?.email?.endsWith('@hotel.guest') ? '' : guest?.email || '');

const Level: React.FC<{ level: string }> = ({ level }) =>
  LEVEL_STYLE[level] ? (
    <span className={`rounded px-2 py-0.5 text-xs font-semibold ${LEVEL_STYLE[level]}`}>{readable(level)}</span>
  ) : null;

const GuestProfile: React.FC<{ id: string | null; onClose: () => void }> = ({ id, onClose }) => {
  const [profile, setProfile] = useState<any>(null);
  const [error, setError] = useState('');

  const load = async () => {
    setProfile(null);
    setError('');
    try {
      setProfile((await api.get(`/pms/guests/${id}`)).data);
    } catch (err) {
      setError(errorMessage(err, 'The guest could not be opened.'));
    }
  };

  useEffect(() => {
    if (id) load();
  }, [id]);

  const guest = profile?.guest;
  return (
    <Modal isOpen={!!id} onClose={onClose} title={guest ? guestName(guest) : 'Guest'} subtitle={guest?.nationality} maxWidth="2xl">
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !guest ? (
        <LoadingRows rows={4} />
      ) : (
        <div className="space-y-5">
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-3">
            {[
              ['Phone', guest.phone],
              ['Email', emailOf(guest)],
              [readable(guest.idType), ['PENDING-REG', 'WALK-IN'].includes(guest.idNumber) ? '' : guest.idNumber],
              ['Stays', guest.totalStays || 0],
              ['Spent in total', birr(guest.totalSpend)],
              ['Guest level', readable(guest.vipLevel)]
            ].map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-[13px] text-moss">{label}</dt>
                <dd className="break-words font-semibold text-ink">{value || value === 0 ? value : 'Not given'}</dd>
              </div>
            ))}
          </dl>
          {guest.notes && <p className="rounded bg-mist p-3 text-sm text-ink-soft">{guest.notes}</p>}

          <section>
            <h3 className="mb-2 text-[15px] font-semibold text-ink">Bookings</h3>
            {profile.reservations.length === 0 ? (
              <p className="text-sm text-moss">No bookings yet.</p>
            ) : (
              <ul className="divide-y divide-line rounded-md border border-line">
                {profile.reservations.map((booking: any) => (
                  <li key={booking._id}>
                    <Link
                      to={`/pms/reservations?booking=${booking._id}`}
                      className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-mist"
                    >
                      <span className="min-w-0">
                        <span className="block font-medium text-ink">
                          {formatShortDay(booking.checkInDate)} to {formatDay(booking.checkOutDate)}
                        </span>
                        <span className="block truncate text-[13px] text-moss">
                          {booking.assignedRoom ? `Room ${booking.assignedRoom.roomNumber}, ` : ''}
                          {booking.roomType?.name}, {birr(booking.pricing?.total)}
                        </span>
                      </span>
                      <StatusBadge status={booking.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
};

export const PmsGuestsPage: React.FC = () => {
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [vipLevel, setVipLevel] = useState('ALL');
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const params = { search: search || undefined, vipLevel, page, limit: PAGE_SIZE };
      setResult((await api.get('/pms/guests', { params })).data);
    } catch (err) {
      setError(errorMessage(err, 'The guests could not be loaded.'));
    }
  }, [search, vipLevel, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [typed]);

  return (
    <div className="space-y-5">
      <PageHeader title="Guests" text={result ? `${result.total} guest${result.total === 1 ? '' : 's'}` : 'Everyone who has booked'} />

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-moss" />
          <input
            type="search"
            aria-label="Search guests"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            placeholder="Name, phone, email or ID number"
            className={`${inputClass} pl-9`}
          />
        </div>
        <select
          aria-label="Guest level"
          value={vipLevel}
          onChange={(event) => {
            setVipLevel(event.target.value);
            setPage(1);
          }}
          className={`${inputClass} sm:w-48`}
        >
          <option value="ALL">Any level</option>
          {LEVELS.map((level) => (
            <option key={level} value={level}>
              {readable(level)}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-md border border-line bg-white">
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !result ? (
          <LoadingRows label="Loading guests" />
        ) : result.guests.length === 0 ? (
          <EmptyState icon={Users} title="No guests found" text="Try another name, phone or level." />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {result.guests.map((guest: any) => (
                <li key={guest._id}>
                  <button
                    type="button"
                    onClick={() => setOpenId(guest._id)}
                    className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 px-4 py-3 text-left hover:bg-mist md:grid-cols-[2fr_2fr_1fr_1fr]"
                  >
                    <span className="min-w-0">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-ink">{guestName(guest)}</span>
                        <Level level={guest.vipLevel} />
                      </span>
                      <span className="block text-[13px] text-moss">{guest.nationality}</span>
                    </span>
                    <span className="hidden min-w-0 md:block">
                      <span className="block text-sm text-ink-soft">{guest.phone}</span>
                      <span className="block truncate text-[13px] text-moss">{emailOf(guest)}</span>
                    </span>
                    <span className="text-right text-sm text-ink-soft md:text-left">
                      {guest.totalStays || 0} stay{guest.totalStays === 1 ? '' : 's'}
                    </span>
                    <span className="hidden text-right text-sm font-semibold tabular-nums text-ink md:block">
                      {birr(guest.totalSpend)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <Pager page={page} pages={Math.ceil(result.total / PAGE_SIZE)} total={result.total} onPage={setPage} />
          </>
        )}
      </div>

      <GuestProfile id={openId} onClose={() => setOpenId(null)} />
    </div>
  );
};
