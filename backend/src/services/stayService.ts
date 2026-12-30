import { Types } from 'mongoose';
import {
  GuestServiceRequest,
  Guest,
  HotelSettings,
  IReservation,
  IRoom,
  IStay,
  Reservation,
  RestaurantOrder,
  Room,
  Stay
} from '../models/index.js';
import { AvailabilityService } from './availabilityService.js';
import { EmailService } from './emailService.js';
import { FolioService } from './folioService.js';
import { queueCleaning } from './roomService.js';
import { addDays, dayKey, dayStart, hotelDay } from '../utils/hotelTime.js';
import { HttpError } from '../utils/http.js';
import { newPasscode } from '../utils/codes.js';

/** Portal access lasts until the end of the departure day; checking out ends it at once. */
export const passcodeExpiry = (scheduledCheckOut: Date): Date => dayStart(addDays(hotelDay(scheduledCheckOut), 1));

export const isPasscodeExpired = (stay: Pick<IStay, 'scheduledCheckOut'>): boolean =>
  passcodeExpiry(new Date(stay.scheduledCheckOut)) <= new Date();

/** Refuse rooms that cannot take a guest right now, saying why. */
export const assertRoomReady = (room: IRoom): void => {
  if (!room.isActive || room.status === 'MAINTENANCE' || room.status === 'OUT_OF_SERVICE') {
    throw new HttpError(400, `Room ${room.roomNumber} is out of use for maintenance. Please choose another room.`);
  }
  if (room.status === 'OCCUPIED') {
    throw new HttpError(409, `Room ${room.roomNumber} is occupied by another guest.`);
  }
  if (room.cleanStatus === 'DIRTY' || room.status === 'DIRTY' || room.status === 'CLEANING') {
    throw new HttpError(400, `Room ${room.roomNumber} is not clean yet. Housekeeping must finish it before check-in.`);
  }
};

export const checkIn = async (
  reservation: IReservation,
  roomId: string | Types.ObjectId | undefined,
  options: { keyCards?: number; staffId?: Types.ObjectId } = {}
): Promise<{ stay: IStay; room: IRoom }> => {
  const today = hotelDay();

  if (reservation.status === 'CHECKED_IN') throw new HttpError(400, 'This guest is already checked in.');
  if (reservation.status !== 'CONFIRMED' && reservation.status !== 'PENDING') {
    throw new HttpError(400, `This booking is ${reservation.status.replace('_', ' ').toLowerCase()} and cannot be checked in.`);
  }
  if (hotelDay(reservation.checkInDate) > today) {
    throw new HttpError(400, `This booking starts on ${dayKey(reservation.checkInDate)}. It can be checked in on that day.`);
  }
  if (hotelDay(reservation.checkOutDate) <= today) {
    throw new HttpError(400, 'The departure date of this booking has passed. Please make a new booking.');
  }

  const targetRoomId = roomId || reservation.assignedRoom;
  if (!targetRoomId) throw new HttpError(400, 'Please choose a room for this guest.');

  const room = await Room.findById(targetRoomId);
  if (!room) throw new HttpError(404, 'Room not found.');
  assertRoomReady(room);

  const free = await AvailabilityService.isRoomAvailable(
    String(room._id),
    today,
    reservation.checkOutDate,
    String(reservation._id)
  );
  if (!free) {
    throw new HttpError(409, `Room ${room.roomNumber} is booked for another guest during these dates.`);
  }

  // Take the room in one step, so two receptionists cannot give it to two guests.
  const taken = await Room.findOneAndUpdate(
    { _id: room._id, status: { $in: ['AVAILABLE', 'RESERVED'] } },
    { $set: { status: 'OCCUPIED', currentReservation: reservation._id }, $unset: { currentStay: 1 } },
    { new: true }
  );
  if (!taken) throw new HttpError(409, `Room ${room.roomNumber} was just taken. Please choose another room.`);

  try {
    const folio = await FolioService.ensureFolio(reservation, room._id as Types.ObjectId);
    const stay = await Stay.create({
      reservation: reservation._id,
      guest: (reservation.guest as any)?._id || reservation.guest,
      room: room._id,
      roomType: room.roomType,
      checkInTime: new Date(),
      scheduledCheckOut: reservation.checkOutDate,
      guestAccessCode: newPasscode(),
      guestAccessCodeExpiresAt: passcodeExpiry(reservation.checkOutDate),
      keyCardsIssued: options.keyCards || 1,
      folio: folio._id,
      status: 'IN_HOUSE',
      roomHistory: [{ room: room._id, from: new Date(), reason: 'Check-in', changedBy: options.staffId }]
    });

    taken.currentStay = stay._id as Types.ObjectId;
    await taken.save();

    const previousRoom = reservation.assignedRoom;
    reservation.status = 'CHECKED_IN';
    reservation.assignedRoom = room._id as Types.ObjectId;
    reservation.stayRef = stay._id as Types.ObjectId;
    await reservation.save();

    folio.stay = stay._id as Types.ObjectId;
    folio.room = room._id as Types.ObjectId;
    await folio.save();
    await FolioService.recalculateFolio(folio._id as Types.ObjectId);

    if (previousRoom && String(previousRoom) !== String(room._id)) {
      await Room.updateOne(
        { _id: previousRoom, status: 'RESERVED', currentReservation: reservation._id },
        { $set: { status: 'AVAILABLE' }, $unset: { currentReservation: 1 } }
      );
    }
    await Guest.updateOne({ _id: stay.guest }, { $inc: { totalStays: 1 }, $set: { lastStayDate: new Date() } });

    return { stay, room: taken };
  } catch (error) {
    // Give the room back if the stay could not be created
    if (reservation.status !== 'CHECKED_IN') {
      await Room.updateOne({ _id: room._id }, { $set: { status: 'AVAILABLE' }, $unset: { currentReservation: 1, currentStay: 1 } });
    }
    throw error;
  }
};

/** Finish a stay: end portal access, mark the room dirty and send it to housekeeping. */
export const finishStay = async (stay: IStay) => {
  const folio = stay.folio ? await FolioService.recalculateFolio(stay.folio) : null;

  // Only one request may finish the stay; a second click or a Chapa callback finds it done.
  const finished = await Stay.findOneAndUpdate(
    { _id: stay._id, status: 'IN_HOUSE' },
    {
      $set: { status: 'CHECKED_OUT', actualCheckOutTime: new Date(), guestAccessCodeExpiresAt: new Date(), 'roomHistory.$[open].to': new Date() },
      $unset: { guestAccessCode: 1 }
    },
    { new: true, arrayFilters: [{ 'open.to': { $exists: false } }] }
  ).populate('guest');
  const room = await Room.findById(stay.room);
  if (!finished) return { stay, folio, room, alreadyFinished: true };

  await Promise.all([
    RestaurantOrder.updateMany(
      { stay: stay._id, chargedToRoom: true, status: { $nin: ['CANCELLED', 'PAID'] } },
      { status: 'PAID', paidAt: new Date() }
    ),
    GuestServiceRequest.updateMany(
      { stay: stay._id, status: { $in: ['PENDING', 'IN_PROGRESS'] }, category: { $ne: 'MAINTENANCE' } },
      { status: 'COMPLETED', completedAt: new Date() }
    ),
    Reservation.updateOne({ _id: stay.reservation }, { status: 'CHECKED_OUT' }),
    Guest.updateOne({ _id: stay.guest }, { $inc: { totalSpend: folio?.paidTotal || 0 } })
  ]);

  if (room) {
    room.status = 'DIRTY';
    room.cleanStatus = 'DIRTY';
    room.currentStay = undefined;
    room.currentReservation = undefined;
    await room.save();
    await queueCleaning(
      room._id as Types.ObjectId,
      'DEPARTURE_CLEAN',
      `Clean after check-out of ${(finished.guest as any)?.fullName || 'guest'}`
    );
  }

  return { stay: finished, folio, room, alreadyFinished: false };
};

/** Email the room passcode. Returns the address it went to, or null when nothing was sent. */
export const emailPasscode = async (
  stay: IStay,
  room: IRoom,
  options: { toEmail?: string; clientUrl?: string } = {}
): Promise<{ sentTo: string | null; address?: string }> => {
  const [guest, settings, fullRoom] = await Promise.all([
    Guest.findById((stay.guest as any)?._id || stay.guest),
    HotelSettings.findOne(),
    Room.findById(room._id).populate('roomType')
  ]);
  const address = options.toEmail || guest?.email;
  // Walk-in guests without an email have a placeholder address that nobody reads
  if (!address || address.endsWith('@hotel.guest') || !stay.guestAccessCode) return { sentTo: null };

  try {
    const result = await EmailService.sendInRoomPasscodeEmail({
      toEmail: address,
      guestName: (guest as any)?.fullName || 'Guest',
      roomNumber: room.roomNumber,
      roomType: (fullRoom?.roomType as any)?.name || 'Room',
      passcode: stay.guestAccessCode,
      checkOutDate: stay.scheduledCheckOut,
      wifiSsid: settings?.wifiSsid || '',
      wifiPassword: settings?.wifiPassword || '',
      hotelPhone: settings?.contact?.phone || '+251 11 667 8000',
      clientUrl: options.clientUrl
    });
    return { sentTo: result.success ? address : null, address };
  } catch (error) {
    console.error('[EMAIL] Passcode email failed:', error);
    return { sentTo: null, address };
  }
};
