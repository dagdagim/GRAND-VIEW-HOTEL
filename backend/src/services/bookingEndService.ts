import { Types } from 'mongoose';
import { HotelSettings, IFolio, IReservation, Payment, Reservation } from '../models/index.js';
import { FolioService } from './folioService.js';
import { syncReservedRooms } from './roomService.js';
import { dayStart, hotelDay } from '../utils/hotelTime.js';
import { HttpError } from '../utils/http.js';
import { priceOf, ratesWithin } from '../utils/pricing.js';

const HOUR_MS = 60 * 60 * 1000;

/** What ending a booking today would cost the guest under the hotel's rules. */
export const endingTerms = async (reservation: IReservation) => {
  const settings = await HotelSettings.findOne();
  const { freeHours = 48, lateFeeNights = 1, noShowFeeNights = 1 } = settings?.cancellation || {};
  const [hour, minute] = (settings?.operational?.checkInTime || '14:00').split(':').map(Number);
  const arrivalDay = hotelDay(reservation.checkInDate);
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
  reservation: IReservation,
  end: { status: 'CANCELLED' | 'NO_SHOW'; reason: string; chargeFee: boolean; staffId?: Types.ObjectId }
): Promise<{ folio: IFolio; fee: number }> => {
  const terms = await endingTerms(reservation);
  if (end.status === 'NO_SHOW' && !terms.canMarkNoShow) {
    throw new HttpError(400, 'A booking can be marked as a no-show from the day after its arrival day.');
  }
  const nights = !end.chargeFee ? 0 : end.status === 'NO_SHOW' ? terms.noShow.nights : terms.cancel.nights;
  const rates = ratesWithin(reservation.pricing);
  const rate = reservation.pricing.roomRatePerNight;

  // The status in the filter lets only one request end the booking
  const ended = await Reservation.findOneAndUpdate(
    { _id: reservation._id, status: { $in: ['PENDING', 'CONFIRMED'] } },
    { status: end.status, cancellationReason: end.reason, cancelledAt: new Date() },
    { new: true }
  );
  if (!ended) throw new HttpError(409, 'This booking was changed a moment ago. Please open it again.');
  await Payment.updateMany({ reservation: ended._id, status: 'PENDING' }, { status: 'CANCELLED' });

  const folio = await FolioService.ensureFolio(ended, ended.assignedRoom);
  const price = priceOf(rate * nights, rates);
  folio.items = [
    ...folio.items.filter((item) => item.category !== 'ROOM_CHARGE'),
    ...(nights > 0
      ? [
          {
            date: new Date(),
            category: 'CANCELLATION_FEE' as const,
            description: `${end.status === 'NO_SHOW' ? 'No-show' : 'Late cancellation'} fee, ${nights} night${nights === 1 ? '' : 's'}`,
            quantity: nights,
            unitPrice: rate,
            ...price,
            postedBy: end.staffId
          }
        ]
      : [])
  ];
  // A discount was given on the stay, not on the fee
  folio.discountTotal = 0;
  await folio.save();
  await syncReservedRooms();

  return { folio: await FolioService.recalculateFolio(folio._id as Types.ObjectId), fee: price.total };
};
