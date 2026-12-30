import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Banknote,
  BedDouble,
  LogIn,
  LogOut,
  Sparkles,
  TrendingUp,
  UtensilsCrossed,
  Wallet,
  Wrench
} from 'lucide-react';
import { StatCard } from '../../components/common/StatCard';
import { StatusBadge } from '../../components/common/StatusBadge';
import { PageHeader } from '../../components/common/Form';
import { ErrorState, LoadingCards } from '../../components/common/PageStates';
import { useAuth } from '../../context/AuthContext';
import { canOpen } from '../../lib/access';
import { formatDateTime, formatDay, formatShortDay, hotelToday, toDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { guestName, readable } from '../../lib/labels';
import { birr } from '../../lib/money';
import { Count } from '../../lib/motion';
import api from '../../api/client';

const REFRESH_MS = 30_000;

const Section: React.FC<{ title: string; to?: string; linkText?: string; className?: string; children: React.ReactNode }> = ({
  title,
  to,
  linkText = 'See all',
  className = '',
  children
}) => (
  <section className={`rounded-2xl border border-slate-200 bg-white shadow-xs ${className}`}>
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
      <h2 className="text-sm font-bold text-slate-900">{title}</h2>
      {to && (
        <Link to={to} className="text-xs font-semibold text-gold-dark hover:underline">
          {linkText}
        </Link>
      )}
    </div>
    {children}
  </section>
);

const Nothing: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="px-5 py-8 text-center text-sm text-slate-500">{children}</p>
);

const RowLink: React.FC<{ to: string; children: React.ReactNode }> = ({ to, children }) => (
  <Link
    to={to}
    className="shrink-0 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
  >
    {children}
  </Link>
);

/** How the rooms are used right now, as one bar with its legend. */
const RoomBar: React.FC<{ metrics: any }> = ({ metrics }) => {
  const parts = [
    { label: 'Occupied', count: metrics.occupiedRooms, color: 'bg-blue-600' },
    { label: 'Reserved', count: metrics.reservedRooms, color: 'bg-amber-500' },
    { label: 'Free and clean', count: metrics.availableRooms, color: 'bg-emerald-500' },
    { label: 'Cleaning or dirty', count: metrics.cleaningRooms + metrics.emptyDirtyRooms, color: 'bg-orange-400' },
    { label: 'Out of use', count: metrics.maintenanceRooms, color: 'bg-slate-400' }
  ];
  return (
    <div className="p-5">
      <div className="grow-x flex h-3 gap-0.5 overflow-hidden rounded-full bg-slate-100">
        {parts
          .filter((part) => part.count > 0)
          .map((part) => (
            <div key={part.label} className={`${part.color} transition-[flex-grow] duration-700 ease-out`} style={{ flexGrow: part.count }} />
          ))}
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-5">
        {parts.map((part) => (
          <div key={part.label}>
            <dt className="flex items-center gap-1.5 text-xs text-slate-500">
              <span className={`h-2 w-2 shrink-0 rounded-full ${part.color}`} />
              {part.label}
            </dt>
            <dd className="text-lg font-bold tabular-nums text-slate-900">
              <Count value={part.count} />
            </dd>
          </div>
        ))}
      </dl>
    </div>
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
  const opens = (path: string) => canOpen(path, role);
  const today = hotelToday();
  const metrics = data?.metrics;
  const desk = data?.receptionist;
  const restaurant = data?.restaurant;

  return (
    <div className="space-y-5">
      <PageHeader title={`Welcome, ${user?.name?.split(' ')[0] || 'team'}`} text={formatDay(today)} />

      {!data ? (
        error ? (
          <ErrorState message={error} onRetry={load} />
        ) : (
          <LoadingCards cards={4} label="Loading today's overview" className="grid grid-cols-2 gap-4 lg:grid-cols-4" />
        )
      ) : (
        <>
          {error && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
              {error} You are looking at older information.
            </p>
          )}

          <div className="deal grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard
              title="Rooms occupied"
              value={`${metrics.occupancyRate}%`}
              subtext={`${metrics.occupiedRooms} of ${metrics.totalRooms} rooms`}
              icon={BedDouble}
            />
            {desk && (
              <>
                <StatCard title="Still to arrive today" value={metrics.todayArrivalsCount} icon={LogIn} />
                <StatCard title="Still to leave today" value={metrics.todayDeparturesCount} icon={LogOut} />
              </>
            )}
            {metrics.revenueToday !== undefined && (
              <>
                <StatCard
                  title="Sales today"
                  value={birr(metrics.revenueToday)}
                  subtext="Before VAT and service charge"
                  icon={TrendingUp}
                />
                <StatCard title="Payments received today" value={birr(metrics.paymentsReceivedToday)} icon={Wallet} />
              </>
            )}
            {restaurant && (
              <StatCard
                title="Restaurant orders today"
                value={metrics.restaurantOrdersTodayCount}
                subtext={`${metrics.tablesOccupied} of ${metrics.totalTables} tables in use`}
                icon={UtensilsCrossed}
              />
            )}
            {opens('/pms/housekeeping') && (
              <StatCard
                title="Rooms to clean"
                value={metrics.dirtyRoomsCount}
                subtext={`${metrics.cleaningRooms} being cleaned now`}
                icon={Sparkles}
              />
            )}
            {opens('/pms/maintenance') && <StatCard title="Open repairs" value={metrics.openMaintenanceCount} icon={Wrench} />}
          </div>

          <Section title="Rooms right now" to={opens('/pms/front-desk') ? '/pms/front-desk' : opens('/pms/rooms') ? '/pms/rooms' : undefined} linkText="Open the room board">
            <RoomBar metrics={metrics} />
          </Section>

          {desk && (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              <Section title="Arriving today" to="/pms/front-desk" linkText="Front desk">
                {desk.arrivals.length === 0 ? (
                  <Nothing>No more guests are due today.</Nothing>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {desk.arrivals.slice(0, 6).map((booking: any) => (
                      <li key={booking._id} className="flex items-center justify-between gap-3 px-5 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">{guestName(booking.guest)}</p>
                          <p className="truncate text-xs text-slate-500">
                            {booking.assignedRoom ? `Room ${booking.assignedRoom.roomNumber}` : 'No room yet'},{' '}
                            {booking.roomType?.name}, {booking.nights} night{booking.nights === 1 ? '' : 's'}
                          </p>
                        </div>
                        <RowLink to={`/pms/front-desk?checkin=${booking._id}`}>Check in</RowLink>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>

              <Section title="Leaving today" to="/pms/front-desk" linkText="Front desk">
                {desk.departures.length === 0 ? (
                  <Nothing>Nobody else leaves today.</Nothing>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {desk.departures.slice(0, 6).map((booking: any) => (
                      <li key={booking._id} className="flex items-center justify-between gap-3 px-5 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">{guestName(booking.guest)}</p>
                          <p className="text-xs text-slate-500">Room {booking.assignedRoom?.roomNumber}</p>
                          {toDay(booking.checkOutDate) < today && (
                            <p className="text-xs font-semibold text-rose-700">
                              Should have left {formatShortDay(booking.checkOutDate)}
                            </p>
                          )}
                        </div>
                        {booking.stay && <RowLink to={`/pms/front-desk?checkout=${booking.stay._id}`}>Check out</RowLink>}
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {metrics.revenueToday !== undefined && (
              <Section title="Sales today by department" to="/pms/reports" linkText="Reports">
                <dl className="divide-y divide-slate-100 px-5 text-sm">
                  {[
                    ['Rooms', metrics.roomRevenueToday],
                    ['Food and drinks', metrics.restaurantRevenueToday],
                    ['Other services', metrics.otherRevenueToday]
                  ].map(([label, amount]) => (
                    <div key={label} className="flex justify-between py-3">
                      <dt className="text-slate-600">{label}</dt>
                      <dd className="font-semibold tabular-nums text-slate-900">{birr(amount as number)}</dd>
                    </div>
                  ))}
                </dl>
              </Section>
            )}

            {opens('/pms/housekeeping') && (
              <Section title="Cleaning to do" to="/pms/housekeeping" linkText="Housekeeping">
                {data.housekeeping.tasks.length === 0 ? (
                  <Nothing>Every room is clean.</Nothing>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {data.housekeeping.tasks.slice(0, 6).map((task: any) => (
                      <li key={task._id} className="flex items-center justify-between gap-3 px-5 py-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">Room {task.room?.roomNumber}</p>
                          <p className="truncate text-xs text-slate-500">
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
                  <ul className="divide-y divide-slate-100">
                    {restaurant.todayOrders.slice(0, 6).map((order: any) => (
                      <li key={order._id} className="flex items-center justify-between gap-3 px-5 py-3">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900">
                            {order.room ? `Room ${order.room.roomNumber}` : order.table ? `Table ${order.table.tableNumber}` : 'Takeaway'}
                          </p>
                          <p className="text-xs text-slate-500">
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
                  <ul className="divide-y divide-slate-100">
                    {data.manager.recentAuditLogs.slice(0, 6).map((log: any) => (
                      <li key={log._id} className="px-5 py-3">
                        <p className="line-clamp-2 text-sm text-slate-800">{log.details}</p>
                        <p className="text-xs text-slate-500">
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
                <p className="flex items-center gap-2 px-5 py-6 text-sm text-slate-600">
                  <Banknote className="h-5 w-5 text-slate-400" />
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
