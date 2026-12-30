import { and, asc, eq } from 'drizzle-orm';
import { changeRoomPlan, db, folios, Reservation, reservations, Room, rooms, roomTypes, stays } from '../db/index.js';
import { AvailabilityService } from './availabilityService.js';
import { findBillOf, FolioService } from './folioService.js';
import { assertFits, MAX_NIGHTS } from './reservationService.js';
import { bookedBetween, syncReservedRooms } from './roomService.js';
import { passcodeExpiry } from './stayService.js';
import { dayKey, hotelDay, nightsBetween, parseStayDate } from '../utils/hotelTime.js';
import { HttpError } from '../utils/http.js';
import { priceOf, ratesWithin, round2 } from '../utils/pricing.js';

export interface StayChange {
  checkInDate?: unknown;
  checkOutDate?: unknown;
  adults?: unknown;
  children?: unknown;
  roomTypeId?: string;
  roomId?: string;
  /** Give bookings that are in the way another room of the same type. */
  moveOthers?: boolean;
}

const findRoom = (roomId: string) => db().query.rooms.findFirst({ where: eq(rooms._id, roomId) });

/** Bookings that need this room between two days. */
const bookingsInTheWay = (roomId: string, from: Date, to: Date, exceptId: string) =>
  db().query.reservations.findMany({
    where: and(eq(reservations.assignedRoomId, roomId), bookedBetween(from, to, exceptId)),
    with: { guest: { columns: { firstName: true, lastName: true } } },
    orderBy: asc(reservations.checkInDate)
  });

/**
 * Work out what a change of dates, guests or room would mean: the new price, the room, and which
 * other bookings must make way. Nothing is saved, so staff can see the result first.
 */
export const planStayChange = async (reservation: Reservation, change: StayChange) => {
  const inHouse = reservation.status === 'CHECKED_IN';
  if (!inHouse && !['PENDING', 'CONFIRMED'].includes(reservation.status)) {
    throw new HttpError(400, 'This booking is closed and can no longer be changed.');
  }
  const today = hotelDay();
  const { checkInDate: wasIn, checkOutDate: wasOut } = reservation;
  const read = (value: unknown, old: Date): Date => {
    if (value === undefined || value === '') return old;
    const day = parseStayDate(value);
    if (!day) throw new HttpError(400, 'Please choose valid dates.');
    return day;
  };
  const checkInDate = read(change.checkInDate, wasIn);
  const checkOutDate = read(change.checkOutDate, wasOut);
  const nights = nightsBetween(checkInDate, checkOutDate);

  if (inHouse) {
    if (dayKey(checkInDate) !== dayKey(wasIn)) throw new HttpError(400, 'The guest has already arrived, so the arrival day cannot change.');
    if (change.roomTypeId || change.roomId) throw new HttpError(400, 'Please use "Move" on the front desk to change the room of a guest in house.');
    if (checkOutDate < today) throw new HttpError(400, 'The departure day has already passed.');
  } else {
    if (dayKey(checkInDate) !== dayKey(wasIn) && checkInDate < today) throw new HttpError(400, 'The arrival day has already passed.');
    if (checkOutDate <= today) throw new HttpError(400, 'The departure day must be after today.');
  }
  if (nights < 1) throw new HttpError(400, 'The departure day must be after the arrival day.');
  if (nights > MAX_NIGHTS) throw new HttpError(400, `Stays can be up to ${MAX_NIGHTS} nights.`);

  const newType = change.roomTypeId && change.roomTypeId !== reservation.roomTypeId ? change.roomTypeId : undefined;
  const roomType = await db().query.roomTypes.findFirst({ where: eq(roomTypes._id, newType || reservation.roomTypeId) });
  if (!roomType || (newType && !roomType.isActive)) throw new HttpError(404, 'Please choose a room type.');
  const adults = change.adults === undefined ? reservation.adults : Math.floor(Number(change.adults));
  const children = change.children === undefined ? reservation.children : Math.floor(Number(change.children));
  if (adults !== reservation.adults || children !== reservation.children || newType) assertFits(roomType, adults, children);

  // ---- The room
  const moves: { reservation: Awaited<ReturnType<typeof bookingsInTheWay>>[number]; from: string; room: Room }[] = [];
  let roomId = change.roomId || (newType ? '' : reservation.assignedRoomId || '');
  if (inHouse) {
    const stay = await db().query.stays.findFirst({ where: eq(stays.reservationId, reservation._id) });
    roomId = stay?.roomId || roomId;
    const current = await findRoom(roomId);
    for (const other of await bookingsInTheWay(roomId, today, checkOutDate, reservation._id)) {
      const { checkInDate: from, checkOutDate: to } = other;
      const newRoomId =
        other.status !== 'CHECKED_IN' &&
        (await AvailabilityService.findAvailableRoomForType(
          other.roomTypeId,
          from,
          to,
          other._id,
          // Rooms already promised to an earlier booking in this list for overlapping nights
          moves
            .filter((move) => move.reservation.checkInDate < to && move.reservation.checkOutDate > from)
            .map((move) => move.room._id)
            .concat(roomId)
        ));
      const room = newRoomId && (await findRoom(newRoomId));
      if (!room) {
        const { firstName, lastName } = other.guest;
        throw new HttpError(
          409,
          `Room ${current?.roomNumber} is booked for ${firstName} ${lastName} from ${dayKey(from)}, and no other room of that type is free. Please move this guest to another room first, or choose an earlier day.`
        );
      }
      moves.push({ reservation: other, from: current?.roomNumber || '', room });
    }
  } else {
    const isFree = roomId && (await AvailabilityService.isRoomAvailable(roomId, checkInDate, checkOutDate, reservation._id));
    if (!isFree && change.roomId) throw new HttpError(409, 'This room is not free for these dates. Please choose another room.');
    if (!isFree) {
      roomId =
        (await AvailabilityService.findAvailableRoomForType(
          roomType._id,
          checkInDate,
          checkOutDate,
          reservation._id
        )) || '';
    }
    if (!roomId) throw new HttpError(409, `No ${roomType.name} is free from ${dayKey(checkInDate)} to ${dayKey(checkOutDate)}.`);
  }
  const room = await findRoom(roomId);
  if (!room) throw new HttpError(404, 'Room not found.');

  // ---- The price. The guest keeps the agreed price a night unless the room type changes
  const folio = await findBillOf(reservation._id);
  const roomItems = folio?.items.filter((item) => item.category === 'ROOM_CHARGE') || [];
  const oldRoom = folio
    ? {
        subtotal: roomItems.reduce((sum, item) => sum + item.subtotal, 0),
        tax: roomItems.reduce((sum, item) => sum + item.tax, 0),
        serviceCharge: roomItems.reduce((sum, item) => sum + item.serviceCharge, 0)
      }
    : reservation.pricing;
  const rate = newType ? roomType.basePrice : reservation.pricing.roomRatePerNight;
  const price = priceOf(rate * nights, ratesWithin(oldRoom));
  const difference = round2(price.total - (oldRoom.subtotal + oldRoom.tax + oldRoom.serviceCharge));

  return {
    checkInDate,
    checkOutDate,
    nights,
    adults,
    children,
    roomType,
    room,
    roomChanges: room._id !== reservation.assignedRoomId,
    rate,
    price,
    moves,
    oldTotal: reservation.pricing.total,
    difference,
    newTotal: round2(reservation.pricing.total + difference),
    balance: round2(reservation.pricing.balance + difference)
  };
};

export const applyStayChange = (reservationId: string, change: StayChange) =>
  changeRoomPlan(async () => {
    const reservation = await db().query.reservations.findFirst({ where: eq(reservations._id, reservationId) });
    if (!reservation) throw new HttpError(404, 'Booking not found.');
    const plan = await planStayChange(reservation, change);
    if (plan.moves.length > 0 && !change.moveOthers) {
      const [{ reservation: other, room }] = plan.moves;
      throw new HttpError(
        409,
        `Room ${plan.room.roomNumber} is booked for another guest from ${dayKey(other.checkInDate)}. That booking can move to Room ${room.roomNumber}.`,
        { code: 'ROOM_TAKEN' }
      );
    }

    for (const { reservation: other, room } of plan.moves) {
      await db().update(reservations).set({ assignedRoomId: room._id }).where(eq(reservations._id, other._id));
      await db().update(folios).set({ roomId: room._id }).where(eq(folios.reservationId, other._id));
    }

    const folio = await FolioService.ensureFolio(reservation);
    await FolioService.setPricing(
      reservationId,
      { roomRatePerNight: plan.rate },
      {
        checkInDate: plan.checkInDate,
        checkOutDate: plan.checkOutDate,
        nights: plan.nights,
        adults: plan.adults,
        children: plan.children,
        roomTypeId: plan.roomType._id,
        assignedRoomId: plan.room._id
      }
    );
    await db().update(folios).set({ roomId: plan.room._id }).where(eq(folios._id, folio._id));
    await FolioService.setRoomCharge(folio._id, plan.nights, plan.rate, plan.price);
    await FolioService.recalculateFolio(folio._id);

    await db()
      .update(stays)
      .set({ scheduledCheckOut: plan.checkOutDate, guestAccessCodeExpiresAt: passcodeExpiry(plan.checkOutDate) })
      .where(and(eq(stays.reservationId, reservationId), eq(stays.status, 'IN_HOUSE')));
    await syncReservedRooms();
    return { plan, reservation: (await db().query.reservations.findFirst({ where: eq(reservations._id, reservationId) }))! };
  });
