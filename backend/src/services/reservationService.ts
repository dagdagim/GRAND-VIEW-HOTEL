import { randomInt } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { changeRoomPlan, db, Reservation, reservations, RoomType } from '../db/index.js';
import { AvailabilityService } from './availabilityService.js';
import { hotelDay, nightsBetween, parseStayDate } from '../utils/hotelTime.js';
import { HttpError } from '../utils/http.js';
import { getRates, priceOf } from '../utils/pricing.js';

export const MAX_NIGHTS = 90;

/** Refuse more guests than the room type can take. */
export const assertFits = (roomType: RoomType, adults: number, children: number): void => {
  if (!(adults >= 1) || !(children >= 0)) throw new HttpError(400, 'Please enter the number of guests.');
  if (adults > roomType.maxAdults || adults + children > roomType.maxOccupancy) {
    throw new HttpError(
      400,
      `${roomType.name} takes up to ${roomType.maxAdults} adults and ${roomType.maxOccupancy} people in total. Please choose a larger room or book two rooms.`
    );
  }
};

/** Read and check the dates of a new stay. */
export const readStayDates = (checkIn: unknown, checkOut: unknown) => {
  const checkInDate = parseStayDate(checkIn);
  const checkOutDate = parseStayDate(checkOut);
  if (!checkInDate || !checkOutDate) throw new HttpError(400, 'Please choose valid check-in and check-out dates.');
  if (checkInDate < hotelDay()) throw new HttpError(400, 'The check-in date has already passed.');
  const nights = nightsBetween(checkInDate, checkOutDate);
  if (nights < 1) throw new HttpError(400, 'Check-out must be after check-in.');
  if (nights > MAX_NIGHTS) throw new HttpError(400, `Stays can be up to ${MAX_NIGHTS} nights. Please contact the hotel for a longer stay.`);
  return { checkInDate, checkOutDate, nights };
};

interface NewReservation {
  source: Reservation['source'];
  guestId: string;
  roomType: RoomType;
  /** Leave out to take any free room of the type. */
  roomId?: string;
  checkInDate: Date;
  checkOutDate: Date;
  adults: number;
  children: number;
  status: 'PENDING' | 'CONFIRMED';
  paymentMethod: Reservation['paymentMethod'];
  specialRequests?: string;
  arrivalTime?: string;
  promoCode?: string;
}

const newBookingNumber = async (): Promise<string> => {
  for (;;) {
    const bookingNumber = `GVH-${randomInt(1_000_000, 10_000_000)}`;
    if ((await db().$count(reservations, eq(reservations.bookingNumber, bookingNumber))) === 0) return bookingNumber;
  }
};

/** Save a reservation on a free room, with prices worked out on the server. */
export const createReservation = async ({ roomType, roomId, ...input }: NewReservation): Promise<Reservation> => {
  const { checkInDate, checkOutDate } = input;
  const nights = nightsBetween(checkInDate, checkOutDate);
  const price = priceOf(roomType.basePrice * nights, await getRates());

  // The room is looked for and taken in one go, so two people can never both get the last one
  return changeRoomPlan(async () => {
    const freeRoomId = roomId
      ? (await AvailabilityService.isRoomAvailable(roomId, checkInDate, checkOutDate)) && roomId
      : await AvailabilityService.findAvailableRoomForType(roomType._id, checkInDate, checkOutDate);
    if (!freeRoomId) {
      throw new HttpError(
        409,
        roomId
          ? 'This room is already booked for these dates. Please choose another room.'
          : 'Sorry, this room type has just been fully booked for your dates. Please choose another room or other dates.'
      );
    }

    const [reservation] = await db()
      .insert(reservations)
      .values({
        ...input,
        bookingNumber: await newBookingNumber(),
        roomTypeId: roomType._id,
        assignedRoomId: freeRoomId,
        nights,
        paymentStatus: 'PENDING',
        pricing: { roomRatePerNight: roomType.basePrice, ...price, discount: 0, paidAmount: 0, balance: price.total },
        specialRequests: input.specialRequests || undefined
      })
      .returning();
    return reservation;
  });
};
