import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bed, Building2, Check, CheckCircle2, Smartphone, Tag, Users } from 'lucide-react';
import { useCurrency } from '../../context/CurrencyContext';
import api from '../../api/client';
import { EmptyState, ErrorState, LoadingCards } from '../../components/common/PageStates';
import { Field } from '../../components/common/Form';
import { toast } from '../../components/common/Feedback';
import { addDays, formatDay, hotelToday, nightsBetween } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { percent, useHotelInfo } from '../../lib/hotel';
import { birr } from '../../lib/money';
import { Picture } from '../../lib/photos';
import { ROOM_PHOTO } from '../../lib/rooms';

const STEPS = ['Room', 'Your details', 'Payment'];

const primaryButton =
  'btn';
const backButton =
  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[3px] px-3 py-2 text-sm font-semibold text-moss hover:bg-mist';

const plural = (count: number, word: string, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;
const isDay = (value: string | null): value is string =>
  !!value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

export const BookingPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { formatPrice, currency } = useCurrency();
  const hotel = useHotelInfo();
  const top = useRef<HTMLDivElement>(null);
  const today = hotelToday();
  const promoCode = (searchParams.get('promo') || '').toUpperCase().slice(0, 40);

  const [step, setStep] = useState(1);
  const [enter, setEnter] = useState('');
  const [stay, setStay] = useState(() => {
    const from = searchParams.get('checkIn');
    const to = searchParams.get('checkOut');
    const checkIn = isDay(from) && from >= today ? from : today;
    return {
      checkIn,
      checkOut: isDay(to) && to > checkIn ? to : addDays(checkIn, 2),
      adults: Math.min(4, Math.max(1, Number(searchParams.get('guests')) || 2)),
      children: 0
    };
  });
  const [rooms, setRooms] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reload, setReload] = useState(0);
  const [roomTypeId, setRoomTypeId] = useState(searchParams.get('roomType') || '');
  const [guest, setGuest] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    nationality: 'Ethiopian',
    arrivalTime: '14:00',
    specialRequests: ''
  });
  const [paymentMethod, setPaymentMethod] = useState<'PAY_AT_HOTEL' | 'CHAPA'>('PAY_AT_HOTEL');
  const [submitting, setSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState('');

  const nights = nightsBetween(stay.checkIn, stay.checkOut);
  const room = rooms.find((item) => item.roomTypeId === roomTypeId);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    api
      .get('/public/availability', {
        params: { checkIn: stay.checkIn, checkOut: stay.checkOut, guests: stay.adults + stay.children }
      })
      .then((res) => active && setRooms(res.data.availability || []))
      .catch((err) => active && setLoadError(errorMessage(err, 'We could not check the rooms.')))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [stay, reload]);

  const goTo = (next: number) => {
    setBookingError('');
    setStep(next);
    setEnter(next > step ? 'animate-from-right' : 'animate-from-left');
    top.current?.scrollIntoView({ block: 'start' });
  };

  const changeCheckIn = (checkIn: string) => {
    if (!isDay(checkIn) || checkIn < today) return;
    setStay((old) => ({ ...old, checkIn, checkOut: old.checkOut > checkIn ? old.checkOut : addDays(checkIn, 1) }));
  };
  const changeCheckOut = (checkOut: string) => {
    if (isDay(checkOut) && checkOut > stay.checkIn) setStay((old) => ({ ...old, checkOut }));
  };

  // The API already leaves out rooms that are too small for the whole group
  const fits = (item: any) => stay.adults <= item.maxAdults;
  const cents = (value: number) => Math.round(value * 100) / 100;
  const priceOf = (rate: number) => {
    const subtotal = cents(rate * nights);
    const tax = cents(subtotal * hotel.taxRate);
    const service = cents(subtotal * hotel.serviceChargeRate);
    return { subtotal, tax, service, total: cents(subtotal + tax + service) };
  };

  const book = async () => {
    if (!room) return;
    setSubmitting(true);
    setBookingError('');
    const { arrivalTime, specialRequests, ...contact } = guest;
    try {
      const { data } = await api.post('/public/booking', {
        roomTypeId: room.roomTypeId,
        checkInDate: stay.checkIn,
        checkOutDate: stay.checkOut,
        adults: stay.adults,
        children: stay.children,
        guest: contact,
        arrivalTime,
        specialRequests,
        paymentMethod,
        promoCode: promoCode || undefined
      });
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
        return;
      }
      if (data.paymentError) toast.error(data.paymentError);
      navigate(`/booking/confirmation/${data.booking.bookingNumber}`, { replace: true });
    } catch (err) {
      setBookingError(errorMessage(err, 'We could not complete the booking. Please try again.'));
      setSubmitting(false);
      setReload((count) => count + 1);
    }
  };

  const setGuestField =
    (field: keyof typeof guest) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setGuest((old) => ({ ...old, [field]: event.target.value }));

  const price = room && priceOf(room.basePrice);
  const summary = room && price && (
    <aside className="h-fit space-y-4 rounded-[3px] border border-line bg-white p-5 lg:sticky lg:top-28">
      <div className="flex gap-3">
        <Picture src={room.images?.[0] || ROOM_PHOTO} sizes="5rem" alt="" className="h-20 w-20 shrink-0 rounded-[3px] bg-mist object-cover" />
        <div className="min-w-0">
          <h2 className="font-display text-lg leading-snug text-ink">{room.name}</h2>
          <p className="mt-1 text-sm text-moss">{room.bedType}</p>
          <p className="text-sm text-moss">{room.mealPlan}</p>
        </div>
      </div>
      <dl className="space-y-1.5 border-t border-line pt-3 text-sm text-moss">
        {[
          ['Check-in', `${formatDay(stay.checkIn)}, from ${hotel.checkInTime}`],
          ['Check-out', `${formatDay(stay.checkOut)}, by ${hotel.checkOutTime}`],
          ['Guests', plural(stay.adults, 'adult') + (stay.children ? `, ${plural(stay.children, 'child', 'children')}` : '')]
        ].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt>{label}</dt>
            <dd className="text-right font-medium text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <dl className="space-y-1.5 border-t border-line pt-3 text-sm text-moss">
        {[
          [`${birr(room.basePrice)} × ${plural(nights, 'night')}`, price.subtotal],
          [`VAT (${percent(hotel.taxRate)})`, price.tax],
          [`Service charge (${percent(hotel.serviceChargeRate)})`, price.service]
        ].map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4">
            <dt>{label}</dt>
            <dd className="whitespace-nowrap">{birr(Number(value))}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 border-t border-line pt-3 text-ink">
          <dt className="font-semibold">Total</dt>
          <dd className="whitespace-nowrap font-display text-xl">{birr(price.total)}</dd>
        </div>
      </dl>
      {currency === 'USD' && (
        <p className="text-sm text-moss">About {formatPrice(price.total)}. The hotel charges in birr.</p>
      )}
      <p className="text-sm leading-relaxed text-moss">{hotel.cancellationPolicy}</p>
    </aside>
  );

  return (
    <div ref={top} className="min-h-screen scroll-mt-24 bg-white py-8 sm:py-10">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-8">
        <h1 className="text-center font-display text-3xl text-ink">Book your stay</h1>

        <ol className="mx-auto mb-8 mt-6 flex max-w-xl items-center gap-2 text-sm font-semibold">
          {STEPS.map((label, index) => {
            const number = index + 1;
            const reached = step >= number;
            return (
              <React.Fragment key={label}>
                {index > 0 && (
                  <li aria-hidden className="h-px flex-1 bg-line">
                    <span className={`block h-px origin-left bg-pine transition-transform duration-500 ease-out ${reached ? '' : 'scale-x-0'}`} />
                  </li>
                )}
                <li aria-current={step === number ? 'step' : undefined}>
                  <button
                    type="button"
                    disabled={number >= step || submitting}
                    onClick={() => goTo(number)}
                    className={`flex min-h-[44px] items-center gap-2 disabled:cursor-default ${reached ? 'text-ink' : 'text-moss'}`}
                  >
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-full text-sm transition-colors delay-300 duration-300 ${
                        reached ? 'bg-pine text-white' : 'bg-mist text-moss'
                      }`}
                    >
                      {step > number ? <Check className="h-4 w-4" /> : number}
                    </span>
                    <span className={step === number ? '' : 'hidden sm:inline'}>{label}</span>
                  </button>
                </li>
              </React.Fragment>
            );
          })}
        </ol>

        {promoCode && (
          <p className="mb-6 flex items-start gap-2 rounded-[3px] border border-line bg-mist p-4 text-sm text-ink">
            <Tag className="mt-0.5 h-4 w-4 shrink-0 text-pine" />
            <span>
              We will send offer code <strong>{promoCode}</strong> with your booking. Reception checks it and confirms any
              discount with you, so the prices below are the normal prices.
            </span>
          </p>
        )}

        {step === 1 && (
          <div className={`space-y-6 ${enter}`}>
            <section aria-label="Dates and guests" className="grid grid-cols-2 gap-4 rounded-[3px] border border-line bg-white p-5 lg:grid-cols-4">
              <Field label="Check-in">
                <input type="date" min={today} value={stay.checkIn} onChange={(e) => changeCheckIn(e.target.value)} className="site-input" />
              </Field>
              <Field label="Check-out">
                <input type="date" min={addDays(stay.checkIn, 1)} value={stay.checkOut} onChange={(e) => changeCheckOut(e.target.value)} className="site-input" />
              </Field>
              <Field label="Adults">
                <select value={stay.adults} onChange={(e) => setStay({ ...stay, adults: Number(e.target.value) })} className="site-input">
                  {[1, 2, 3, 4].map((count) => (
                    <option key={count}>{count}</option>
                  ))}
                </select>
              </Field>
              <Field label="Children (0 to 17)">
                <select value={stay.children} onChange={(e) => setStay({ ...stay, children: Number(e.target.value) })} className="site-input">
                  {[0, 1, 2, 3].map((count) => (
                    <option key={count}>{count}</option>
                  ))}
                </select>
              </Field>
            </section>

            <h2 className="font-display text-2xl text-ink">Rooms for {plural(nights, 'night')}</h2>

            {loading ? (
              <LoadingCards cards={3} label="Checking rooms" className="space-y-4" />
            ) : loadError ? (
              <ErrorState message={loadError} onRetry={() => setReload((count) => count + 1)} />
            ) : rooms.length === 0 ? (
              <EmptyState icon={Bed} title="No room fits this many guests" text="Try fewer guests, or book two rooms." />
            ) : (
              <ul className="deal space-y-5">
                {rooms.map((item, i) => {
                  const left = item.availableRoomsCount;
                  const problem = left <= 0 ? 'Sold out for these dates' : fits(item) ? '' : 'Too small for your group';
                  return (
                    <li key={item.roomTypeId} className="overflow-hidden rounded-[3px] border border-line bg-white md:grid md:grid-cols-12">
                      <Picture
                        src={item.images?.[0] || ROOM_PHOTO}
                        alt={item.name}
                        first={i < 2}
                        sizes="(max-width: 640px) and (min-resolution: 2.5dppx) 66vw, (max-width: 767px) 100vw, 20rem"
                        className={`h-48 w-full bg-mist object-cover md:col-span-4 md:h-full ${problem ? 'opacity-50 grayscale' : ''}`}
                      />
                      <div className="flex flex-col justify-between p-5 md:col-span-8">
                        <div>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <h3 className="font-display text-xl text-ink">{item.name}</h3>
                            {problem ? (
                              <span className="rounded-[3px] bg-mist px-2 py-1 text-sm font-semibold text-moss">{problem}</span>
                            ) : left <= 3 ? (
                              <span className="rounded-[3px] bg-amber-50 px-2 py-1 text-sm font-semibold text-amber-800">Only {left} left</span>
                            ) : null}
                          </div>
                          <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-moss">
                            <span className="flex items-center gap-1.5">
                              <Users className="h-4 w-4 text-moss" />
                              Up to {plural(item.maxAdults, 'adult')}
                            </span>
                            <span className="flex items-center gap-1.5">
                              <Bed className="h-4 w-4 text-moss" />
                              {item.bedType}
                            </span>
                            <span>{item.mealPlan}</span>
                          </p>
                          <p className="mt-3 text-sm leading-relaxed text-moss">{item.shortDescription}</p>
                          <ul className="mt-3 flex flex-wrap gap-1.5">
                            {item.amenities?.slice(0, 4).map((amenity: string) => (
                              <li key={amenity} className="rounded-[2px] bg-mist px-2 py-0.5 text-sm text-ink">
                                {amenity}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div className="mt-5 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="font-display text-xl text-ink">
                              {formatPrice(item.basePrice)} <span className="font-sans text-sm font-normal text-moss">a night</span>
                            </p>
                            <p className="text-sm text-moss">
                              {formatPrice(priceOf(item.basePrice).total)} for {plural(nights, 'night')}, with tax and service
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={!!problem}
                            aria-label={`Choose ${item.name}`}
                            onClick={() => {
                              setRoomTypeId(item.roomTypeId);
                              goTo(2);
                            }}
                            className={primaryButton}
                          >
                            Choose this room
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {step > 1 && room && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            {step === 2 ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  goTo(3);
                }}
                className={`space-y-4 rounded-[3px] border border-line bg-white p-5 sm:p-7 ${enter}`}
              >
                <div>
                  <h2 className="font-display text-2xl text-ink">Your details</h2>
                  <p className="mt-1 text-sm text-moss">Write your name as it is on your ID or passport.</p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="First name" required>
                    <input required autoComplete="given-name" value={guest.firstName} onChange={setGuestField('firstName')} className="site-input" />
                  </Field>
                  <Field label="Last name" required>
                    <input required autoComplete="family-name" value={guest.lastName} onChange={setGuestField('lastName')} className="site-input" />
                  </Field>
                  <Field label="Email" required hint="We send your confirmation here.">
                    <input type="email" required autoComplete="email" value={guest.email} onChange={setGuestField('email')} className="site-input" />
                  </Field>
                  <Field label="Phone" required>
                    <input type="tel" required minLength={9} autoComplete="tel" placeholder="+251 91 123 4567" value={guest.phone} onChange={setGuestField('phone')} className="site-input" />
                  </Field>
                  <Field label="Nationality">
                    <input value={guest.nationality} onChange={setGuestField('nationality')} className="site-input" />
                  </Field>
                  <Field label="Arrival time" hint={`Rooms are ready from ${hotel.checkInTime}.`}>
                    <input type="time" value={guest.arrivalTime} onChange={setGuestField('arrivalTime')} className="site-input" />
                  </Field>
                </div>
                <Field label="Anything we should know?" hint="We do our best, but cannot promise every request.">
                  <textarea rows={3} maxLength={1000} placeholder="A quiet room, late arrival, airport pickup" value={guest.specialRequests} onChange={setGuestField('specialRequests')} className="site-input" />
                </Field>
                <div className="flex flex-col-reverse gap-2 border-t border-line pt-5 sm:flex-row sm:justify-between">
                  <button type="button" onClick={() => goTo(1)} className={backButton}>
                    <ArrowLeft className="h-4 w-4" />
                    Change room
                  </button>
                  <button type="submit" className={primaryButton}>
                    Continue to payment
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </form>
            ) : (
              <section className={`space-y-5 rounded-[3px] border border-line bg-white p-5 sm:p-7 ${enter}`}>
                <h2 className="font-display text-2xl text-ink">How would you like to pay?</h2>
                <fieldset className="space-y-3">
                  <legend className="sr-only">Payment method</legend>
                  {(
                    [
                      ['PAY_AT_HOTEL', Building2, 'Pay at the hotel', 'Nothing to pay today. Pay by cash, card or mobile money at reception.'],
                      ['CHAPA', Smartphone, 'Pay now with Chapa', 'Telebirr, CBE Birr, other mobile money or a bank card, on Chapa’s secure page.']
                    ] as const
                  ).map(([value, Icon, title, text]) => (
                    <label
                      key={value}
                      className={`flex cursor-pointer items-start gap-3 rounded-[3px] border p-4 transition-colors ${
                        paymentMethod === value ? 'border-pine bg-mist ring-1 ring-pine' : 'border-line hover:border-moss'
                      }`}
                    >
                      <input type="radio" name="payment" checked={paymentMethod === value} onChange={() => setPaymentMethod(value)} className="mt-1 accent-pine" />
                      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-moss" />
                      <span>
                        <span className="block text-sm font-semibold text-ink">{title}</span>
                        <span className="mt-0.5 block text-sm text-moss">{text}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>

                <div className="rounded-[3px] bg-mist p-4 text-sm text-ink">
                  <p className="font-semibold text-ink">
                    {guest.firstName} {guest.lastName}
                  </p>
                  <p className="break-words">{guest.email}</p>
                  <p>{guest.phone}</p>
                  {guest.specialRequests && <p className="mt-2 break-words">“{guest.specialRequests}”</p>}
                </div>

                {bookingError && (
                  <p role="alert" className="rounded-[3px] border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
                    {bookingError}
                  </p>
                )}

                <div className="flex flex-col-reverse gap-2 border-t border-line pt-5 sm:flex-row sm:justify-between">
                  <button type="button" disabled={submitting} onClick={() => goTo(2)} className={backButton}>
                    <ArrowLeft className="h-4 w-4" />
                    Change details
                  </button>
                  <button type="button" disabled={submitting} onClick={book} className={primaryButton}>
                    {paymentMethod === 'CHAPA' ? (
                      submitting ? 'Opening Chapa…' : `Pay ${birr(price?.total)}`
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        {submitting ? 'Booking…' : 'Confirm booking'}
                      </>
                    )}
                  </button>
                </div>
              </section>
            )}
            {summary}
          </div>
        )}

        {step > 1 && !room && !loading && (
          <EmptyState
            icon={Bed}
            title="This room is no longer available"
            action={
              <button type="button" onClick={() => goTo(1)} className={primaryButton}>
                See other rooms
              </button>
            }
          />
        )}
      </div>
    </div>
  );
};
