import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, ChevronRight } from 'lucide-react';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PageHeader } from '../../components/common/Form';
import { ErrorState, LoadingCards } from '../../components/common/PageStates';
import { HotelBoard } from '../../components/pms/HotelBoard';
import { useAuth } from '../../context/AuthContext';
import { canOpen } from '../../lib/access';
import { formatDateTime, formatDay, formatShortDay, hotelToday, toDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { guestName, readable } from '../../lib/labels';
import { birr } from '../../lib/money';
import { Count } from '../../lib/motion';
import api from '../../api/client';

const REFRESH_MS = 30_000;

const greeting = () => {
  const hour = Number(new Date().toLocaleString('en-GB', { timeZone: 'Africa/Addis_Ababa', hour: '2-digit', hour12: false }));
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
};

const Section: React.FC<{ title: string; to?: string; linkText?: string; className?: string; children: React.ReactNode }> = ({
  title,
  to,
  linkText = 'See all',
  className = '',
  children
}) => (
  <section className={`rounded-md border border-line bg-white ${className}`}>
    <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
      <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
      {to && (
        <Link to={to} className="-my-2.5 py-2.5 text-sm font-semibold text-pine underline-offset-4 hover:underline">
          {linkText}
        </Link>
      )}
    </div>
    {children}
  </section>
);

const Nothing: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="px-5 py-6 text-sm text-moss">{children}</p>;

const RowLink: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => (
  <Link
    to={to}
    className="inline-flex min-h-[40px] shrink-0 lg:min-h-[36px] items-center rounded border border-edge px-3 text-[13px] font-semibold text-ink transition-colors hover:border-moss hover:bg-mist"
  >
    {children}
  </Link>
);

/** One thing that still has to happen today. The whole row opens the page where it is done. */
const ToDo: React.FC<{ count: number; label: string; note?: string; to?: string }> = ({ count, label, note, to }) => {
  const body = (
    <>
      <span className={`w-11 shrink-0 text-[28px] font-semibold tabular-nums leading-none ${count > 0 ? 'text-ink' : 'text-moss'}`}>
        <Count value={count} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium leading-snug text-ink">{label}</span>
        {note && <span className="block text-[13px] text-moss">{note}</span>}
      </span>
      {to && <ChevronRight aria-hidden className="h-4 w-4 shrink-0 text-moss transition-transform group-hover:translate-x-0.5" />}
    </>
  );
  const row = 'group flex flex-1 items-center gap-2 px-5 py-3.5';
  return (
    <li className="flex flex-1">
      {to ? (
        <Link to={to} className={`${row} transition-colors hover:bg-mist/70`}>
          {body}
        </Link>
      ) : (
        <div className={row}>{body}</div>
      )}
    </li>
  );
};

export const PmsDashboardPage: React.FC = () => {
  const { user } = useAuth();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/pms/dashboard');
      setData(res.data);
      setError('');
    } catch (err) {
      setError(errorMessage(err, "Today's overview could not be loaded."));
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const role = user?.role;
  const pageIfOpen = (path: string) => (canOpen(path, role) ? path : undefined);
  const today = hotelToday();
  const metrics = data?.metrics;
  const desk = data?.receptionist;
  const restaurant = data?.restaurant;
  const deskPage = pageIfOpen('/pms/front-desk');

  return (
    <div className="space-y-5">
      <PageHeader title={`${greeting()}, ${user?.name?.split(' ')[0] || 'team'}`} text={formatDay(today)} />

      {!data ? (
        error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <LoadingCards cards={4} label="Loading today's overview" className="grid gap-4 sm:grid-cols-2" />
        )
      ) : (
        <>
          {error && (
            <p role="alert" className="rounded border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
              {error} You are looking at older information.
            </p>
          )}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            {data.rooms.length > 0 && (
              <HotelBoard rooms={data.rooms} linkTo={deskPage ? (room) => `${deskPage}?room=${encodeURIComponent(room.roomNumber)}` : undefined} />
            )}

            <section className="flex flex-col rounded-md border border-line bg-white">
              <h2 className="border-b border-line px-5 py-3 text-[15px] font-semibold text-ink">Still to do today</h2>
              <ul className="flex flex-1 flex-col divide-y divide-line">
                {desk && (
                  <>
                    <ToDo count={metrics.todayArrivalsCount} label={metrics.todayArrivalsCount === 1 ? 'Guest to check in' : 'Guests to check in'} to={deskPage} />
                    <ToDo count={metrics.todayDeparturesCount} label={metrics.todayDeparturesCount === 1 ? 'Guest to check out' : 'Guests to check out'} to={deskPage} />
                  </>
                )}
                <ToDo
                  count={metrics.dirtyRoomsCount}
                  label={metrics.dirtyRoomsCount === 1 ? 'Room to clean' : 'Rooms to clean'}
                  note={metrics.cleaningRooms > 0 ? `${metrics.cleaningRooms} being cleaned now` : undefined}
                  to={pageIfOpen('/pms/housekeeping')}
                />
                <ToDo
                  count={metrics.openMaintenanceCount}
                  label={metrics.openMaintenanceCount === 1 ? 'Open repair' : 'Open repairs'}
                  note={metrics.maintenanceRooms > 0 ? `${metrics.maintenanceRooms} room${metrics.maintenanceRooms === 1 ? '' : 's'} closed` : undefined}
                  to={pageIfOpen('/pms/maintenance')}
                />
                {restaurant && (
                  <ToDo
                    count={metrics.tablesOccupied}
                    label={metrics.tablesOccupied === 1 ? 'Table in use' : 'Tables in use'}
                    note={`Of ${metrics.totalTables}, with ${metrics.restaurantOrdersTodayCount} order${metrics.restaurantOrdersTodayCount === 1 ? '' : 's'} today`}
                    to={pageIfOpen('/pms/restaurant')}
                  />
                )}
              </ul>
            </section>
          </div>

          {metrics.revenueToday !== undefined && (
            <Section title="Money today" to={pageIfOpen('/pms/reports')} linkText="Reports">
              <div className="grid grid-cols-1 divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-[1fr_1fr_1.4fr]">
                {[
                  ['Sales', metrics.revenueToday, 'Before VAT and service charge'],
                  ['Payments received', metrics.paymentsReceivedToday, 'VAT and service charge included']
                ].map(([label, amount, note]) => (
                  <div key={label} className="px-5 py-4">
                    <p className="text-sm text-ink-soft">{label}</p>
                    <p className="mt-1 text-[26px] font-semibold tabular-nums leading-tight text-ink">
                      <Count value={birr(amount as number)} />
                    </p>
                    <p className="mt-1 text-[13px] text-moss">{note}</p>
                  </div>
                ))}
                <dl className="flex flex-col justify-center gap-2 px-5 py-4 text-sm sm:col-span-2 sm:!border-l-0 sm:border-t lg:col-span-1 lg:!border-l lg:border-t-0">
                  {[
                    ['Rooms', metrics.roomRevenueToday],
                    ['Food and drinks', metrics.restaurantRevenueToday],
                    ['Other services', metrics.otherRevenueToday]
                  ].map(([label, amount]) => (
                    <div key={label} className="flex justify-between gap-4">
                      <dt className="text-ink-soft">{label}</dt>
                      <dd className="font-semibold tabular-nums text-ink">{birr(amount as number)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Section>
          )}

          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
            {desk && (
              <Section title="Arriving today" to={deskPage} linkText="Front desk">
                {desk.arrivals.length === 0 ? (
                  <Nothing>No more guests are due today.</Nothing>
                ) : (
                  <ul className="divide-y divide-line">
                    {desk.arrivals.slice(0, 6).map((booking: any) => (
                      <li key={booking._id} className="flex items-center justify-between gap-3 px-5 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">{guestName(booking.guest)}</p>
                          <p className="truncate text-[13px] text-moss">
                            {booking.assignedRoom ? `Room ${booking.assignedRoom.roomNumber}` : 'No room yet'}, {booking.roomType?.name}, {booking.nights} night
                            {booking.nights === 1 ? '' : 's'}
                          </p>
                        </div>
                        <RowLink to={`/pms/front-desk?checkin=${booking._id}`}>Check in</RowLink>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            {desk && (
              <Section title="Leaving today" to={deskPage} linkText="Front desk">
                {desk.departures.length === 0 ? (
                  <Nothing>Nobody else leaves today.</Nothing>
                ) : (
                  <ul className="divide-y divide-line">
                    {desk.departures.slice(0, 6).map((booking: any) => (
                      <li key={booking._id} className="flex items-center justify-between gap-3 px-5 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">{guestName(booking.guest)}</p>
                          <p className="text-[13px] text-moss">Room {booking.assignedRoom?.roomNumber}</p>
                          {toDay(booking.checkOutDate) < today && (
                            <p className="text-[13px] font-semibold text-rose-700">Should have left {formatShortDay(booking.checkOutDate)}</p>
                          )}
                        </div>
                        {booking.stay && <RowLink to={`/pms/front-desk?checkout=${booking.stay._id}`}>Check out</RowLink>}
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            {pageIfOpen('/pms/housekeeping') && (
              <Section title="Cleaning to do" to="/pms/housekeeping" linkText="Housekeeping">
                {data.housekeeping.tasks.length === 0 ? (
                  <Nothing>Every room is clean.</Nothing>
                ) : (
                  <ul className="divide-y divide-line">
                    {data.housekeeping.tasks.slice(0, 6).map((task: any) => (
                      <li key={task._id} className="flex items-center justify-between gap-3 px-5 py-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-ink">Room {task.room?.roomNumber}</p>
                          <p className="truncate text-[13px] text-moss">
                            {readable(task.taskType)}, {task.assignedStaff?.name || 'nobody assigned'}
                          </p>
                        </div>
                        <StatusBadge status={task.stage} />
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            {restaurant && (
              <Section title="Latest restaurant orders" to="/pms/restaurant" linkText="Restaurant">
                {restaurant.todayOrders.length === 0 ? (
                  <Nothing>No orders yet today.</Nothing>
                ) : (
                  <ul className="divide-y divide-line">
                    {restaurant.todayOrders.slice(0, 6).map((order: any) => (
                      <li key={order._id} className="flex items-center justify-between gap-3 px-5 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">
                            {order.room ? `Room ${order.room.roomNumber}` : order.table ? `Table ${order.table.tableNumber}` : 'Takeaway'}
                          </p>
                          <p className="text-[13px] text-moss">
                            {birr(order.total)}, {formatDateTime(order.createdAt)}
                          </p>
                        </div>
                        <StatusBadge status={order.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            {data.manager && (
              <Section title="Latest staff activity" to="/pms/audit-logs">
                {data.manager.recentAuditLogs.length === 0 ? (
                  <Nothing>No activity yet.</Nothing>
                ) : (
                  <ul className="divide-y divide-line">
                    {data.manager.recentAuditLogs.slice(0, 5).map((log: any) => (
                      <li key={log._id} className="px-5 py-3">
                        <p className="line-clamp-2 text-sm text-ink">{log.details}</p>
                        <p className="text-[13px] text-moss">
                          {log.userName}, {formatDateTime(log.createdAt)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            )}

            {role === 'ACCOUNTANT' && (
              <Section title="Bills" to="/pms/billing" linkText="Open bills">
                <p className="flex items-center gap-3 px-5 py-6 text-sm text-ink-soft">
                  <Banknote className="h-5 w-5 text-moss" />
                  See unpaid bills, record payments and print invoices.
                </p>
              </Section>
            )}
          </div>
        </>
      )}
    </div>
  );
};
