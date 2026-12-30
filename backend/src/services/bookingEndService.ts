import { and, eq, inArray } from 'drizzle-orm';
import { changeRoomPlan, db, folioItems, folios, payments, Reservation, reservations } from '../db/index.js';
import { Bill, FolioService } from './folioService.js';
import { syncReservedRooms } from './roomService.js';
import { getSettings } from './settingsService.js';
import { dayStart, hotelDay } from '../utils/hotelTime.js';
import { HttpError } from '../utils/http.js';
import { priceOf, ratesWithin } from '../utils/pricing.js';

const HOUR_MS = 60 * 60 * 1000;

/** What ending a booking today would cost the guest under the hotel's rules. */
export const endingTerms = async (reservation: Reservation) => {
  const { cancellation, operational } = await getSettings();
  const { freeHours, lateFeeNights, noShowFeeNights } = cancellation;
  const [hour, minute] = operational.checkInTime.split(':').map(Number);
  const arrivalDay = reservation.checkInDate;
  const arrival = dayStart(arrivalDay).getTime() + (hour * 60 + (minute || 0)) * 60_000;
  const freeUntil = new Date(arrival - freeHours * HOUR_MS);

  // An online booking that was never paid was never confirmed, so nothing is owed for it
  const fee = (nights: number) => {
    const charged = reservation.status === 'CONFIRMED' ? Math.min(nights, reservation.nights) : 0;
    const { roomRatePerNight } = reservation.pricing;
    return { nights: charged, total: priceOf(roomRatePerNight * charged, ratesWithin(reservation.pricing)).total };
  };
  return {
    freeUntil,
    cancel: fee(new Date() > freeUntil ? lateFeeNights : 0),
    noShow: fee(noShowFeeNights),
    canMarkNoShow: ['PENDING', 'CONFIRMED'].includes(reservation.status) && arrivalDay < hotelDay()
  };
};

/**
 * Cancel a booking or mark it as a no-show. The room is free again, the room charge leaves the bill
 * and the fee, if any, takes its place. What the guest paid above that is then due back.
 */
export const endBooking = async (
  reservation: Reservation,
  end: { status: 'CANCELLED' | 'NO_SHOW'; reason: string; chargeFee: boolean; staffId?: string }
): Promise<{ folio: Bill; fee: number }> => {
  const terms = await endingTerms(reservation);
  if (end.status === 'NO_SHOW' && !terms.canMarkNoShow) {
    throw new HttpError(400, 'A booking can be marked as a no-show from the day after its arrival day.');
  }
  const nights = !end.chargeFee ? 0 : end.status === 'NO_SHOW' ? terms.noShow.nights : terms.cancel.nights;
  const rate = reservation.pricing.roomRatePerNight;
  const price = priceOf(rate * nights, ratesWithin(reservation.pricing));

  return changeRoomPlan(async () => {
    // The status in the filter lets only one request end the booking
    const [ended] = await db()
      .update(reservations)
      .set({ status: end.status, cancellationReason: end.reason, cancelledAt: new Date() })
      .where(and(eq(reservations._id, reservation._id), inArray(reservations.status, ['PENDING', 'CONFIRMED'])))
      .returning();
    if (!ended) throw new HttpError(409, 'This booking was changed a moment ago. Please open it again.');
    await db()
      .update(payments)
      .set({ status: 'CANCELLED' })
      .where(and(eq(payments.reservationId, ended._id), eq(payments.status, 'PENDING')));

    const folio = await FolioService.ensureFolio(ended);
    await db().delete(folioItems).where(and(eq(folioItems.folioId, folio._id), eq(folioItems.category, 'ROOM_CHARGE')));
    if (nights > 0) {
      await db()
        .insert(folioItems)
        .values({
          folioId: folio._id,
          date: new Date(),
          category: 'CANCELLATION_FEE',
          description: `${end.status === 'NO_SHOW' ? 'No-show' : 'Late cancellation'} fee, ${nights} night${nights === 1 ? '' : 's'}`,
          quantity: nights,
          unitPrice: rate,
          ...price,
          postedById: end.staffId
        });
    }
    // A discount was given on the stay, not on the fee
    await db().update(folios).set({ discountTotal: 0 }).where(eq(folios._id, folio._id));
    await syncReservedRooms();
    return { folio: await FolioService.recalculateFolio(folio._id), fee: price.total };
  });
};
