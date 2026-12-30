import { Response } from 'express';
import {
  Folio,
  GuestServiceRequest,
  HotelSettings,
  HousekeepingTask,
  IRoom,
  IStay,
  Reservation,
  RestaurantOrder,
  Room,
  Stay,
  User
} from '../models/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { AvailabilityService } from '../services/availabilityService.js';
import { ChapaService } from '../services/chapaService.js';
import { FolioService } from '../services/folioService.js';
import { PaymentService } from '../services/paymentService.js';
import { emptyRoomStatus, holdsRoom, queueCleaning, syncReservedRooms } from '../services/roomService.js';
import {
  assertRoomReady,
  checkIn,
  emailPasscode,
  finishStay,
  isPasscodeExpired,
  passcodeExpiry
} from '../services/stayService.js';
import { newCode, newPasscode } from '../utils/codes.js';
import { addDays, hotelDay } from '../utils/hotelTime.js';
import { clientUrlFor, HttpError, sendError, serverUrl } from '../utils/http.js';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const PAYMENT_METHODS = ['CASH', 'CREDIT_CARD', 'TELEBIRR', 'BANK_TRANSFER', 'CHAPA'];
const birr = (amount: number): string => `ETB ${amount.toLocaleString('en-US')}`;

/** Guests due today or late, and guests who should have left by today. */
export const getTodaysMovements = async () => {
  const today = hotelDay();
  const tomorrow = addDays(today, 1);
  const [arrivals, departures] = await Promise.all([
    Reservation.find({
      status: { $in: ['CONFIRMED', 'PENDING'] },
      checkInDate: { $lt: tomorrow },
      checkOutDate: { $gt: today },
      ...holdsRoom()
    })
      .populate('guest')
      .populate('roomType')
      .populate('assignedRoom')
      .sort({ checkInDate: 1 }),
    Reservation.find({ status: 'CHECKED_IN', checkOutDate: { $lt: tomorrow } })
      .populate('guest')
      .populate('roomType')
      .populate('assignedRoom')
      .sort({ checkOutDate: 1 })
  ]);
  return { arrivals, departures };
};

export const getFrontDeskBoard = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    await syncReservedRooms();
    const [rooms, { arrivals, departures }, guestRequests] = await Promise.all([
      Room.find({ isActive: true })
        .populate('roomType')
        .populate({
          path: 'currentStay',
          populate: [{ path: 'guest' }, { path: 'reservation' }, { path: 'folio' }]
        })
        .populate({ path: 'currentReservation', populate: [{ path: 'guest' }] })
        .sort({ floor: 1, roomNumber: 1 }),
      getTodaysMovements(),
      GuestServiceRequest.find({ status: { $in: ['PENDING', 'IN_PROGRESS'] } })
        .populate('room')
        .populate('assignedStaff', 'name email role')
        .sort({ createdAt: -1 })
        .limit(50)
    ]);

    const floors: Record<number, IRoom[]> = {};
    const statusCounts: Record<string, number> = {
      AVAILABLE: 0,
      OCCUPIED: 0,
      RESERVED: 0,
      CLEANING: 0,
      DIRTY: 0,
      MAINTENANCE: 0,
      OUT_OF_SERVICE: 0,
      TOTAL: rooms.length
    };
    for (const room of rooms) {
      (floors[room.floor] ||= []).push(room);
      statusCounts[room.status]++;
    }

    res.json({ floors, statusCounts, todayArrivals: arrivals, todayDepartures: departures, guestRequests });
  } catch (error) {
    sendError(res, error);
  }
};

export const checkInGuest = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { reservationId, roomId, keyCardsIssued } = req.body;
    const reservation = await Reservation.findById(reservationId).populate('guest');
    if (!reservation) throw new HttpError(404, 'Booking not found.');

    const { stay, room } = await checkIn(reservation, roomId, {
      keyCards: Number(keyCardsIssued) || 1,
      staffId: req.user?._id as any
    });
    const { sentTo } = await emailPasscode(stay, room);

    await logAuditAction(
      req,
      'CHECK_IN_GUEST',
      'Stay',
      String(stay._id),
      `Checked in ${(reservation.guest as any)?.fullName} to Room ${room.roomNumber} (Booking #${reservation.bookingNumber})`
    );
    res.json({
      message: `Checked in to Room ${room.roomNumber}.${sentTo ? ` The room passcode was emailed to ${sentTo}.` : ' Give the guest the passcode from the room card.'}`,
      stay,
      reservation,
      room,
      guestAccessCode: stay.guestAccessCode
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const checkOutGuest = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { stayId, paymentMethod = 'CASH', allowUnpaid } = req.body;
    const amount = Math.round((Number(req.body.paidAmount) || 0) * 100) / 100;

    const stay = await Stay.findById(stayId).populate('guest').populate('room');
    if (!stay) throw new HttpError(404, 'Stay not found.');
    if (stay.status === 'CHECKED_OUT') throw new HttpError(400, 'This guest has already checked out.');
    if (!stay.folio) throw new HttpError(400, 'This stay has no bill. Please contact a manager.');
    if (amount < 0) throw new HttpError(400, 'The payment cannot be negative.');
    if (!PAYMENT_METHODS.includes(paymentMethod)) throw new HttpError(400, 'Please choose a payment method.');

    const guest = stay.guest as any;
    const roomNumber = (stay.room as any)?.roomNumber;
    let folio = await FolioService.recalculateFolio(stay.folio);
    if (amount > Math.max(0, folio.balance) + 0.01) {
      throw new HttpError(400, `The payment is more than the balance of ${birr(Math.max(0, folio.balance))}.`);
    }

    const isManager = ['SUPER_ADMIN', 'HOTEL_MANAGER'].includes(req.user?.role || '');
    const leftToPay = Math.round((folio.balance - amount) * 100) / 100;
    if (leftToPay > 0 && !(allowUnpaid && isManager)) {
      throw new HttpError(
        409,
        `${birr(leftToPay)} would still be unpaid. Take the full balance, or ask a manager to check out with a balance.`,
        { code: 'BALANCE_DUE', balanceDue: folio.balance }
      );
    }

    if (paymentMethod === 'CHAPA' && amount > 0) {
      const txRef = `tx-co-${roomNumber}-${Date.now()}`;
      const session = await ChapaService.initializeTransaction({
        amount,
        currency: 'ETB',
        email: guest?.email,
        firstName: guest?.firstName || 'Guest',
        lastName: guest?.lastName || 'Guest',
        phone: guest?.phone,
        txRef,
        callbackUrl: `${serverUrl()}/api/public/chapa/callback/${txRef}`,
        returnUrl: `${clientUrlFor(req)}/pms/front-desk?chapa_checkout=success&tx_ref=${txRef}&stayId=${stay._id}`,
        title: 'Grand View Hotel',
        description: `Check-out Room ${roomNumber}`
      });
      await PaymentService.initializePayment({
        transactionId: txRef,
        folioId: String(folio._id),
        reservationId: String(stay.reservation),
        guestId: String(guest?._id),
        amount,
        paymentMethod: 'CHAPA',
        notes: `Check-out payment for Room ${roomNumber}`,
        processedBy: String(req.user?._id),
        metadata: { isCheckout: true, stayId: String(stay._id), roomNumber }
      });
      res.json({
        success: true,
        requiresRedirect: true,
        checkoutUrl: session.checkoutUrl,
        txRef,
        stayId: stay._id,
        amount,
        roomNumber,
        guestName: guest?.fullName
      });
      return;
    }

    if (amount > 0) {
      const payment = await PaymentService.initializePayment({
        folioId: String(folio._id),
        reservationId: String(stay.reservation),
        guestId: String(guest?._id),
        amount,
        paymentMethod,
        notes: 'Check-out payment',
        processedBy: String(req.user?._id)
      });
      await PaymentService.confirmPayment(String(payment._id));
      folio = await FolioService.recalculateFolio(stay.folio);
    }

    await finishStay(stay);
    await logAuditAction(
      req,
      'CHECK_OUT_GUEST',
      'Stay',
      String(stay._id),
      `Checked out ${guest?.fullName || 'guest'} from Room ${roomNumber}. Balance left: ${birr(folio.balance)}`
    );
    const refund = folio.balance < 0 ? ` The guest paid ${birr(-folio.balance)} too much: please refund it.` : '';
    const owed = folio.balance > 0 ? ` ${birr(folio.balance)} is still unpaid.` : '';
    res.json({
      message: `Room ${roomNumber} is checked out and sent to housekeeping.${refund}${owed}`,
      folio,
      balanceRemaining: folio.balance
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** Finish a check-out that was paid with Chapa. */
export const confirmChapaCheckout = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { txRef } = req.body;
    if (!txRef) throw new HttpError(400, 'The payment reference is missing.');

    const { verified, payment, message } = await ChapaService.verifyAndConfirmPayment(String(txRef));
    if (!verified) throw new HttpError(400, message);

    const stay = await Stay.findById(payment.metadata?.stayId).populate('room');
    if (!stay) throw new HttpError(404, 'The stay for this payment was not found.');
    const roomNumber = payment.metadata?.roomNumber || (stay.room as any)?.roomNumber;

    if (stay.status === 'IN_HOUSE') {
      const folio = await FolioService.recalculateFolio(payment.folio);
      if (folio.balance > 0) {
        res.json({
          verified: true,
          checkedOut: false,
          message: `The payment was received, but ${birr(folio.balance)} was added to the bill since. Please take it and check out again.`
        });
        return;
      }
      await finishStay(stay);
    }

    await logAuditAction(req, 'CHECK_OUT_GUEST', 'Stay', String(stay._id), `Checked out Room ${roomNumber} with Chapa (${txRef})`);
    res.json({
      verified: true,
      checkedOut: true,
      message: `Payment received. Room ${roomNumber} is checked out and sent to housekeeping.`
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const transferRoom = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { stayId, newRoomId, reason } = req.body;
    const stay = await Stay.findOne({ _id: stayId, status: 'IN_HOUSE' });
    if (!stay) throw new HttpError(404, 'This guest is not in house.');

    const [oldRoom, newRoom] = await Promise.all([Room.findById(stay.room), Room.findById(newRoomId)]);
    if (!newRoom) throw new HttpError(404, 'Please choose the new room.');
    if (String(newRoom._id) === String(stay.room)) throw new HttpError(400, 'The guest is already in this room.');
    assertRoomReady(newRoom);

    const today = hotelDay();
    const lastDay = stay.scheduledCheckOut > today ? stay.scheduledCheckOut : addDays(today, 1);
    if (!(await AvailabilityService.isRoomAvailable(String(newRoom._id), today, lastDay, String(stay.reservation)))) {
      throw new HttpError(409, `Room ${newRoom.roomNumber} is booked for another guest during this stay.`);
    }

    const taken = await Room.findOneAndUpdate(
      { _id: newRoom._id, status: { $in: ['AVAILABLE', 'RESERVED'] } },
      { $set: { status: 'OCCUPIED', currentStay: stay._id, currentReservation: stay.reservation } }
    );
    if (!taken) throw new HttpError(409, `Room ${newRoom.roomNumber} was just taken. Please choose another room.`);

    const now = new Date();
    const current = stay.roomHistory[stay.roomHistory.length - 1];
    if (current && !current.to) current.to = now;
    stay.roomHistory.push({ room: newRoom._id as any, from: now, reason: reason || 'Guest request', changedBy: req.user?._id as any });
    stay.room = newRoom._id as any;
    stay.roomType = newRoom.roomType;
    await stay.save();

    await Promise.all([
      Reservation.updateOne({ _id: stay.reservation }, { assignedRoom: newRoom._id }),
      Folio.updateOne({ _id: stay.folio }, { room: newRoom._id }),
      // Open requests and orders must reach the guest in the new room
      GuestServiceRequest.updateMany(
        { stay: stay._id, status: { $in: ['PENDING', 'IN_PROGRESS'] }, category: { $ne: 'MAINTENANCE' } },
        { room: newRoom._id, roomNumber: newRoom.roomNumber }
      ),
      RestaurantOrder.updateMany(
        { stay: stay._id, status: { $in: ['NEW', 'PREPARING', 'READY'] } },
        { room: newRoom._id }
      )
    ]);

    if (oldRoom) {
      oldRoom.cleanStatus = 'DIRTY';
      oldRoom.status = await emptyRoomStatus(oldRoom);
      oldRoom.currentStay = undefined;
      oldRoom.currentReservation = undefined;
      await oldRoom.save();
      await queueCleaning(oldRoom._id as any, 'DEPARTURE_CLEAN', `Clean after the guest moved to Room ${newRoom.roomNumber}`);
    }

    await logAuditAction(
      req,
      'ROOM_TRANSFER',
      'Stay',
      String(stay._id),
      `Moved guest from Room ${oldRoom?.roomNumber} to Room ${newRoom.roomNumber}. Reason: ${reason || 'Guest request'}`
    );
    res.json({ message: `The guest was moved from Room ${oldRoom?.roomNumber} to Room ${newRoom.roomNumber}.`, stay });
  } catch (error) {
    sendError(res, error);
  }
};

/** The in-house stay of a room, for the room card and passcode tools. */
const findRoomStay = async (roomNumber: string): Promise<{ room: IRoom; stay: IStay | null }> => {
  const room = await Room.findOne({ roomNumber, isActive: true }).populate('roomType');
  if (!room) throw new HttpError(404, 'Room not found.');
  const stay = room.currentStay
    ? await Stay.findOne({ _id: room.currentStay, status: 'IN_HOUSE' }).populate('guest')
    : null;
  return { room, stay };
};

const describeAccess = (stay: IStay) => {
  const guest = stay.guest as any;
  return {
    stayId: stay._id,
    guestName: guest?.fullName,
    guestEmail: guest?.email?.endsWith('@hotel.guest') ? '' : guest?.email,
    checkInTime: stay.checkInTime,
    scheduledCheckOut: stay.scheduledCheckOut,
    guestAccessCode: stay.guestAccessCode,
    guestAccessCodeExpiresAt: passcodeExpiry(stay.scheduledCheckOut),
    isExpired: isPasscodeExpired(stay),
    doNotDisturb: stay.doNotDisturb
  };
};

export const getRoomPortalDetails = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const [{ room, stay }, settings] = await Promise.all([findRoomStay(req.params.roomNumber), HotelSettings.findOne()]);
    res.json({
      status: 'success',
      data: {
        roomNumber: room.roomNumber,
        floor: room.floor,
        roomType: room.roomType,
        status: room.status,
        cleanStatus: room.cleanStatus,
        isOccupied: !!stay,
        activeStay: stay && describeAccess(stay),
        portalUrl: `/room/${room.roomNumber}`,
        wifiSsid: settings?.wifiSsid || '',
        wifiPassword: settings?.wifiPassword || '',
        hotelPhone: settings?.contact?.phone || ''
      }
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const regenerateRoomPasscode = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { room, stay } = await findRoomStay(req.params.roomNumber);
    if (!stay) throw new HttpError(400, 'There is no checked-in guest in this room.');

    stay.guestAccessCode = newPasscode();
    stay.guestAccessCodeExpiresAt = passcodeExpiry(stay.scheduledCheckOut);
    await stay.save();

    await logAuditAction(req, 'REGENERATE_ROOM_PASSCODE', 'Stay', String(stay._id), `New portal passcode for Room ${room.roomNumber}`);
    const access = describeAccess(stay);
    res.json({
      message: `Room ${room.roomNumber} has a new passcode. The old one no longer works.`,
      roomNumber: room.roomNumber,
      guestName: access.guestName,
      email: access.guestEmail,
      passcode: access.guestAccessCode,
      expiresAt: access.guestAccessCodeExpiresAt,
      isExpired: access.isExpired,
      portalUrl: `/room/${room.roomNumber}`
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const sendRoomPasscodeEmail = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { room, stay } = await findRoomStay(req.params.roomNumber);
    if (!stay) throw new HttpError(400, 'There is no checked-in guest in this room.');
    if (!stay.guestAccessCode) {
      stay.guestAccessCode = newPasscode();
      stay.guestAccessCodeExpiresAt = passcodeExpiry(stay.scheduledCheckOut);
      await stay.save();
    }

    const toEmail = typeof req.body.customEmail === 'string' ? req.body.customEmail.trim() : '';
    const { sentTo, address } = await emailPasscode(stay, room, { toEmail, clientUrl: clientUrlFor(req) });
    if (!sentTo && !address) throw new HttpError(400, 'This guest has no email address. Please type one.');

    res.json({
      status: sentTo ? 'success' : 'warning',
      emailDelivered: !!sentTo,
      message: sentTo
        ? `The passcode was emailed to ${sentTo}.`
        : 'The email could not be sent. Please give the guest the passcode yourself.',
      email: address,
      passcode: stay.guestAccessCode
    });
  } catch (error) {
    sendError(res, error);
  }
};

// ==================== GUEST REQUESTS ====================

export const listGuestRequests = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status, category } = req.query;
    const filter: Record<string, string> = {};
    if (status && status !== 'ALL') filter.status = String(status);
    if (category && category !== 'ALL') filter.category = String(category);

    const requests = await GuestServiceRequest.find(filter)
      .populate('room')
      .populate('stay')
      .populate('assignedStaff', 'name email role')
      .sort({ createdAt: -1 })
      .limit(50);
    res.json({ requests });
  } catch (error) {
    sendError(res, error);
  }
};

export const dispatchGuestRequestToHousekeeping = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { assignedStaffId, staffNotes, priority } = req.body;
    const request = await GuestServiceRequest.findById(req.params.id);
    if (!request) throw new HttpError(404, 'Guest request not found.');
    if (request.status === 'COMPLETED' || request.status === 'CANCELLED') {
      throw new HttpError(400, 'This request is already finished.');
    }

    const staff = assignedStaffId ? await User.findOne({ _id: assignedStaffId, isActive: true }) : null;
    if (assignedStaffId && !staff) throw new HttpError(400, 'Please choose an active staff member.');
    if (PRIORITIES.includes(priority)) request.priority = priority;
    request.status = 'IN_PROGRESS';
    if (staff) {
      request.assignedStaff = staff._id as any;
      request.assignedStaffName = staff.name;
    }

    const isCleaning = /clean/i.test(request.item);
    let task = request.housekeepingTask ? await HousekeepingTask.findById(request.housekeepingTask) : null;
    if (!task) {
      task = new HousekeepingTask({
        taskNumber: newCode('HK'),
        room: request.room,
        taskType: isCleaning ? 'STAYOVER_CLEAN' : 'TOUCH_UP',
        guestServiceRequest: request._id,
        notes: `${request.item}${request.specialInstructions ? `. Guest: ${request.specialInstructions}` : ''}`
      });
    }
    task.priority = request.priority;
    if (staff) task.assignedStaff = staff._id as any;
    if (staff && task.stage === 'DIRTY') task.stage = 'ASSIGNED';
    if (staffNotes) task.notes = [task.notes, `Reception: ${staffNotes}`].filter(Boolean).join(' | ');
    await task.save();

    request.housekeepingTask = task._id as any;
    await request.save();

    await logAuditAction(
      req,
      'DISPATCH_GUEST_REQUEST',
      'GuestServiceRequest',
      String(request._id),
      `Sent "${request.item}" for Room ${request.roomNumber} to ${staff?.name || 'the housekeeping team'}`
    );
    res.json({
      message: `Sent to ${staff?.name || 'the housekeeping team'}: "${request.item}" for Room ${request.roomNumber}.`,
      request,
      task
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const updateGuestRequestStatus = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status } = req.body;
    if (!['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'].includes(status)) {
      throw new HttpError(400, 'Unknown request status.');
    }
    const request = await GuestServiceRequest.findById(req.params.id);
    if (!request) throw new HttpError(404, 'Guest request not found.');

    request.status = status;
    if (status === 'COMPLETED' || status === 'CANCELLED') {
      request.completedAt = new Date();
      request.completedBy = req.user?._id as any;
      if (request.housekeepingTask) {
        await HousekeepingTask.updateOne(
          { _id: request.housekeepingTask, stage: { $ne: 'READY' } },
          { stage: 'READY', completedAt: new Date() }
        );
      }
      if (status === 'COMPLETED' && request.category === 'HOUSEKEEPING' && /clean/i.test(request.item)) {
        await Room.updateOne({ _id: request.room }, { cleanStatus: 'CLEAN' });
      }
    }
    await request.save();

    await logAuditAction(req, 'UPDATE_GUEST_REQUEST', 'GuestServiceRequest', String(request._id), `"${request.item}" for Room ${request.roomNumber}: ${status}`);
    res.json({ message: `Request for Room ${request.roomNumber} is ${status.replace('_', ' ').toLowerCase()}.`, request });
  } catch (error) {
    sendError(res, error);
  }
};

export const getCheckOutSummary = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const stay = await Stay.findById(req.params.stayId)
      .populate('guest')
      .populate('room')
      .populate('roomType')
      .populate('reservation');
    if (!stay) throw new HttpError(404, 'Stay not found.');

    if (stay.folio) await FolioService.recalculateFolio(stay.folio);
    const [folio, restaurantOrders] = await Promise.all([
      Folio.findById(stay.folio).populate('payments'),
      RestaurantOrder.find({ stay: stay._id }).sort({ createdAt: -1 })
    ]);
    const openOrders = restaurantOrders.filter((order) => ['NEW', 'PREPARING', 'READY'].includes(order.status));

    res.json({
      status: 'success',
      data: {
        stay,
        guest: stay.guest,
        room: stay.room,
        reservation: stay.reservation,
        folio,
        restaurantOrders,
        openOrdersCount: openOrders.length,
        balanceDue: folio?.balance || 0
      }
    });
  } catch (error) {
    sendError(res, error);
  }
};
