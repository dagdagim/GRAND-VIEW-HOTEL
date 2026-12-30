import { Response } from 'express';
import { and, asc, desc, eq, gt, inArray, isNull, lte, ne } from 'drizzle-orm';
import {
  changeRoomPlan,
  db,
  folios,
  guestServiceRequests,
  HousekeepingTask,
  housekeepingTasks,
  reservations,
  restaurantOrders,
  Room,
  rooms,
  stayRooms,
  stays,
  transaction,
  users
} from '../db/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { AvailabilityService } from '../services/availabilityService.js';
import { ChapaService } from '../services/chapaService.js';
import { Bill, FolioService } from '../services/folioService.js';
import { orderParts } from '../services/orderService.js';
import { PaymentService } from '../services/paymentService.js';
import { emptyRoomStatus, holdsRoom, queueCleaning, syncReservedRooms } from '../services/roomService.js';
import { getSettings } from '../services/settingsService.js';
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
import { round2 } from '../utils/pricing.js';

const PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
const PAYMENT_METHODS = ['CASH', 'CREDIT_CARD', 'TELEBIRR', 'BANK_TRANSFER', 'CHAPA'];
const STAFF = { columns: { _id: true, name: true, email: true, role: true } } as const;
const birr = (amount: number): string => `ETB ${amount.toLocaleString('en-US')}`;

/** Guests due today or late, and guests who should have left by today. */
export const getTodaysMovements = async () => {
  const today = hotelDay();
  const parts = { guest: true, roomType: true, assignedRoom: true, stay: { columns: { _id: true } } } as const;
  const [arrivals, departures] = await Promise.all([
    db().query.reservations.findMany({
      where: and(
        inArray(reservations.status, ['CONFIRMED', 'PENDING']),
        lte(reservations.checkInDate, today),
        gt(reservations.checkOutDate, today),
        holdsRoom()
      ),
      with: parts,
      orderBy: asc(reservations.checkInDate)
    }),
    db().query.reservations.findMany({
      where: and(eq(reservations.status, 'CHECKED_IN'), lte(reservations.checkOutDate, today)),
      with: parts,
      orderBy: asc(reservations.checkOutDate)
    })
  ]);
  return { arrivals, departures };
};

export const getFrontDeskBoard = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    await syncReservedRooms();
    const [allRooms, { arrivals, departures }, guestRequests] = await Promise.all([
      db().query.rooms.findMany({
        where: eq(rooms.isActive, true),
        with: {
          roomType: true,
          currentStay: { with: { guest: true, reservation: true, folio: true } },
          currentReservation: { with: { guest: true } }
        },
        orderBy: [asc(rooms.floor), asc(rooms.roomNumber)]
      }),
      getTodaysMovements(),
      db().query.guestServiceRequests.findMany({
        where: inArray(guestServiceRequests.status, ['PENDING', 'IN_PROGRESS']),
        with: { room: true, assignedStaff: STAFF },
        orderBy: desc(guestServiceRequests.createdAt),
        limit: 50
      })
    ]);

    const floors: Record<number, typeof allRooms> = {};
    const statusCounts: Record<string, number> = {
      AVAILABLE: 0,
      OCCUPIED: 0,
      RESERVED: 0,
      CLEANING: 0,
      DIRTY: 0,
      MAINTENANCE: 0,
      OUT_OF_SERVICE: 0,
      TOTAL: allRooms.length
    };
    for (const room of allRooms) {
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
    const { stay, room, reservation } = await checkIn(String(reservationId || ''), {
      roomId,
      keyCards: Number(keyCardsIssued) || 1,
      staffId: req.user?._id
    });
    const { sentTo, guestName } = await emailPasscode(stay);

    await logAuditAction(
      req,
      'CHECK_IN_GUEST',
      'Stay',
      stay._id,
      `Checked in ${guestName} to Room ${room.roomNumber} (Booking #${reservation.bookingNumber})`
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
    const amount = round2(Number(req.body.paidAmount) || 0);

    const stay = await db().query.stays.findFirst({
      where: eq(stays._id, String(stayId || '')),
      with: { guest: true, room: true, folio: { columns: { _id: true } } }
    });
    if (!stay) throw new HttpError(404, 'Stay not found.');
    if (stay.status === 'CHECKED_OUT') throw new HttpError(400, 'This guest has already checked out.');
    if (!stay.folio) throw new HttpError(400, 'This stay has no bill. Please contact a manager.');
    if (amount < 0) throw new HttpError(400, 'The payment cannot be negative.');
    if (!PAYMENT_METHODS.includes(paymentMethod)) throw new HttpError(400, 'Please choose a payment method.');

    const { guest } = stay;
    const { roomNumber } = stay.room;
    const folioId = stay.folio._id;
    const isManager = ['SUPER_ADMIN', 'HOTEL_MANAGER'].includes(req.user?.role || '');
    const payment = { folioId, reservationId: stay.reservationId, guestId: guest._id, amount, paymentMethod, processedById: req.user?._id };

    /** The bill as it is now, when this payment is enough to leave. */
    const billToSettle = async (): Promise<Bill> => {
      const bill = await FolioService.recalculateFolio(folioId);
      if (amount > Math.max(0, bill.balance) + 0.01) {
        throw new HttpError(400, `The payment is more than the balance of ${birr(Math.max(0, bill.balance))}.`);
      }
      const leftToPay = round2(bill.balance - amount);
      if (leftToPay > 0 && !(allowUnpaid && isManager)) {
        throw new HttpError(
          409,
          `${birr(leftToPay)} would still be unpaid. Take the full balance, or ask a manager to check out with a balance.`,
          { code: 'BALANCE_DUE', balanceDue: bill.balance }
        );
      }
      return bill;
    };

    if (paymentMethod === 'CHAPA' && amount > 0) {
      await billToSettle();
      const txRef = `tx-co-${roomNumber}-${Date.now()}`;
      const session = await ChapaService.initializeTransaction({
        amount,
        currency: 'ETB',
        email: guest.email,
        firstName: guest.firstName,
        lastName: guest.lastName,
        phone: guest.phone,
        txRef,
        callbackUrl: `${serverUrl()}/api/public/chapa/callback/${txRef}`,
        returnUrl: `${clientUrlFor(req)}/pms/front-desk?chapa_checkout=success&tx_ref=${txRef}&stayId=${stay._id}`,
        title: 'Grand View Hotel',
        description: `Check-out Room ${roomNumber}`
      });
      await PaymentService.startPayment({
        ...payment,
        transactionId: txRef,
        notes: `Check-out payment for Room ${roomNumber}`,
        metadata: { isCheckout: true, stayId: stay._id, roomNumber }
      });
      res.json({
        success: true,
        requiresRedirect: true,
        checkoutUrl: session.checkoutUrl,
        txRef,
        stayId: stay._id,
        amount,
        roomNumber,
        guestName: guest.fullName
      });
      return;
    }

    // Payment and check-out are saved together, so a double click cannot take the money twice
    const { folio } = await changeRoomPlan(async () => {
      await billToSettle();
      if (amount > 0) await PaymentService.recordPayment({ ...payment, notes: 'Check-out payment' });
      const result = await finishStay(stay._id);
      if (result.alreadyFinished) throw new HttpError(400, 'This guest has already checked out.');
      return result;
    });
    await logAuditAction(
      req,
      'CHECK_OUT_GUEST',
      'Stay',
      stay._id,
      `Checked out ${guest.fullName} from Room ${roomNumber}. Balance left: ${birr(folio.balance)}`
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

    const stay = await db().query.stays.findFirst({
      where: eq(stays._id, String(payment!.metadata?.stayId || '')),
      with: { room: true }
    });
    if (!stay) throw new HttpError(404, 'The stay for this payment was not found.');
    const roomNumber = payment!.metadata?.roomNumber || stay.room.roomNumber;

    if (stay.status === 'IN_HOUSE') {
      const folio = await FolioService.recalculateFolio(payment!.folioId);
      if (folio.balance > 0) {
        res.json({
          verified: true,
          checkedOut: false,
          message: `The payment was received, but ${birr(folio.balance)} was added to the bill since. Please take it and check out again.`
        });
        return;
      }
      await finishStay(stay._id);
    }

    await logAuditAction(req, 'CHECK_OUT_GUEST', 'Stay', stay._id, `Checked out Room ${roomNumber} with Chapa (${txRef})`);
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
    const { stayId, newRoomId } = req.body;
    const reason = String(req.body.reason || '').trim() || 'Guest request';

    const { stay, oldRoom, newRoom } = await changeRoomPlan(async () => {
      const current = await db().query.stays.findFirst({
        where: and(eq(stays._id, String(stayId || '')), eq(stays.status, 'IN_HOUSE')),
        with: { room: true }
      });
      if (!current) throw new HttpError(404, 'This guest is not in house.');
      const room = await db().query.rooms.findFirst({ where: eq(rooms._id, String(newRoomId || '')) });
      if (!room) throw new HttpError(404, 'Please choose the new room.');
      if (room._id === current.roomId) throw new HttpError(400, 'The guest is already in this room.');
      assertRoomReady(room);

      const today = hotelDay();
      const lastDay = current.scheduledCheckOut > today ? current.scheduledCheckOut : addDays(today, 1);
      if (!(await AvailabilityService.isRoomAvailable(room._id, today, lastDay, current.reservationId))) {
        throw new HttpError(409, `Room ${room.roomNumber} is booked for another guest during this stay.`);
      }

      const now = new Date();
      const roomId = room._id;
      const [moved] = await db()
        .update(stays)
        .set({ roomId, roomTypeId: room.roomTypeId })
        .where(eq(stays._id, current._id))
        .returning();
      await db().update(stayRooms).set({ to: now }).where(and(eq(stayRooms.stayId, current._id), isNull(stayRooms.to)));
      await db().insert(stayRooms).values({ stayId: current._id, roomId, from: now, reason, changedById: req.user?._id });
      await db().update(reservations).set({ assignedRoomId: roomId }).where(eq(reservations._id, current.reservationId));
      await db().update(folios).set({ roomId }).where(eq(folios.reservationId, current.reservationId));
      // Open requests and orders must reach the guest in the new room
      await db()
        .update(guestServiceRequests)
        .set({ roomId, roomNumber: room.roomNumber })
        .where(
          and(
            eq(guestServiceRequests.stayId, current._id),
            inArray(guestServiceRequests.status, ['PENDING', 'IN_PROGRESS']),
            ne(guestServiceRequests.category, 'MAINTENANCE')
          )
        );
      await db()
        .update(restaurantOrders)
        .set({ roomId })
        .where(and(eq(restaurantOrders.stayId, current._id), inArray(restaurantOrders.status, ['NEW', 'PREPARING', 'READY'])));

      await db()
        .update(rooms)
        .set({ status: 'OCCUPIED', currentStayId: current._id, currentReservationId: current.reservationId })
        .where(eq(rooms._id, roomId));
      const status = await emptyRoomStatus({ _id: current.roomId, cleanStatus: 'DIRTY' });
      await db()
        .update(rooms)
        .set({ cleanStatus: 'DIRTY', status, currentStayId: null, currentReservationId: null })
        .where(eq(rooms._id, current.roomId));
      await queueCleaning(current.roomId, 'DEPARTURE_CLEAN', `Clean after the guest moved to Room ${room.roomNumber}`);
      return { stay: moved, oldRoom: current.room, newRoom: room };
    });

    await logAuditAction(
      req,
      'ROOM_TRANSFER',
      'Stay',
      stay._id,
      `Moved guest from Room ${oldRoom.roomNumber} to Room ${newRoom.roomNumber}. Reason: ${reason}`
    );
    res.json({ message: `The guest was moved from Room ${oldRoom.roomNumber} to Room ${newRoom.roomNumber}.`, stay });
  } catch (error) {
    sendError(res, error);
  }
};

/** The in-house stay of a room, for the room card and passcode tools. */
const findRoomStay = async (roomNumber: string) => {
  const found = await db().query.rooms.findFirst({
    where: and(eq(rooms.roomNumber, roomNumber), eq(rooms.isActive, true)),
    with: { roomType: true, currentStay: { with: { guest: true } } }
  });
  if (!found) throw new HttpError(404, 'Room not found.');
  const { currentStay, ...room } = found;
  return { room, stay: currentStay?.status === 'IN_HOUSE' ? currentStay : null };
};
type RoomStay = NonNullable<Awaited<ReturnType<typeof findRoomStay>>['stay']>;

/** Give a stay a new passcode; the old one stops working. */
const renewPasscode = async (stay: RoomStay): Promise<RoomStay> => {
  const access = { guestAccessCode: newPasscode(), guestAccessCodeExpiresAt: passcodeExpiry(stay.scheduledCheckOut) };
  await db().update(stays).set(access).where(eq(stays._id, stay._id));
  return { ...stay, ...access };
};

const describeAccess = (stay: RoomStay) => ({
  stayId: stay._id,
  guestName: stay.guest.fullName,
  guestEmail: stay.guest.email.endsWith('@hotel.guest') ? '' : stay.guest.email,
  checkInTime: stay.checkInTime,
  scheduledCheckOut: stay.scheduledCheckOut,
  guestAccessCode: stay.guestAccessCode,
  guestAccessCodeExpiresAt: passcodeExpiry(stay.scheduledCheckOut),
  isExpired: isPasscodeExpired(stay),
  doNotDisturb: stay.doNotDisturb
});

export const getRoomPortalDetails = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const [{ room, stay }, settings] = await Promise.all([findRoomStay(req.params.roomNumber), getSettings()]);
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
        wifiSsid: settings.wifiSsid,
        wifiPassword: settings.wifiPassword,
        hotelPhone: settings.contact.phone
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

    const access = describeAccess(await renewPasscode(stay));
    await logAuditAction(req, 'REGENERATE_ROOM_PASSCODE', 'Stay', stay._id, `New portal passcode for Room ${room.roomNumber}`);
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
    const { stay: found } = await findRoomStay(req.params.roomNumber);
    if (!found) throw new HttpError(400, 'There is no checked-in guest in this room.');
    const stay = found.guestAccessCode ? found : await renewPasscode(found);

    const toEmail = typeof req.body.customEmail === 'string' ? req.body.customEmail.trim() : '';
    const { sentTo, address } = await emailPasscode(stay, { toEmail, clientUrl: clientUrlFor(req) });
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

type GuestRequest = typeof guestServiceRequests.$inferSelect;

export const listGuestRequests = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status, category } = req.query;
    const requests = await db().query.guestServiceRequests.findMany({
      where: and(
        status && status !== 'ALL' ? eq(guestServiceRequests.status, status as GuestRequest['status']) : undefined,
        category && category !== 'ALL' ? eq(guestServiceRequests.category, category as GuestRequest['category']) : undefined
      ),
      with: { room: true, stay: true, assignedStaff: STAFF },
      orderBy: desc(guestServiceRequests.createdAt),
      limit: 50
    });
    res.json({ requests });
  } catch (error) {
    sendError(res, error);
  }
};

export const dispatchGuestRequestToHousekeeping = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { assignedStaffId, staffNotes, priority } = req.body;
    const staff = assignedStaffId
      ? await db().query.users.findFirst({ where: and(eq(users._id, String(assignedStaffId)), eq(users.isActive, true)) })
      : undefined;
    if (assignedStaffId && !staff) throw new HttpError(400, 'Please choose an active staff member.');

    const { request, task } = await transaction(async () => {
      const [current] = await db().select().from(guestServiceRequests).where(eq(guestServiceRequests._id, req.params.id)).for('update');
      if (!current) throw new HttpError(404, 'Guest request not found.');
      if (current.status === 'COMPLETED' || current.status === 'CANCELLED') {
        throw new HttpError(400, 'This request is already finished.');
      }
      const urgency: GuestRequest['priority'] = PRIORITIES.includes(priority) ? priority : current.priority;
      const existing = current.housekeepingTaskId
        ? await db().query.housekeepingTasks.findFirst({ where: eq(housekeepingTasks._id, current.housekeepingTaskId) })
        : undefined;
      const wish = `${current.item}${current.specialInstructions ? `. Guest: ${current.specialInstructions}` : ''}`;
      const notes = [existing ? existing.notes : wish, staffNotes && `Reception: ${staffNotes}`].filter(Boolean).join(' | ');
      const changes: Partial<HousekeepingTask> = { priority: urgency, notes };
      if (staff) {
        changes.assignedStaffId = staff._id;
        if (!existing || existing.stage === 'DIRTY') changes.stage = 'ASSIGNED';
      }

      const [saved] = existing
        ? await db().update(housekeepingTasks).set(changes).where(eq(housekeepingTasks._id, existing._id)).returning()
        : await db()
            .insert(housekeepingTasks)
            .values({
              ...changes,
              taskNumber: newCode('HK'),
              roomId: current.roomId,
              taskType: /clean/i.test(current.item) ? 'STAYOVER_CLEAN' : 'TOUCH_UP',
              guestServiceRequestId: current._id
            })
            .returning();
      const [sent] = await db()
        .update(guestServiceRequests)
        .set({
          status: 'IN_PROGRESS',
          priority: urgency,
          housekeepingTaskId: saved._id,
          ...(staff && { assignedStaffId: staff._id, assignedStaffName: staff.name })
        })
        .where(eq(guestServiceRequests._id, current._id))
        .returning();
      return { request: sent, task: saved };
    });

    const team = staff?.name || 'the housekeeping team';
    await logAuditAction(
      req,
      'DISPATCH_GUEST_REQUEST',
      'GuestServiceRequest',
      request._id,
      `Sent "${request.item}" for Room ${request.roomNumber} to ${team}`
    );
    res.json({ message: `Sent to ${team}: "${request.item}" for Room ${request.roomNumber}.`, request, task });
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
    const isDone = status === 'COMPLETED' || status === 'CANCELLED';

    const request = await transaction(async () => {
      const now = new Date();
      const [saved] = await db()
        .update(guestServiceRequests)
        .set({ status, ...(isDone && { completedAt: now, completedById: req.user?._id }) })
        .where(eq(guestServiceRequests._id, req.params.id))
        .returning();
      if (!saved) throw new HttpError(404, 'Guest request not found.');
      if (isDone && saved.housekeepingTaskId) {
        await db()
          .update(housekeepingTasks)
          .set({ stage: 'READY', completedAt: now })
          .where(and(eq(housekeepingTasks._id, saved.housekeepingTaskId), ne(housekeepingTasks.stage, 'READY')));
      }
      if (status === 'COMPLETED' && saved.category === 'HOUSEKEEPING' && /clean/i.test(saved.item)) {
        await db().update(rooms).set({ cleanStatus: 'CLEAN' }).where(eq(rooms._id, saved.roomId));
      }
      return saved;
    });

    await logAuditAction(
      req,
      'UPDATE_GUEST_REQUEST',
      'GuestServiceRequest',
      request._id,
      `"${request.item}" for Room ${request.roomNumber}: ${status}`
    );
    res.json({ message: `Request for Room ${request.roomNumber} is ${status.replace('_', ' ').toLowerCase()}.`, request });
  } catch (error) {
    sendError(res, error);
  }
};

export const getCheckOutSummary = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const stay = await db().query.stays.findFirst({
      where: eq(stays._id, req.params.stayId),
      with: { guest: true, room: true, roomType: true, reservation: true, folio: { columns: { _id: true } } }
    });
    if (!stay) throw new HttpError(404, 'Stay not found.');

    const folio = stay.folio && (await FolioService.recalculateFolio(stay.folio._id));
    const orders = await db().query.restaurantOrders.findMany({
      where: eq(restaurantOrders.stayId, stay._id),
      with: orderParts,
      orderBy: desc(restaurantOrders.createdAt)
    });
    const openOrders = orders.filter((order) => ['NEW', 'PREPARING', 'READY'].includes(order.status));

    res.json({
      status: 'success',
      data: {
        stay,
        guest: stay.guest,
        room: stay.room,
        reservation: stay.reservation,
        folio,
        restaurantOrders: orders,
        openOrdersCount: openOrders.length,
        balanceDue: folio?.balance || 0
      }
    });
  } catch (error) {
    sendError(res, error);
  }
};
