import { randomInt } from 'node:crypto';
import { Types } from 'mongoose';
import { IReservation, IRoomType, Reservation } from '../models/index.js';
import { AvailabilityService } from './availabilityService.js';
import { holdsRoom } from './roomService.js';
import { hotelDay, nightsBetween, parseStayDate } from '../utils/hotelTime.js';
import { HttpError } from '../utils/http.js';
import { getRates, priceOf } from '../utils/pricing.js';

export const MAX_NIGHTS = 90;

/** Refuse more guests than the room type can take. */
export const assertFits = (roomType: IRoomType, adults: number, children: number): void => {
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
  source: IReservation['source'];
  guestId: Types.ObjectId;
  roomType: IRoomType;
  /** Leave out to take any free room of the type. */
  roomId?: string;
  checkInDate: Date;
  checkOutDate: Date;
  adults: number;
  children: number;
  status: 'PENDING' | 'CONFIRMED';
  paymentMethod: IReservation['paymentMethod'];
  specialRequests?: string;
  arrivalTime?: string;
  promoCode?: string;
}

const newBookingNumber = async (): Promise<string> => {
  for (;;) {
    const bookingNumber = `GVH-${randomInt(1_000_000, 10_000_000)}`;
    if (!(await Reservation.exists({ bookingNumber }))) return bookingNumber;
  }
};

/** Save a reservation on a free room, with prices worked out on the server. */
export const createReservation = async (input: NewReservation): Promise<IReservation> => {
  const { roomType, checkInDate, checkOutDate } = input;
  const nights = nightsBetween(checkInDate, checkOutDate);
  const price = priceOf(roomType.basePrice * nights, await getRates());
  const soldOut = new HttpError(
    409,
    input.roomId
      ? 'This room is already booked for these dates. Please choose another room.'
      : 'Sorry, this room type has just been fully booked for your dates. Please choose another room or other dates.'
  );

  // Two people can book the last room at the same moment. After saving, the earlier booking keeps
  // the room; the later one looks for another room and gives up when there is none.
  for (let attempt = 0; attempt < 5; attempt++) {
    const roomId = input.roomId
      ? (await AvailabilityService.isRoomAvailable(input.roomId, checkInDate, checkOutDate)) && input.roomId
      : await AvailabilityService.findAvailableRoomForType(String(roomType._id), checkInDate, checkOutDate);
    if (!roomId) throw soldOut;

    const reservation = await Reservation.create({
      bookingNumber: await newBookingNumber(),
      source: input.source,
      guest: input.guestId,
      roomType: roomType._id,
      assignedRoom: roomId,
      checkInDate,
      checkOutDate,
      nights,
      adults: input.adults,
      children: input.children,
      status: input.status,
      paymentStatus: 'PENDING',
      paymentMethod: input.paymentMethod,
      pricing: {
        roomRatePerNight: roomType.basePrice,
        subtotal: price.subtotal,
        tax: price.tax,
        serviceCharge: price.serviceCharge,
        discount: 0,
        total: price.total,
        paidAmount: 0,
        balance: price.total
      },
      specialRequests: input.specialRequests || undefined,
      arrivalTime: input.arrivalTime,
      promoCode: input.promoCode
    });

    const earlier = await Reservation.exists({
      _id: { $lt: reservation._id },
      assignedRoom: roomId,
      status: { $in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
      checkInDate: { $lt: checkOutDate },
      checkOutDate: { $gt: checkInDate },
      ...holdsRoom()
    });
    if (!earlier) return reservation;
    await Reservation.deleteOne({ _id: reservation._id });
  }
  throw soldOut;
};
