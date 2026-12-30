import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, CreditCard, Printer, RefreshCw, XCircle } from 'lucide-react';
import api from '../../api/client';
import { ErrorState, LoadingRows } from '../../components/common/PageStates';
import { toast } from '../../components/common/Feedback';
import { formatDay } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { telHref, useHotelInfo } from '../../lib/hotel';
import { readable } from '../../lib/labels';
import { birr } from '../../lib/money';

const PAYMENT_TEXT: Record<string, string> = {
  PENDING: 'Not paid yet',
  PARTIAL: 'Part paid',
  PAID: 'Paid',
  FAILED: 'Payment failed',
  REFUNDED: 'Refunded'
};

const button =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold transition-colors disabled:opacity-50';

export const BookingConfirmationPage: React.FC = () => {
  const { bookingNumber } = useParams<{ bookingNumber: string }>();
  const [searchParams] = useSearchParams();
  const hotel = useHotelInfo();
  // tx_ref is ours; Chapa may add trx_ref to the return address
  const returnedRef = searchParams.get('tx_ref') || searchParams.get('trx_ref');

  const [booking, setBooking] = useState<any>(null);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [opening, setOpening] = useState(false);

  const load = useCallback(async () => {
    const { data } = await api.get(`/public/booking/${encodeURIComponent(bookingNumber || '')}`);
    setBooking(data.reservation);
    return data.reservation;
  }, [bookingNumber]);

  /** Ask Chapa whether a payment arrived, then show the booking as it is now. */
  const checkPayment = useCallback(
    async (reference: string, quiet = false) => {
      setChecking(true);
      try {
        const { data } = await api.get(`/public/chapa/verify/${encodeURIComponent(reference)}`);
        await load();
        if (!data.verified && !quiet) toast.error(data.message || 'Chapa has not confirmed the payment yet.');
      } catch (err) {
        if (!quiet) toast.error(errorMessage(err, 'We could not check the payment. Please try again.'));
      } finally {
        setChecking(false);
      }
    },
    [load]
  );

  const start = useCallback(async () => {
    setError('');
    setBooking(null);
    try {
      const reservation = await load();
      const reference = returnedRef || reservation.paymentGatewayReference;
      if (reference && reservation.paymentStatus === 'PENDING') await checkPayment(reference, true);
    } catch (err) {
      setError(errorMessage(err, 'We could not open this booking.'));
    }
  }, [load, checkPayment, returnedRef]);

  useEffect(() => {
    start();
  }, [start]);

  const pay = async () => {
    setOpening(true);
    try {
      const { data } = await api.post('/public/chapa/initialize', { bookingNumber });
      window.location.href = data.checkoutUrl;
    } catch (err) {
      toast.error(errorMessage(err, 'The payment page could not be opened. Please try again.'));
      setOpening(false);
    }
  };

  if (error) {
    return (
      <div className="min-h-[60vh] bg-stone-50 py-10">
        <ErrorState message={error} onRetry={start} />
        <p className="text-center text-sm text-stone-600">
          Need help? Call reception on{' '}
          <a href={telHref(hotel.phone)} className="font-semibold text-gold-dark underline">
            {hotel.phone}
          </a>
        </p>
      </div>
    );
  }
  if (!booking) {
    return (
      <div className="mx-auto min-h-[60vh] max-w-3xl px-4 py-12">
        <LoadingRows label="Loading your booking" />
      </div>
    );
  }

  const { status, paymentStatus, pricing = {}, roomType, guest } = booking;
  const ended = status === 'CANCELLED' || status === 'NO_SHOW';
  const paid = paymentStatus === 'PAID';
  const awaitingPayment = !ended && status === 'PENDING' && !paid;
  const canPayOnline = !paid && ['PENDING', 'CONFIRMED'].includes(status);
  const reference = returnedRef || booking.paymentGatewayReference;

  const headline = ended
    ? { Icon: XCircle, box: 'border-rose-200 bg-rose-50 text-rose-900', title: status === 'NO_SHOW' ? 'This booking has ended' : 'This booking is cancelled', text: 'To stay with us, please make a new booking or call reception.' }
    : awaitingPayment
      ? { Icon: Clock, box: 'border-amber-300 bg-amber-50 text-amber-950', title: 'One step left: payment', text: `We hold your room for one hour. Pay ${birr(pricing.total)} to confirm it.` }
      : { Icon: CheckCircle2, box: 'border-emerald-200 bg-emerald-50 text-emerald-950', title: 'Your booking is confirmed', text: paid ? 'Your payment arrived. We look forward to seeing you.' : 'You can pay at reception when you arrive. We look forward to seeing you.' };

  const line = (label: string, value: React.ReactNode) => (
    <div className="flex justify-between gap-4">
      <dt className="text-stone-600">{label}</dt>
      <dd className="text-right font-medium text-stone-900">{value}</dd>
    </div>
  );

  return (
    <div className="min-h-screen bg-stone-50 px-4 py-8 sm:px-8 sm:py-12">
      <div className="mx-auto max-w-3xl space-y-6">
        <div role="status" className={`rounded-2xl border p-5 sm:p-6 ${headline.box}`}>
          <div className="flex items-start gap-3">
            <headline.Icon className="mt-1 h-7 w-7 shrink-0" />
            <div>
              <h1 className="font-serif text-2xl font-bold">{headline.title}</h1>
              <p className="mt-1 text-sm">{headline.text}</p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-2 sm:pl-10">
            {canPayOnline && (
              <button
                type="button"
                onClick={pay}
                disabled={opening || checking}
                className={`${button} ${awaitingPayment ? 'bg-stone-900 text-white hover:bg-stone-800' : 'border border-stone-300 bg-white text-stone-800 hover:bg-stone-50'}`}
              >
                <CreditCard className="h-4 w-4" />
                {opening ? 'Opening Chapa…' : awaitingPayment ? 'Pay with Chapa' : 'Pay online now'}
              </button>
            )}
            {canPayOnline && reference && (
              <button type="button" onClick={() => checkPayment(reference)} disabled={checking || opening} className={`${button} border border-stone-300 bg-white text-stone-800 hover:bg-stone-50`}>
                <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
                {checking ? 'Checking payment…' : 'I have paid, check again'}
              </button>
            )}
            {!awaitingPayment && !ended && (
              <button type="button" onClick={() => window.print()} className={`${button} border border-stone-300 bg-white text-stone-800 hover:bg-stone-50`}>
                <Printer className="h-4 w-4" />
                Print
              </button>
            )}
          </div>
        </div>

        <article className="print-area rounded-2xl border border-stone-200 bg-white p-5 text-sm shadow-sm sm:p-8">
          <header className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
            <div>
              <p className="font-serif text-xl font-bold text-stone-900">Grand View Hotel & Suites</p>
              <p className="mt-0.5 text-xs text-stone-500">{hotel.address}</p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs text-stone-500">Booking number</p>
              <p className="font-serif text-xl font-bold text-stone-900">{booking.bookingNumber}</p>
              <p className="text-xs font-semibold text-stone-600">{readable(status)}</p>
            </div>
          </header>

          <div className="grid gap-x-10 gap-y-6 py-6 sm:grid-cols-2">
            <section>
              <h2 className="mb-3 font-serif text-lg font-bold text-stone-900">Your stay</h2>
              <dl className="space-y-2">
                {line('Check-in', `${formatDay(booking.checkInDate)}, from ${hotel.checkInTime}`)}
                {line('Check-out', `${formatDay(booking.checkOutDate)}, by ${hotel.checkOutTime}`)}
                {line('Room', roomType?.name)}
                {line('Bed', roomType?.bedType)}
                {line('Meals', roomType?.mealPlan)}
                {line('Guests', `${booking.adults} adult${booking.adults === 1 ? '' : 's'}${booking.children ? `, ${booking.children} child${booking.children === 1 ? '' : 'ren'}` : ''}`)}
              </dl>
            </section>
            <section>
              <h2 className="mb-3 font-serif text-lg font-bold text-stone-900">Price</h2>
              <dl className="space-y-2">
                {line(`${birr(pricing.roomRatePerNight)} × ${booking.nights} night${booking.nights === 1 ? '' : 's'}`, birr(pricing.subtotal))}
                {!!pricing.discount && line('Discount', `− ${birr(pricing.discount)}`)}
                {line('VAT', birr(pricing.tax))}
                {line('Service charge', birr(pricing.serviceCharge))}
                <div className="flex items-baseline justify-between gap-4 border-t border-stone-200 pt-3">
                  <dt className="font-semibold text-stone-900">Total</dt>
                  <dd className="font-serif text-xl font-bold text-stone-900">{birr(pricing.total)}</dd>
                </div>
                {line('Payment', PAYMENT_TEXT[paymentStatus] || readable(paymentStatus))}
              </dl>
            </section>
          </div>

          <section className="border-t border-stone-200 pt-5">
            <dl className="space-y-2">
              {line('Guest', guest?.fullName)}
              {guest?.email && line('Email', guest.email)}
              {guest?.phone && line('Phone', guest.phone)}
              {booking.specialRequests && line('Request', booking.specialRequests)}
              {booking.promoCode && line('Offer code', `${booking.promoCode} (reception confirms it)`)}
              {paid && booking.paymentGatewayReference && line('Payment reference', <span className="break-all">{booking.paymentGatewayReference}</span>)}
            </dl>
          </section>

          <footer className="mt-6 space-y-2 border-t border-stone-200 pt-5 text-xs leading-relaxed text-stone-600">
            <p>{hotel.bookingPolicy}</p>
            <p>{roomType?.cancellationPolicy || hotel.cancellationPolicy}</p>
            <p>
              Questions or changes: <a href={telHref(hotel.phone)} className="font-semibold text-stone-900">{hotel.phone}</a>,{' '}
              <a href={`mailto:${hotel.email}`} className="break-all font-semibold text-stone-900">{hotel.email}</a>
            </p>
          </footer>
        </article>

        <p className="text-center">
          <Link to="/" className="text-sm font-semibold text-stone-600 underline underline-offset-4 hover:text-stone-900">
            Back to the hotel website
          </Link>
        </p>
      </div>
    </div>
  );
};
