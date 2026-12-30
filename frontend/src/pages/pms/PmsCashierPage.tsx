import React, { useCallback, useEffect, useState } from 'react';
import { Printer, Wallet } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { Button, Field, FormActions, inputClass, PageHeader, Pager } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingRows } from '../../components/common/PageStates';
import { toast } from '../../components/common/Feedback';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { readable } from '../../lib/labels';
import { birr } from '../../lib/money';
import api from '../../api/client';

/** "ETB 100 short", "ETB 20 over" or "Matches". */
const describeDifference = (difference = 0): string =>
  difference === 0 ? 'Matches' : `${birr(Math.abs(difference))} ${difference > 0 ? 'over' : 'short'}`;

const differenceColor = (difference = 0): string => (difference === 0 ? 'text-emerald-700' : 'text-rose-700');

/** Money by method, the cash count and every payment of one shift. Used on the page and in print. */
const ShiftReport: React.FC<{ report: any }> = ({ report: { shift, totals, moves, expectedCash } }) => {
  const cash = totals.find((row: any) => row.method === 'CASH');
  const isClosed = shift.status === 'CLOSED';
  return (
    <div className="space-y-5 text-sm">
      <dl className="space-y-1.5 text-slate-600">
        {[
          ['Cash at the start', shift.openingCash],
          ['Cash received', cash?.received || 0],
          ['Cash given back', -(cash?.refunded || 0)]
        ].map(([label, amount]) => (
          <div key={label} className="flex justify-between gap-3">
            <dt>{label}</dt>
            <dd className="tabular-nums">{birr(amount as number)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-3 border-t border-slate-200 pt-2 font-bold text-slate-900">
          <dt>Cash that should be in the drawer</dt>
          <dd className="shrink-0 text-lg tabular-nums">{birr(isClosed ? shift.expectedCash : expectedCash)}</dd>
        </div>
        {isClosed && (
          <>
            <div className="flex justify-between gap-3">
              <dt>Cash counted</dt>
              <dd className="tabular-nums">{birr(shift.countedCash)}</dd>
            </div>
            <div className={`flex justify-between gap-3 font-semibold ${differenceColor(shift.difference)}`}>
              <dt>Difference</dt>
              <dd className="tabular-nums">{describeDifference(shift.difference)}</dd>
            </div>
          </>
        )}
      </dl>
      {shift.notes && (
        <p className="rounded-lg bg-slate-50 p-3 text-slate-700">
          <span className="font-semibold">Note: </span>
          {shift.notes}
        </p>
      )}

      {totals.length > 0 && (
        <section>
          <h3 className="mb-2 font-bold text-slate-900">By payment method</h3>
          <table className="w-full text-left">
            <thead className="border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="py-2 pr-2 font-semibold">Method</th>
                <th className="px-2 py-2 text-right font-semibold">Received</th>
                <th className="py-2 pl-2 text-right font-semibold">Given back</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-900">
              {totals.map((row: any) => (
                <tr key={row.method}>
                  <td className="py-2 pr-2">{readable(row.method)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{birr(row.received)}</td>
                  <td className="py-2 pl-2 text-right tabular-nums">{birr(row.refunded)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section>
        <h3 className="mb-2 font-bold text-slate-900">Payments in this shift</h3>
        {moves.length === 0 ? (
          <p className="rounded-lg bg-slate-50 p-4 text-center text-slate-500">No payments yet. They appear here by themselves.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {moves.map((move: any, index: number) => (
              <li key={index} className="flex items-start justify-between gap-3 px-4 py-2.5">
                <span className="min-w-0">
                  <span className="block font-medium text-slate-900">
                    {move.kind === 'RESTAURANT' ? `Restaurant order ${move.reference}` : `${move.guestName || 'Guest'}, ${move.reference}`}
                  </span>
                  <span className="text-xs text-slate-500">
                    {formatDateTime(move.at)}, {move.kind === 'REFUND' ? 'refund, ' : ''}
                    {readable(move.method).toLowerCase()}
                  </span>
                </span>
                <span className={`shrink-0 font-semibold tabular-nums ${move.amount < 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                  {birr(move.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export const PmsCashierPage: React.FC = () => {
  const { hasRole } = useAuth();
  const [mine, setMine] = useState<any>(undefined);
  const [list, setList] = useState<any>(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [openingCash, setOpeningCash] = useState('');
  const [closing, setClosing] = useState<any>(null);
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [mismatch, setMismatch] = useState('');
  const [opened, setOpened] = useState<any>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const [own, all] = await Promise.all([api.get('/pms/shifts/mine'), api.get('/pms/shifts', { params: { page } })]);
      setMine(own.data.report);
      setList(all.data);
    } catch (err) {
      setError(errorMessage(err, 'The shifts could not be loaded.'));
    }
  }, [page]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (action: () => Promise<any>, failure: string) => {
    setBusy(true);
    try {
      const res = await action();
      toast.success(res.data.message);
      await load();
      return res.data;
    } catch (err: any) {
      if (err.response?.data?.code === 'CASH_DIFFERENT') setMismatch(err.response.data.error);
      else toast.error(errorMessage(err, failure));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const startClosing = (shift: any) => {
    setCounted('');
    setNotes('');
    setMismatch('');
    setClosing(shift);
  };

  const showShift = async (id: string) => {
    try {
      setOpened((await api.get(`/pms/shifts/${id}`)).data.report);
    } catch (err) {
      toast.error(errorMessage(err, 'The shift could not be opened.'));
    }
  };

  const seesAll = hasRole('HOTEL_MANAGER', 'ACCOUNTANT');

  return (
    <div className="space-y-5">
      <PageHeader title="Cashier shift" text="Count the drawer when you start and again when you finish" />

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : mine === undefined ? (
        <LoadingRows label="Loading your shift" />
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
            {mine ? (
              <>
                <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">Your shift is open</h2>
                    <p className="text-sm text-slate-500">Since {formatDateTime(mine.shift.openedAt)}</p>
                  </div>
                  <Button onClick={() => startClosing(mine.shift)}>Count and close</Button>
                </div>
                <ShiftReport report={mine} />
              </>
            ) : (
              <form
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (await run(() => api.post('/pms/shifts', { openingCash }), 'The shift could not be opened.')) setOpeningCash('');
                }}
                className="space-y-4"
              >
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Start your shift</h2>
                  <p className="text-sm text-slate-500">
                    From now on, the payments and refunds you record are counted for you.
                  </p>
                </div>
                <Field label="Cash in the drawer now (ETB)" required hint="Count it first. Enter 0 if the drawer is empty.">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={openingCash}
                    onChange={(event) => setOpeningCash(event.target.value)}
                    className={inputClass}
                  />
                </Field>
                <Button type="submit" busy={busy}>
                  Start shift
                </Button>
              </form>
            )}
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <h2 className="border-b border-slate-100 px-5 py-4 font-bold text-slate-900">{seesAll ? 'Shifts of all staff' : 'Your shifts'}</h2>
            {list.shifts.length === 0 ? (
              <EmptyState icon={Wallet} title="No shifts yet" text="Finished shifts are kept here with their count." />
            ) : (
              <>
                <ul className="divide-y divide-slate-100">
                  {list.shifts.map((shift: any) => (
                    <li key={shift._id}>
                      <button
                        type="button"
                        onClick={() => showShift(shift._id)}
                        className="flex w-full items-start justify-between gap-3 px-5 py-3 text-left hover:bg-slate-50"
                      >
                        <span className="min-w-0">
                          <span className="block font-semibold text-slate-900">{shift.staffName}</span>
                          <span className="text-xs text-slate-500">
                            {formatDateTime(shift.openedAt)} {shift.closedAt ? `to ${formatDateTime(shift.closedAt)}` : 'until now'}
                          </span>
                        </span>
                        <span
                          className={`shrink-0 text-sm font-semibold ${shift.status === 'OPEN' ? 'text-slate-600' : differenceColor(shift.difference)}`}
                        >
                          {shift.status === 'OPEN' ? 'Open' : describeDifference(shift.difference)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <Pager page={list.page} pages={list.pages} total={list.total} onPage={setPage} />
              </>
            )}
          </section>
        </div>
      )}

      <Modal
        isOpen={!!closing}
        onClose={() => setClosing(null)}
        title="Count and close the shift"
        subtitle={closing ? `${closing.staffName}, since ${formatDateTime(closing.openedAt)}` : undefined}
      >
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            setMismatch('');
            const done = await run(
              () => api.post(`/pms/shifts/${closing._id}/close`, { countedCash: counted, notes }),
              'The shift could not be closed.'
            );
            if (done) {
              setClosing(null);
              setOpened(done.report);
            }
          }}
          className="space-y-4"
        >
          <Field label="Cash in the drawer now (ETB)" required hint="Count all notes and coins, with the cash you started with.">
            <input
              type="number"
              min={0}
              step="0.01"
              required
              autoFocus
              value={counted}
              onChange={(event) => setCounted(event.target.value)}
              className={inputClass}
            />
          </Field>
          {mismatch && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {mismatch}
            </p>
          )}
          <Field label="Note" required={!!mismatch} hint={mismatch ? undefined : 'Only needed when the cash does not match'}>
            <input required={!!mismatch} value={notes} onChange={(event) => setNotes(event.target.value)} className={inputClass} />
          </Field>
          <FormActions onCancel={() => setClosing(null)} submitLabel="Close shift" busy={busy} />
        </form>
      </Modal>

      <Modal isOpen={!!opened} onClose={() => setOpened(null)} title="Shift report" maxWidth="2xl">
        {opened && (
          <div className="space-y-4">
            <div className="no-print flex flex-wrap justify-end gap-2">
              {opened.shift.status === 'OPEN' && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    startClosing(opened.shift);
                    setOpened(null);
                  }}
                >
                  Count and close
                </Button>
              )}
              <Button icon={Printer} onClick={() => window.print()}>
                Print
              </Button>
            </div>
            <div className="print-area space-y-5 rounded-xl border border-slate-200 bg-white p-5">
              <div>
                <h2 className="font-serif text-xl font-bold text-slate-900">Shift of {opened.shift.staffName}</h2>
                <p className="text-sm text-slate-500">
                  {formatDateTime(opened.shift.openedAt)}{' '}
                  {opened.shift.closedAt ? `to ${formatDateTime(opened.shift.closedAt)}, closed by ${opened.shift.closedByName}` : 'until now, still open'}
                </p>
              </div>
              <ShiftReport report={opened} />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
