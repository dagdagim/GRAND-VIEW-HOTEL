import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, MoonStar, Printer } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { Button, Field, inputClass, PageHeader } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingRows } from '../../components/common/PageStates';
import { confirmDialog, toast } from '../../components/common/Feedback';
import { BookingDetails } from '../../components/pms/reservations/BookingDetails';
import { ChangeStayModal } from '../../components/pms/reservations/ChangeStayModal';
import { formatDateTime, formatDay, formatShortDay, toDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { guestName, readable } from '../../lib/labels';
import { birr } from '../../lib/money';
import api from '../../api/client';

const Rows: React.FC<{ title: string; rows: [string, React.ReactNode][] }> = ({ title, rows }) => (
  <section>
    <h3 className="mb-2 text-sm font-bold text-slate-900">{title}</h3>
    <dl className="divide-y divide-slate-100 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-3 py-1.5">
          <dt className="text-slate-600">{label}</dt>
          <dd className="shrink-0 text-right font-semibold tabular-nums text-slate-900">{value}</dd>
        </div>
      ))}
    </dl>
  </section>
);

/** The figures of one hotel day. */
const DayFigures: React.FC<{ figures: any }> = ({ figures }) => (
  <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
    <Rows
      title="Rooms and guests"
      rows={[
        ['Rooms sold', `${figures.roomsSold} of ${figures.totalRooms} (${figures.occupancyRate}%)`],
        ['Guests arrived', figures.arrivals],
        ['Guests left', figures.departures],
        ['No-shows', figures.noShows],
        ['Cancelled bookings', figures.cancellations]
      ]}
    />
    {figures.sales && (
      <Rows
        title="Sales before VAT and service charge"
        rows={[
          ['Rooms', birr(figures.sales.rooms)],
          ['Food and drinks', birr(figures.sales.food)],
          ['Other', birr(figures.sales.other)],
          ['Total', birr(figures.sales.total)],
          ['Average price a night', birr(figures.sales.adr)]
        ]}
      />
    )}
    <Rows
      title="Money received, after refunds"
      rows={[
        ...figures.money.map((row: any): [string, React.ReactNode] => [readable(row.method), birr(row.received - row.refunded)]),
        ['Total', birr(figures.moneyTotal)]
      ]}
    />
    <Rows
      title="To check"
      rows={[
        ['Owed by guests in house', birr(figures.owedInHouse)],
        ...figures.shifts.map((shift: any): [string, React.ReactNode] => [
          `Drawer of ${shift.staffName}`,
          shift.difference === 0 ? 'Matches' : `${birr(Math.abs(shift.difference))} ${shift.difference > 0 ? 'over' : 'short'}`
        ]),
        ...figures.cashOutsideShifts.map((row: any): [string, React.ReactNode] => [`Cash without a shift, ${row.staffName}`, birr(row.amount)])
      ]}
    />
  </div>
);

export const PmsNightAuditPage: React.FC = () => {
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [extendId, setExtendId] = useState<string | null>(null);
  const [opened, setOpened] = useState<any>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      setData((await api.get('/pms/night-audit')).data);
    } catch (err) {
      setError(errorMessage(err, 'The night audit could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const next = data?.next;

  const close = async () => {
    const agreed = await confirmDialog({
      title: `Close ${formatDay(next.day)}?`,
      message: 'Its figures are saved for good. A closed day cannot be opened again.',
      confirmLabel: 'Close the day'
    });
    if (!agreed) return;
    setBusy(true);
    try {
      await api.post('/pms/night-audit', { day: toDay(next.day), notes });
      toast.success(`${formatDay(next.day)} is closed.`);
      setNotes('');
      await load();
    } catch (err) {
      toast.error(errorMessage(err, 'The day could not be closed.'));
      load();
    } finally {
      setBusy(false);
    }
  };

  const toSolve = next ? next.missing.length + next.overdue.length : 0;

  return (
    <div className="space-y-5">
      <PageHeader title="Night audit" text="Check the day, solve what is open, then close it" />

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <LoadingRows label="Loading the day" />
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-3">
          <div className="space-y-5 xl:col-span-2">
            <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
                <h2 className="text-lg font-bold text-slate-900">{formatDay(next.day)}</h2>
                <p className="text-sm text-slate-500">
                  {!next.isOver
                    ? 'This day is still going on. You can close it after midnight.'
                    : toSolve > 0
                      ? `${toSolve} thing${toSolve === 1 ? '' : 's'} to solve before you can close this day.`
                      : next.daysWaiting > 1
                        ? `Ready to close. ${next.daysWaiting} days are waiting, and each one is closed on its own.`
                        : 'Ready to close.'}
                </p>
              </div>

              <ul className="divide-y divide-slate-100">
                {next.missing.map((booking: any) => (
                  <li key={booking._id} className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold text-slate-900">{guestName(booking.guest)} {next.isOver ? 'did not arrive' : 'has not arrived yet'}</p>
                      <p className="text-xs text-slate-500">
                        Due {formatShortDay(booking.checkInDate)}, {booking.roomType?.name}
                        {booking.assignedRoom && `, Room ${booking.assignedRoom.roomNumber}`}, {booking.guest?.phone}
                      </p>
                    </div>
                    <Button small variant="secondary" onClick={() => setBookingId(booking._id)} className="shrink-0 self-start sm:self-auto">
                      {next.isOver ? 'No-show or change' : 'See booking'}
                    </Button>
                  </li>
                ))}
                {next.overdue.map((stay: any) => (
                  <li key={stay._id} className="flex flex-col gap-3 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                    <div className="min-w-0 text-sm">
                      <p className="font-semibold text-slate-900">
                        {guestName(stay.guest)} is still in Room {stay.room?.roomNumber}
                      </p>
                      <p className="text-xs text-slate-500">
                        Should have left {formatShortDay(stay.scheduledCheckOut)}, {stay.guest?.phone}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1.5">
                      <Button small variant="secondary" onClick={() => setExtendId(stay.reservation?._id)}>
                        Extend
                      </Button>
                      <Button small onClick={() => navigate(`/pms/front-desk?checkout=${stay._id}`)}>
                        Check out
                      </Button>
                    </div>
                  </li>
                ))}
                {toSolve === 0 && (
                  <li className="flex items-center gap-2 px-5 py-3 text-sm text-emerald-800 sm:px-6">
                    <Check className="h-4 w-4 shrink-0" />
                    Nothing left to solve: no guest is missing and nobody stayed past their departure day.
                  </li>
                )}
                {next.openShifts.map((shift: any) => (
                  <li key={shift._id} className="px-5 py-3 text-sm text-amber-900 sm:px-6">
                    The shift of {shift.staffName} is still open since {formatDateTime(shift.openedAt)}. You can close the day anyway.
                  </li>
                ))}
                {next.unpaidOnline > 0 && (
                  <li className="px-5 py-3 text-sm text-slate-600 sm:px-6">
                    {next.unpaidOnline} online booking{next.unpaidOnline === 1 ? ' was' : 's were'} never paid and will be cancelled when you
                    close the day.
                  </li>
                )}
              </ul>

              {next.isOver && (
                <div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-4 sm:flex-row sm:items-end sm:px-6">
                  <Field label="Note for the next team" className="flex-1">
                    <input value={notes} onChange={(event) => setNotes(event.target.value)} className={inputClass} />
                  </Field>
                  <Button icon={MoonStar} busy={busy} disabled={!next.canClose} onClick={close}>
                    Close the day
                  </Button>
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
              <h2 className="mb-4 font-bold text-slate-900">Figures {next.isOver ? 'of this day' : 'so far'}</h2>
              <DayFigures figures={next.figures} />
            </section>
          </div>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <h2 className="border-b border-slate-100 px-5 py-4 font-bold text-slate-900">Closed days</h2>
            {data.closed.length === 0 ? (
              <EmptyState icon={MoonStar} title="No closed days yet" text="Every day you close is kept here with its figures." />
            ) : (
              <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
                {data.closed.map((audit: any) => (
                  <li key={audit._id}>
                    <button type="button" onClick={() => setOpened(audit)} className="block w-full px-5 py-3 text-left hover:bg-slate-50">
                      <span className="block font-semibold text-slate-900">{formatDay(audit.day)}</span>
                      <span className="text-xs text-slate-500">
                        {audit.figures.roomsSold} rooms sold, closed by {audit.closedByName}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      <BookingDetails id={bookingId} onClose={() => setBookingId(null)} onChanged={load} />
      <ChangeStayModal reservationId={extendId} onClose={() => setExtendId(null)} onDone={load} />
      <Modal isOpen={!!opened} onClose={() => setOpened(null)} title="Closed day" maxWidth="3xl">
        {opened && (
          <div className="space-y-4">
            <div className="no-print flex justify-end">
              <Button icon={Printer} onClick={() => window.print()}>
                Print
              </Button>
            </div>
            <div className="print-area space-y-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
              <div>
                <h2 className="font-serif text-xl font-bold text-slate-900">Night audit, {formatDay(opened.day)}</h2>
                <p className="text-sm text-slate-500">
                  Closed {formatDateTime(opened.closedAt)} by {opened.closedByName}
                </p>
                {opened.notes && <p className="mt-2 text-sm text-slate-700">Note: {opened.notes}</p>}
              </div>
              <DayFigures figures={opened.figures} />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
