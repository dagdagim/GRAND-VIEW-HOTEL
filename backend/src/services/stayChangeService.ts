import { Types } from 'mongoose';
import { Folio, IReservation, IRoom, Reservation, Room, RoomType, Stay } from '../models/index.js';
import { AvailabilityService } from './availabilityService.js';
import { FolioService } from './folioService.js';
import { assertFits, MAX_NIGHTS } from './reservationService.js';
import { holdsRoom, syncReservedRooms } from './roomService.js';
import { passcodeExpiry } from './stayService.js';
import { addDays, dayKey, hotelDay, nightsBetween, parseStayDate } from '../utils/hotelTime.js';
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

/** Bookings that need this room between two days. */
const bookingsInTheWay = (roomId: unknown, from: Date, to: Date, exceptId: unknown) =>
  Reservation.find({
    _id: { $ne: exceptId as Types.ObjectId },
    assignedRoom: roomId as Types.ObjectId,
    status: { $in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] },
    checkInDate: { $lt: to },
    checkOutDate: { $gt: from },
    ...holdsRoom()
  })
    .populate('guest', 'firstName lastName')
    .sort({ checkInDate: 1 });

/**
 * Work out what a change of dates, guests or room would mean: the new price, the room, and which
 * other bookings must make way. Nothing is saved, so staff can see the result first.
 */
export const planStayChange = async (reservation: IReservation, change: StayChange) => {
  const inHouse = reservation.status === 'CHECKED_IN';
  if (!inHouse && !['PENDING', 'CONFIRMED'].includes(reservation.status)) {
    throw new HttpError(400, 'This booking is closed and can no longer be changed.');
  }
  const today = hotelDay();
  const wasIn = hotelDay(reservation.checkInDate);
  const wasOut = hotelDay(reservation.checkOutDate);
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

  const newType = change.roomTypeId && change.roomTypeId !== String(reservation.roomType) ? change.roomTypeId : undefined;
  const roomType = await RoomType.findById(newType || reservation.roomType);
  if (!roomType || (newType && !roomType.isActive)) throw new HttpError(404, 'Please choose a room type.');
  const adults = change.adults === undefined ? reservation.adults : Math.floor(Number(change.adults));
  const children = change.children === undefined ? reservation.children : Math.floor(Number(change.children));
  if (adults !== reservation.adults || children !== reservation.children || newType) assertFits(roomType, adults, children);

  // ---- The room
  const moves: { reservation: IReservation; from: string; room: IRoom }[] = [];
  let roomId = String(change.roomId || (newType ? '' : reservation.assignedRoom || ''));
  if (inHouse) {
    const stay = await Stay.findById(reservation.stayRef);
    roomId = String(stay?.room || reservation.assignedRoom);
    const current = await Room.findById(roomId);
    const taken = await bookingsInTheWay(roomId, today, checkOutDate, reservation._id);
    for (const other of taken) {
      const from = hotelDay(other.checkInDate);
      const to = hotelDay(other.checkOutDate);
      const newRoomId =
        other.status !== 'CHECKED_IN' &&
        (await AvailabilityService.findAvailableRoomForType(
          String(other.roomType),
          from,
          to,
          String(other._id),
          // Rooms already promised to an earlier booking in this list for overlapping nights
          moves
            .filter((move) => move.reservation.checkInDate < to && move.reservation.checkOutDate > from)
            .map((move) => String(move.room._id))
            .concat(roomId)
        ));
      const room = newRoomId && (await Room.findById(newRoomId));
      if (!room) {
        const { firstName, lastName } = other.guest as any;
        throw new HttpError(
          409,
          `Room ${current?.roomNumber} is booked for ${firstName} ${lastName} from ${dayKey(from)}, and no other room of that type is free. Please move this guest to another room first, or choose an earlier day.`
        );
      }
      moves.push({ reservation: other, from: current?.roomNumber || '', room });
    }
  } else {
    const isFree = roomId && (await AvailabilityService.isRoomAvailable(roomId, checkInDate, checkOutDate, String(reservation._id)));
    if (!isFree && change.roomId) throw new HttpError(409, 'This room is not free for these dates. Please choose another room.');
    if (!isFree) {
      roomId =
        (await AvailabilityService.findAvailableRoomForType(
          String(roomType._id),
          checkInDate,
          checkOutDate,
          String(reservation._id)
        )) || '';
    }
    if (!roomId) throw new HttpError(409, `No ${roomType.name} is free from ${dayKey(checkInDate)} to ${dayKey(checkOutDate)}.`);
  }
  const room = await Room.findById(roomId);
  if (!room) throw new HttpError(404, 'Room not found.');

  // ---- The price. The guest keeps the agreed price a night unless the room type changes
  const folio = await Folio.findOne({ reservation: reservation._id });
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
    roomChanges: String(room._id) !== String(reservation.assignedRoom || ''),
    rate,
    price,
    moves,
    oldTotal: reservation.pricing.total,
    difference,
    newTotal: round2(reservation.pricing.total + difference),
    balance: round2(reservation.pricing.balance + difference)
  };
};

export const applyStayChange = async (reservation: IReservation, change: StayChange) => {
  const plan = await planStayChange(reservation, change);
  if (plan.moves.length > 0 && !change.moveOthers) {
    const [{ reservation: other, room }] = plan.moves;
    throw new HttpError(
      409,
      `Room ${plan.room.roomNumber} is booked for another guest from ${dayKey(hotelDay(other.checkInDate))}. That booking can move to Room ${room.roomNumber}.`,
      { code: 'ROOM_TAKEN' }
    );
  }

  const before = {
    checkInDate: reservation.checkInDate,
    checkOutDate: reservation.checkOutDate,
    nights: reservation.nights,
    roomType: reservation.roomType,
    assignedRoom: reservation.assignedRoom
  };
  for (const move of plan.moves) {
    await Reservation.updateOne({ _id: move.reservation._id }, { assignedRoom: move.room._id });
    await Folio.updateOne({ reservation: move.reservation._id }, { room: move.room._id });
  }

  // The status in the filter stops a change that races with a check-in, check-out or cancellation
  const saved = await Reservation.findOneAndUpdate(
    { _id: reservation._id, status: reservation.status },
    {
      checkInDate: plan.checkInDate,
      checkOutDate: plan.checkOutDate,
      nights: plan.nights,
      adults: plan.adults,
      children: plan.children,
      roomType: plan.roomType._id,
      assignedRoom: plan.room._id,
      'pricing.roomRatePerNight': plan.rate
    },
    { new: true }
  );
  if (!saved) throw new HttpError(409, 'This booking was changed a moment ago. Please open it again.');

  // Someone may have booked the room while this change was being saved
  const from = plan.checkInDate > hotelDay() ? plan.checkInDate : hotelDay();
  const clash = plan.checkOutDate > from && (await bookingsInTheWay(plan.room._id, from, plan.checkOutDate, saved._id));
  if (clash && clash.length > 0) {
    await Reservation.updateOne({ _id: saved._id }, { ...before, 'pricing.roomRatePerNight': reservation.pricing.roomRatePerNight });
    throw new HttpError(409, `Room ${plan.room.roomNumber} was just booked by someone else. Please try again.`);
  }

  const folio = await Folio.findOne({ reservation: saved._id });
  if (folio) {
    const first = folio.items.findIndex((item) => item.category === 'ROOM_CHARGE');
    const others = folio.items.filter((item) => item.category !== 'ROOM_CHARGE');
    others.splice(Math.max(0, first), 0, {
      date: folio.items[first]?.date || new Date(),
      category: 'ROOM_CHARGE',
      description: `Room stay - ${plan.nights} night${plan.nights === 1 ? '' : 's'}`,
      quantity: plan.nights,
      unitPrice: plan.rate,
      ...plan.price
    });
    folio.items = others;
    folio.room = plan.room._id as Types.ObjectId;
    await folio.save();
    await FolioService.recalculateFolio(folio._id as Types.ObjectId);
  } else {
    await Reservation.updateOne(
      { _id: saved._id },
      {
        'pricing.subtotal': plan.price.subtotal,
        'pricing.tax': plan.price.tax,
        'pricing.serviceCharge': plan.price.serviceCharge,
        'pricing.total': plan.newTotal,
        'pricing.balance': plan.balance
      }
    );
  }

  if (saved.status === 'CHECKED_IN') {
    await Stay.updateOne(
      { _id: saved.stayRef, status: 'IN_HOUSE' },
      { scheduledCheckOut: plan.checkOutDate, guestAccessCodeExpiresAt: passcodeExpiry(plan.checkOutDate) }
    );
  }
  await syncReservedRooms();
  return { plan, reservation: (await Reservation.findById(saved._id))! };
};
