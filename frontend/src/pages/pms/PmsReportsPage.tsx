import React, { useCallback, useEffect, useState } from 'react';
import { BedDouble, Download, TrendingUp, Wallet, Percent } from 'lucide-react';
import { StatCard } from '../../components/common/StatCard';
import { SalesChart } from '../../components/pms/SalesChart';
import { Button, FilterTabs, PageHeader } from '../../components/common/Form';
import { ErrorState, LoadingCards } from '../../components/common/PageStates';
import { formatDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { readable } from '../../lib/labels';
import { birr } from '../../lib/money';
import api from '../../api/client';

const RANGES = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'this_month', label: 'This month' }
];

/** Rows with a bar showing each one's share of the whole. */
const Shares: React.FC<{ title: string; empty: string; rows: { label: string; detail?: string; value: number; text: string }[] }> = ({
  title,
  empty,
  rows
}) => {
  const whole = rows.reduce((total, row) => total + row.value, 0);
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
      <h2 className="text-sm font-bold text-slate-900">{title}</h2>
      {whole === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="mt-4 space-y-4">
          {rows.map((row, index) => (
            <li key={row.label}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-700">
                  {row.label}
                  {row.detail && <span className="ml-1.5 text-xs text-slate-500">{row.detail}</span>}
                </span>
                <span className="shrink-0 font-semibold tabular-nums text-slate-900">{row.text}</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="grow-x h-full rounded-full bg-navy-600" style={{ width: `${(row.value / whole) * 100}%`, animationDelay: `${index * 70}ms` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

export const PmsReportsPage: React.FC = () => {
  const [range, setRange] = useState('30d');
  const [report, setReport] = useState<any>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    setReport(null);
    try {
      setReport((await api.get('/pms/reports', { params: { range } })).data);
    } catch (err) {
      setError(errorMessage(err, 'The report could not be loaded.'));
    }
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  const data = report?.data;
  const summary = data?.summary;

  const download = () => {
    const rows = [
      ['Date', 'Rooms occupied', 'Occupancy %', 'Rooms (ETB)', 'Food and drinks (ETB)', 'Other (ETB)', 'Total (ETB)'],
      ...data.dailyMetrics.map((day: any) => [
        day.date,
        day.roomsOccupied,
        day.occupancyRate,
        day.roomRevenue,
        day.fbRevenue,
        day.otherRevenue,
        day.totalRevenue
      ])
    ];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([rows.map((row) => row.join(',')).join('\n')], { type: 'text/csv' }));
    link.download = `hotel-report-${data.dailyMetrics[0].date}-to-${data.dailyMetrics[data.dailyMetrics.length - 1].date}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Reports" text={report ? `${formatDay(report.from)} to ${formatDay(report.to)}` : 'Sales and room use'}>
        <Button variant="secondary" icon={Download} disabled={!data} onClick={download}>
          Download for Excel
        </Button>
      </PageHeader>
      <FilterTabs label="Period" value={range} onChange={setRange} options={RANGES} />

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <LoadingCards cards={4} label="Loading the report" className="grid grid-cols-2 gap-4 lg:grid-cols-4" />
      ) : (
        <>
          <div className="deal grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <StatCard title="Sales" value={birr(summary.totalRevenue)} subtext="Before VAT, service charge and discounts" icon={TrendingUp} />
            <StatCard title="Payments received" value={birr(summary.paymentsReceived)} subtext={summary.refundsGiven > 0 ? `After ${birr(summary.refundsGiven)} in refunds` : 'VAT and service charge included'} icon={Wallet} />
            <StatCard
              title="Occupancy"
              value={`${summary.occupancyRate}%`}
              subtext={`${summary.roomNightsSold} room night${summary.roomNightsSold === 1 ? '' : 's'} sold`}
              icon={Percent}
            />
            <StatCard
              title="Average price a night (ADR)"
              value={birr(summary.adr)}
              subtext={`Per room in the hotel (RevPAR): ${birr(summary.revPar)}`}
              icon={BedDouble}
            />
          </div>

          <SalesChart days={data.dailyMetrics} totalRooms={report.totalRooms} />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Shares
              title="Sales by department"
              empty="No sales in this period."
              rows={[
                { label: 'Rooms', value: summary.roomRevenue, text: birr(summary.roomRevenue) },
                { label: 'Food and drinks', value: summary.fbRevenue, text: birr(summary.fbRevenue) },
                { label: 'Other services', value: summary.otherRevenue, text: birr(summary.otherRevenue) }
              ]}
            />
            <Shares
              title="Payments by method"
              empty="No payments in this period."
              rows={data.paymentMethods.map((row: any) => ({ label: readable(row.method), value: row.amount, text: birr(row.amount) }))}
            />
            <Shares
              title="Sales by room type"
              empty="No rooms sold in this period."
              rows={data.roomTypePerformance.map((row: any) => ({
                label: row.name,
                detail: `${row.roomsSold} night${row.roomsSold === 1 ? '' : 's'}`,
                value: row.revenue,
                text: birr(row.revenue)
              }))}
            />
            <Shares
              title="Where bookings came from"
              empty="No arrivals in this period."
              rows={data.sourceDistribution.map((row: any) => ({
                label: row.source,
                detail: `${row.percentage}%`,
                value: row.count,
                text: `${row.count} booking${row.count === 1 ? '' : 's'}`
              }))}
            />
          </div>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <h2 className="border-b border-slate-100 px-5 py-3.5 text-sm font-bold text-slate-900">Day by day</h2>
            <div className="max-h-[60vh] overflow-auto">
              <table className="w-full min-w-[680px] text-right text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-semibold">Date</th>
                    <th className="px-4 py-2.5 font-semibold">Rooms occupied</th>
                    <th className="px-4 py-2.5 font-semibold">Rooms</th>
                    <th className="px-4 py-2.5 font-semibold">Food and drinks</th>
                    <th className="px-4 py-2.5 font-semibold">Other</th>
                    <th className="px-4 py-2.5 font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums text-slate-700">
                  {[...data.dailyMetrics].reverse().map((day: any) => (
                    <tr key={day.date}>
                      <td className="whitespace-nowrap px-4 py-2.5 text-left text-slate-900">{formatDay(day.date)}</td>
                      <td className="px-4 py-2.5">
                        {day.roomsOccupied} of {report.totalRooms} ({day.occupancyRate}%)
                      </td>
                      <td className="px-4 py-2.5">{birr(day.roomRevenue)}</td>
                      <td className="px-4 py-2.5">{birr(day.fbRevenue)}</td>
                      <td className="px-4 py-2.5">{birr(day.otherRevenue)}</td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{birr(day.totalRevenue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
