import React, { useCallback, useEffect, useState } from 'react';
import { CreditCard, Percent, Plus, Printer, Receipt, Search } from 'lucide-react';
import { StatusBadge } from '../../components/common/StatusBadge';
import { Modal } from '../../components/common/Modal';
import { Button, Field, FilterTabs, FormActions, inputClass, PageHeader, Pager } from '../../components/common/Form';
import { EmptyState, ErrorState, LoadingRows } from '../../components/common/PageStates';
import { toast } from '../../components/common/Feedback';
import { useAuth } from '../../context/AuthContext';
import { formatDateTime, formatDay, formatShortDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { guestName, readable } from '../../lib/labels';
import { birr, DESK_PAYMENT_METHODS } from '../../lib/money';
import api from '../../api/client';

const CHARGES = [
  { value: 'MINIBAR', label: 'Minibar' },
  { value: 'LAUNDRY', label: 'Laundry' },
  { value: 'SPA', label: 'Spa' },
  { value: 'TRANSPORT', label: 'Transport' },
  { value: 'ROOM_SERVICE', label: 'Room service' },
  { value: 'OTHER', label: 'Other' }
];

type Action = 'charge' | 'payment' | 'discount' | null;

/** Subtotal, taxes, payments and what is left, for the bill and the invoice. */
const Totals: React.FC<{ bill: any }> = ({ bill }) => (
  <dl className="space-y-1.5 text-sm text-slate-600">
    {[
      ['Subtotal', bill.subtotal],
      ['VAT', bill.taxTotal],
      ['Service charge', bill.serviceChargeTotal],
      ['Discount', -(bill.discountTotal || 0)]
    ]
      .filter(([label, value]) => value || label === 'Subtotal')
      .map(([label, value]) => (
        <div key={label} className="flex justify-between">
          <dt>{label}</dt>
          <dd className="tabular-nums">{birr(value as number)}</dd>
        </div>
      ))}
    <div className="flex justify-between border-t border-slate-200 pt-2 font-semibold text-slate-900">
      <dt>Total</dt>
      <dd className="tabular-nums">{birr(bill.grandTotal)}</dd>
    </div>
    <div className="flex justify-between">
      <dt>Paid</dt>
      <dd className="tabular-nums">{birr(bill.paidTotal)}</dd>
    </div>
    <div className="flex items-baseline justify-between border-t border-slate-200 pt-2 font-bold text-slate-900">
      <dt>{bill.balance < 0 ? 'To give back to the guest' : 'Left to pay'}</dt>
      <dd className="text-lg tabular-nums">{birr(Math.abs(bill.balance || 0))}</dd>
    </div>
  </dl>
);

const Invoice: React.FC<{ invoice: any | null; onClose: () => void }> = ({ invoice, onClose }) => (
  <Modal isOpen={!!invoice} onClose={onClose} title="Invoice" maxWidth="3xl">
    {invoice && (
      <div className="space-y-4">
        <div className="no-print flex justify-end">
          <Button icon={Printer} onClick={() => window.print()}>
            Print
          </Button>
        </div>
        <div className="print-area space-y-6 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-900 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5">
            <div>
              <h2 className="font-serif text-2xl font-bold">{invoice.hotel?.hotelName}</h2>
              <p className="mt-1 text-xs text-slate-600">{invoice.hotel?.legalName}</p>
              <p className="text-xs text-slate-600">
                {[invoice.hotel?.address?.street, invoice.hotel?.address?.city].filter(Boolean).join(', ')}
              </p>
              <p className="text-xs text-slate-600">{invoice.hotel?.contact?.phone}</p>
              <p className="text-xs text-slate-600">TIN: 0048192841, VAT Reg: ET-9920194</p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-slate-500">Tax invoice</p>
              <p className="text-lg font-bold">{invoice.invoiceNumber}</p>
              <p className="text-xs text-slate-600">{formatDay(invoice.invoiceDate)}</p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs text-slate-500">Guest</p>
              <p className="font-semibold">{guestName(invoice.guest)}</p>
              {!invoice.guest?.email?.endsWith('@hotel.guest') && <p className="text-slate-600">{invoice.guest?.email}</p>}
              <p className="text-slate-600">{invoice.guest?.phone}</p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-slate-500">Stay</p>
              <p className="font-semibold">{invoice.room ? `Room ${invoice.room.roomNumber}` : invoice.reservation?.roomType?.name}</p>
              <p className="text-slate-600">
                {formatShortDay(invoice.reservation?.checkInDate)} to {formatDay(invoice.reservation?.checkOutDate)}
              </p>
              <p className="text-slate-600">Booking #{invoice.reservation?.bookingNumber}</p>
            </div>
          </div>

          <table className="w-full text-left">
            <thead className="border-b border-slate-300 text-xs text-slate-500">
              <tr>
                <th className="py-2 pr-2 font-semibold">Description</th>
                <th className="px-2 py-2 text-right font-semibold">Qty</th>
                <th className="px-2 py-2 text-right font-semibold">Price</th>
                <th className="py-2 pl-2 text-right font-semibold">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoice.items?.map((item: any, index: number) => (
                <tr key={item._id || index}>
                  <td className="py-2 pr-2">{item.description}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{item.quantity}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{birr(item.unitPrice)}</td>
                  <td className="whitespace-nowrap py-2 pl-2 text-right tabular-nums">{birr(item.subtotal)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="sm:ml-auto sm:max-w-xs">
            <Totals bill={invoice.totals} />
          </div>
        </div>
      </div>
    )}
  </Modal>
);

export const PmsBillingPage: React.FC = () => {
  const { hasRole } = useAuth();
  const [list, setList] = useState<any>(null);
  const [listError, setListError] = useState('');
  const [status, setStatus] = useState('IN_HOUSE');
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [openId, setOpenId] = useState('');
  const [bill, setBill] = useState<any>(null);
  const [billError, setBillError] = useState('');
  const [action, setAction] = useState<Action>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [invoice, setInvoice] = useState<any>(null);

  const loadList = useCallback(async () => {
    setListError('');
    try {
      setList((await api.get('/pms/folios', { params: { status, search: search || undefined, page } })).data);
    } catch (err) {
      setListError(errorMessage(err, 'The bills could not be loaded.'));
    }
  }, [status, search, page]);

  const loadBill = useCallback(async () => {
    if (!openId) return;
    setBillError('');
    try {
      setBill((await api.get(`/pms/folios/${openId}`)).data.folio);
    } catch (err) {
      setBillError(errorMessage(err, 'The bill could not be opened.'));
    }
  }, [openId]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    setBill(null);
    loadBill();
  }, [loadBill]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [typed]);

  const openForm = (next: Action) => {
    setForm({
      category: 'MINIBAR',
      quantity: '1',
      paymentMethod: 'CASH',
      amount: String(Math.max(0, bill.balance)),
      discountAmount: String(bill.discountTotal || '')
    });
    setAction(next);
  };
  const field = (key: string) => ({
    value: form[key] || '',
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setForm((current) => ({ ...current, [key]: event.target.value })),
    className: inputClass
  });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const requests = {
      charge: ['charges', { category: form.category, description: form.description, quantity: Number(form.quantity), unitPrice: Number(form.unitPrice) }],
      payment: ['payments', { amount: Number(form.amount), paymentMethod: form.paymentMethod, notes: form.notes }],
      discount: ['discount', { discountAmount: Number(form.discountAmount), reason: form.reason }]
    } as const;
    const [path, body] = requests[action!];
    setBusy(true);
    try {
      const res = await api.post(`/pms/folios/${openId}/${path}`, body);
      toast.success(res.data.message);
      setAction(null);
      await Promise.all([loadBill(), loadList()]);
    } catch (err) {
      toast.error(errorMessage(err, 'The bill could not be changed.'));
    } finally {
      setBusy(false);
    }
  };

  const showInvoice = async () => {
    setBusy(true);
    try {
      setInvoice((await api.get(`/pms/folios/${openId}/invoice`)).data);
    } catch (err) {
      toast.error(errorMessage(err, 'The invoice could not be opened.'));
    } finally {
      setBusy(false);
    }
  };

  const finished = bill && (bill.status === 'CLOSED' || bill.reservation?.status === 'CHECKED_OUT');

  return (
    <div className="space-y-5">
      <PageHeader title="Billing" text="Charges, payments and invoices of every stay" />

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* On phones the list makes way for the open bill */}
        <div className={`space-y-3 lg:col-span-5 xl:col-span-4 ${openId ? 'hidden lg:block' : ''}`}>
          <FilterTabs
            label="Bill status"
            value={status}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={[
              { value: 'IN_HOUSE', label: 'In house' },
              { value: 'UNPAID', label: 'Unpaid' },
              { value: 'SETTLED', label: 'Paid' },
              { value: 'ALL', label: 'All' }
            ]}
          />
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              aria-label="Search bills"
              placeholder="Guest, room or booking number"
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              className={`${inputClass} pl-9`}
            />
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            {listError ? (
              <ErrorState message={listError} onRetry={loadList} />
            ) : !list ? (
              <LoadingRows label="Loading bills" />
            ) : list.folios.length === 0 ? (
              <EmptyState icon={Receipt} title="No bills found" text="Try another filter or search." />
            ) : (
              <>
                <ul className="divide-y divide-slate-100 lg:max-h-[65vh] lg:overflow-y-auto">
                  {list.folios.map((folio: any) => (
                    <li key={folio._id}>
                      <button
                        type="button"
                        aria-current={openId === folio._id}
                        onClick={() => setOpenId(folio._id)}
                        className={`block w-full px-4 py-3 text-left ${openId === folio._id ? 'bg-gold-50' : 'hover:bg-slate-50'}`}
                      >
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-slate-900">{guestName(folio.guest)}</span>
                          <span className={`shrink-0 text-sm font-semibold tabular-nums ${folio.balance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                            {folio.balance > 0 ? birr(folio.balance) : folio.status === 'CLOSED' ? 'Cancelled' : 'Paid'}
                          </span>
                        </span>
                        <span className="block text-xs text-slate-500">
                          {folio.room ? `Room ${folio.room.roomNumber}` : 'No room'}, #{folio.reservation?.bookingNumber},{' '}
                          {readable(folio.reservation?.status)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <Pager page={list.page} pages={list.pages} total={list.total} onPage={setPage} />
              </>
            )}
          </div>
        </div>

        <div className={`rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-7 xl:col-span-8 ${openId ? '' : 'hidden lg:block'}`}>
          {!openId ? (
            <EmptyState icon={Receipt} title="Choose a bill" text="Its charges and payments appear here." />
          ) : billError ? (
            <ErrorState message={billError} onRetry={loadBill} />
          ) : !bill ? (
            <LoadingRows label="Loading the bill" />
          ) : (
            <div className="space-y-6 p-4 sm:p-6">
              <button type="button" onClick={() => setOpenId('')} className="text-sm font-semibold text-gold-dark lg:hidden">
                Back to all bills
              </button>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">{guestName(bill.guest)}</h2>
                  <p className="text-sm text-slate-500">
                    {bill.room && `Room ${bill.room.roomNumber}, `}
                    {formatShortDay(bill.reservation?.checkInDate)} to {formatDay(bill.reservation?.checkOutDate)}
                  </p>
                  <p className="text-xs text-slate-500">
                    Bill {bill.folioNumber}, booking #{bill.reservation?.bookingNumber}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!finished && (
                    <Button small variant="secondary" icon={Plus} onClick={() => openForm('charge')}>
                      Add charge
                    </Button>
                  )}
                  {!finished && hasRole('HOTEL_MANAGER', 'ACCOUNTANT') && (
                    <Button small variant="secondary" icon={Percent} onClick={() => openForm('discount')}>
                      Discount
                    </Button>
                  )}
                  <Button small variant="secondary" icon={Printer} busy={busy && !action} onClick={showInvoice}>
                    Invoice
                  </Button>
                  {bill.status !== 'CLOSED' && bill.balance > 0 && (
                    <Button small variant="success" icon={CreditCard} onClick={() => openForm('payment')}>
                      Take payment
                    </Button>
                  )}
                </div>
              </div>

              <section>
                <h3 className="mb-2 text-sm font-bold text-slate-900">Charges</h3>
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {bill.items.map((item: any, index: number) => (
                    <li key={item._id || index} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
                      <span className="min-w-0">
                        <span className="block font-medium text-slate-900">{item.description}</span>
                        <span className="text-xs text-slate-500">
                          {formatDateTime(item.date)}, {readable(item.category)}
                          {item.quantity > 1 && `, ${item.quantity} x ${birr(item.unitPrice)}`}
                        </span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-slate-900">{birr(item.subtotal)}</span>
                    </li>
                  ))}
                </ul>
              </section>

              {bill.payments?.length > 0 && (
                <section>
                  <h3 className="mb-2 text-sm font-bold text-slate-900">Payments</h3>
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {bill.payments.map((payment: any) => (
                      <li key={payment._id} className="flex items-start justify-between gap-3 px-4 py-2.5 text-sm">
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2 font-medium text-slate-900">
                            {readable(payment.paymentMethod)}
                            {payment.status !== 'PAID' && <StatusBadge status={payment.status} />}
                          </span>
                          <span className="break-all text-xs text-slate-500">
                            {formatDateTime(payment.paidAt || payment.createdAt)}, {payment.transactionId}
                            {payment.notes && `, ${payment.notes}`}
                          </span>
                        </span>
                        <span className={`shrink-0 font-semibold tabular-nums ${payment.status === 'PAID' ? 'text-emerald-700' : 'text-slate-400'}`}>
                          {birr(payment.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <div className="rounded-xl bg-slate-50 p-4">
                <Totals bill={bill} />
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal
        isOpen={!!action}
        onClose={() => setAction(null)}
        title={action === 'charge' ? 'Add charge' : action === 'payment' ? 'Take payment' : 'Discount'}
        subtitle={bill ? guestName(bill.guest) : undefined}
      >
        <form onSubmit={submit} className="space-y-4">
          {action === 'charge' && (
            <>
              <Field label="Kind of charge">
                <select {...field('category')}>
                  {CHARGES.map((charge) => (
                    <option key={charge.value} value={charge.value}>
                      {charge.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Description" required>
                <input required placeholder="2 bottles of water" {...field('description')} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Quantity" required>
                  <input type="number" min={1} required {...field('quantity')} />
                </Field>
                <Field label="Price of one (ETB)" required hint="VAT and service charge are added">
                  <input type="number" min={0.01} step="0.01" required {...field('unitPrice')} />
                </Field>
              </div>
            </>
          )}
          {action === 'payment' && (
            <>
              <Field label="Amount (ETB)" required hint={`Left to pay: ${birr(bill?.balance)}`}>
                <input type="number" min={0.01} step="0.01" max={bill?.balance} required {...field('amount')} />
              </Field>
              <Field label="Paid with">
                <select {...field('paymentMethod')}>
                  {DESK_PAYMENT_METHODS.map((method) => (
                    <option key={method.value} value={method.value}>
                      {method.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Note" hint="For example the bank slip number">
                <input {...field('notes')} />
              </Field>
            </>
          )}
          {action === 'discount' && (
            <>
              <Field label="Discount on the total (ETB)" required hint="This replaces any earlier discount. Enter 0 to remove it.">
                <input type="number" min={0} step="0.01" required {...field('discountAmount')} />
              </Field>
              <Field label="Reason" required>
                <input required {...field('reason')} />
              </Field>
            </>
          )}
          <FormActions
            onCancel={() => setAction(null)}
            busy={busy}
            submitLabel={action === 'charge' ? 'Add to bill' : action === 'payment' ? 'Save payment' : 'Save discount'}
          />
        </form>
      </Modal>

      <Invoice invoice={invoice} onClose={() => setInvoice(null)} />
    </div>
  );
};
