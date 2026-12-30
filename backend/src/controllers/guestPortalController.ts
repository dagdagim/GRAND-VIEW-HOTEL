import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { asc, desc, eq } from 'drizzle-orm';
import {
  auditLogs,
  db,
  guestServiceRequests,
  housekeepingTasks,
  maintenanceTickets,
  menuItems,
  NewNotification,
  notifications,
  orderItems,
  restaurantOrders,
  rooms,
  Stay,
  stays,
  transaction
} from '../db/index.js';
import { jwtSecret } from '../config/secrets.js';
import { findBill } from '../services/folioService.js';
import { placeOrder } from '../services/orderService.js';
import { getSettings } from '../services/settingsService.js';
import { isPasscodeExpired, passcodeExpiry } from '../services/stayService.js';
import { newCode } from '../utils/codes.js';
import { HttpError, sendError } from '../utils/http.js';

const findGuestStay = (stayId: string) =>
  db().query.stays.findFirst({
    where: eq(stays._id, stayId),
    with: { guest: true, room: true, roomType: true, folio: { columns: { _id: true } } }
  });
type GuestStay = NonNullable<Awaited<ReturnType<typeof findGuestStay>>>;

export interface AuthenticatedGuestRequest extends Request {
  /** Set by authenticateGuestSession, for every route behind it. */
  stay?: GuestStay;
}

const STAY_OVER = {
  error: 'Your stay has concluded and room access has expired. Thank you for staying with Grand View Hotel.',
  checkedOut: true
};

/** Only guests with a valid room session, and only while they are in house. */
export const authenticateGuestSession = async (
  req: AuthenticatedGuestRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    res.status(401).json({ error: 'Guest portal authorization required. Please scan your room QR code or enter your passcode.' });
    return;
  }
  let session: any;
  try {
    session = jwt.verify(token, jwtSecret());
  } catch {
    session = null;
  }
  if (session?.type !== 'GUEST_ROOM_PORTAL' || !session.stayId) {
    res.status(401).json({ error: 'Session expired or invalid. Please re-enter your room passcode.' });
    return;
  }

  try {
    const stay = await findGuestStay(String(session.stayId));
    if (!stay) {
      res.status(401).json({ error: 'Stay record not found.' });
    } else if (stay.status !== 'IN_HOUSE') {
      res.status(401).json(STAY_OVER);
    } else if (isPasscodeExpired(stay)) {
      res.status(401).json({
        error: 'Your room access passcode has expired. Please contact reception to extend your access.',
        expired: true
      });
    } else {
      req.stay = stay;
      next();
    }
  } catch (error) {
    sendError(res, error);
  }
};

const describeGuest = ({ guest }: GuestStay) => ({
  name: guest.fullName,
  email: guest.email,
  phone: guest.phone,
  vipTier: guest.vipLevel
});

const describeStay = (stay: Stay) => ({
  stayId: stay._id,
  checkInTime: stay.checkInTime,
  scheduledCheckOut: stay.scheduledCheckOut,
  doNotDisturb: stay.doNotDisturb,
  dayFinished: stay.dayFinished,
  dayFinishedAt: stay.dayFinishedAt,
  wakeUpCallTime: stay.wakeUpCallTime || '',
  turndownRequested: stay.turndownRequested,
  breakfastPreference: stay.breakfastPreference || '',
  dayFinishedNotes: stay.dayFinishedNotes || ''
});

const notify = async (notification: NewNotification): Promise<void> => {
  await db().insert(notifications).values(notification);
};

const logGuestAction = async (stay: GuestStay, action: string, resource: string, resourceId: string, details: string): Promise<void> => {
  await db().insert(auditLogs).values({ userName: stay.guest.fullName, action, resource, resourceId, details });
};

type NewRequest = Pick<typeof guestServiceRequests.$inferInsert, 'category' | 'item' | 'priority' | 'specialInstructions'>;

const saveRequest = async (stay: GuestStay, prefix: string, request: NewRequest) => {
  const [saved] = await db()
    .insert(guestServiceRequests)
    .values({
      ...request,
      requestNumber: newCode(prefix),
      stayId: stay._id,
      roomId: stay.roomId,
      roomNumber: stay.room.roomNumber,
      guestId: stay.guestId,
      guestName: stay.guest.fullName
    })
    .returning();
  return saved;
};

/** Sign in with the room number and the passcode given at check-in. */
export const loginRoomPortal = async (req: Request, res: Response): Promise<void> => {
  try {
    const roomNumber = String(req.body.roomNumber || '').trim();
    const passcode = String(req.body.passcode || '').trim();
    if (!roomNumber || !passcode) throw new HttpError(400, 'Room number and one-time passcode are required.');

    const room = await db().query.rooms.findFirst({ where: eq(rooms.roomNumber, roomNumber) });
    if (!room) throw new HttpError(404, `Room ${roomNumber} does not exist.`);
    if (room.status !== 'OCCUPIED' || !room.currentStayId) {
      throw new HttpError(400, `Room ${roomNumber} is not currently occupied. One-time passcodes are generated at front desk check-in.`);
    }

    const stay = await findGuestStay(room.currentStayId);
    if (stay?.status !== 'IN_HOUSE') throw new HttpError(401, 'No active in-house stay found for this room.');
    if (!stay.guestAccessCode || stay.guestAccessCode !== passcode) {
      throw new HttpError(401, 'Invalid room passcode. Please check your keycard sleeve or ask the front desk reception.');
    }
    if (isPasscodeExpired(stay)) {
      throw new HttpError(401, 'This room passcode has expired. Please ask reception for a fresh access code.');
    }

    // The session lasts as long as the room access; checking out ends it at once
    const secondsLeft = Math.floor((passcodeExpiry(stay.scheduledCheckOut).getTime() - Date.now()) / 1000);
    const token = jwt.sign({ type: 'GUEST_ROOM_PORTAL', stayId: stay._id, roomNumber }, jwtSecret(), {
      expiresIn: Math.max(60, secondsLeft)
    });
    res.json({
      status: 'success',
      message: `Welcome to Room ${roomNumber}, ${stay.guest.fullName}!`,
      token,
      guest: describeGuest(stay),
      stay: { ...describeStay(stay), roomNumber, roomTypeName: stay.roomType.name }
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const getStayInfo = async (req: AuthenticatedGuestRequest, res: Response): Promise<void> => {
  try {
    const stay = req.stay!;
    const settings = await getSettings();
    res.json({
      status: 'success',
      data: {
        guest: describeGuest(stay),
        room: {
          roomNumber: stay.room.roomNumber,
          floor: stay.room.floor,
          roomType: stay.roomType.name,
          description: stay.roomType.description,
          features: stay.roomType.amenities
        },
        stay: { ...describeStay(stay), status: stay.status },
        hotelInfo: {
          name: settings.hotelName,
          wifiSsid: settings.wifiSsid,
          wifiPassword: settings.wifiPassword,
          frontDeskPhone: settings.contact.phone,
          frontDeskExtension: '0',
          roomServiceExtension: '202',
          address: [settings.address.street, settings.address.city].filter(Boolean).join(', '),
          checkOutStandardTime: settings.operational.checkOutTime
        }
      }
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const toggleDoNotDisturb = async (req: AuthenticatedGuestRequest, res: Response): Promise<void> => {
  try {
    const doNotDisturb = !req.stay!.doNotDisturb;
    await db().update(stays).set({ doNotDisturb }).where(eq(stays._id, req.stay!._id));
    res.json({
      status: 'success',
      doNotDisturb,
      message: doNotDisturb
        ? 'Do Not Disturb activated. Our staff will not knock or service your room until toggled off.'
        : 'Do Not Disturb deactivated.'
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** The menu, grouped by category. */
export const getInRoomMenu = async (req: Request, res: Response): Promise<void> => {
  try {
    const items = await db().query.menuItems.findMany({
      where: eq(menuItems.isAvailable, true),
      with: { category: true },
      orderBy: asc(menuItems.name)
    });
    const categories: Record<string, typeof items> = {};
    for (const item of items) (categories[item.category.name] ||= []).push(item);
    res.json({ status: 'success', totalItems: items.length, categories });
  } catch (error) {
    sendError(res, error);
  }
};

/** Order food to the room, on the room bill. */
export const placeRoomServiceOrder = async (req: AuthenticatedGuestRequest, res: Response): Promise<void> => {
  try {
    const stay = req.stay!;
    const { roomNumber } = stay.room;
    const order = await transaction(async () => {
      const placed = await placeOrder({
        orderType: 'ROOM_SERVICE',
        items: req.body.items,
        notes: req.body.notes || `Room Service delivery to Room ${roomNumber}`,
        roomNumber
      });
      const { orderNumber, items, total, _id } = placed.order;
      await notify({
        title: `Room service: Room ${roomNumber}`,
        message: `Order ${orderNumber}: ${items.map((item) => `${item.quantity}x ${item.name}`).join(', ')}`,
        type: 'ROOM_CHARGED',
        referenceId: _id,
        referenceModel: 'RestaurantOrder',
        targetRoles: ['RESTAURANT_STAFF', 'HOTEL_MANAGER']
      });
      await logGuestAction(
        stay,
        'ROOM_SERVICE_ORDER',
        'RestaurantOrder',
        _id,
        `Placed Room Service order #${orderNumber} for Room ${roomNumber} (Total: ETB ${total})`
      );
      return placed.order;
    });
    res.status(201).json({
      status: 'success',
      message: `In-room dining order #${order.orderNumber} placed successfully! The kitchen is preparing your order.`,
      order
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** The guest's bill so far. */
export const getInRoomFolio = async (req: AuthenticatedGuestRequest, res: Response): Promise<void> => {
  try {
    const folio = req.stay!.folio && (await findBill(req.stay!.folio._id));
    if (!folio) throw new HttpError(404, 'Folio not found.');
    const { folioNumber, items, subtotal, taxTotal, serviceChargeTotal, discountTotal, grandTotal, paidTotal, balance, status } = folio;
    // Only what the guest needs: not the notes, references or staff behind a payment
    const payments = folio.payments
      .filter((payment) => payment.status === 'PAID' || payment.status === 'REFUNDED')
      .map(({ _id, transactionId, amount, paymentMethod, status: state, paidAt, refundAmount, createdAt }) => ({
        _id,
        transactionId,
        amount,
        paymentMethod,
        status: state,
        paidAt,
        refundAmount,
        createdAt
      }));
    res.json({
      status: 'success',
      data: {
        folioNumber,
        currency: 'ETB',
        items,
        payments,
        subtotal,
        taxTotal,
        serviceChargeTotal,
        discountTotal,
        grandTotal,
        paidTotal,
        balance,
        status
      }
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** Ask for housekeeping, a repair or help. The right team gets it on its own list. */
export const createServiceRequest = async (req: AuthenticatedGuestRequest, res: Response): Promise<void> => {
  try {
    const stay = req.stay!;
    const { category, priority = 'MEDIUM' } = req.body;
    const item = String(req.body.item || '').trim();
    const specialInstructions = String(req.body.specialInstructions || '').trim();
    if (!category || !item) throw new HttpError(400, 'Category and item name are required.');

    const { roomId } = stay;
    const { roomNumber } = stay.room;
    const guestName = stay.guest.fullName;
    const isCleaning = /clean/i.test(item);

    const request = await transaction(async () => {
      let saved = await saveRequest(stay, 'REQ', { category, item, priority, specialInstructions });

      if (category === 'HOUSEKEEPING') {
        const [task] = await db()
          .insert(housekeepingTasks)
          .values({
            taskNumber: newCode('HK'),
            roomId,
            taskType: isCleaning ? 'STAYOVER_CLEAN' : 'TOUCH_UP',
            priority: priority === 'URGENT' ? 'URGENT' : 'HIGH',
            stage: 'DIRTY',
            guestServiceRequestId: saved._id,
            notes: `Guest request from Room ${roomNumber}: ${item}. Notes: ${specialInstructions || 'None'}`
          })
          .returning();
        [saved] = await db()
          .update(guestServiceRequests)
          .set({ housekeepingTaskId: task._id })
          .where(eq(guestServiceRequests._id, saved._id))
          .returning();
        if (isCleaning) await db().update(rooms).set({ cleanStatus: 'DIRTY' }).where(eq(rooms._id, roomId));
      }

      if (category === 'MAINTENANCE') {
        await db()
          .insert(maintenanceTickets)
          .values({
            ticketNumber: newCode('MNT'),
            roomId,
            category: 'OTHER',
            priority: priority === 'URGENT' ? 'CRITICAL' : 'HIGH',
            status: 'OPEN',
            issueTitle: `Guest In-Room Defect: ${item}`,
            description: `Reported by Room ${roomNumber} guest (${guestName}): ${specialInstructions || item}`,
            reportedByName: guestName,
            guestServiceRequestId: saved._id
          });
      }

      const team = category === 'MAINTENANCE' ? ['MAINTENANCE'] : category === 'HOUSEKEEPING' ? ['HOUSEKEEPING'] : [];
      await notify({
        title: `Room ${roomNumber}: ${item}`,
        message: `${guestName} asked for this from the room page.${specialInstructions ? ` Note: ${specialInstructions}` : ''}`,
        type: category === 'MAINTENANCE' ? 'MAINTENANCE_ALERT' : 'ROOM_READY',
        referenceId: saved._id,
        referenceModel: 'GuestServiceRequest',
        targetRoles: ['RECEPTIONIST', 'HOTEL_MANAGER', ...team]
      });
      await logGuestAction(
        stay,
        'GUEST_SERVICE_REQUEST',
        'GuestServiceRequest',
        saved._id,
        `Guest in Room ${roomNumber} requested [${category}] ${item}`
      );
      return saved;
    });

    res.status(201).json({
      status: 'success',
      message: `Your request for "${item}" has been received. Our team will assist you promptly.`,
      request
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** The guest's own orders and requests, newest first. */
export const getMyOrdersAndRequests = async (req: AuthenticatedGuestRequest, res: Response): Promise<void> => {
  try {
    const stayId = req.stay!._id;
    const [orders, requests] = await Promise.all([
      db().query.restaurantOrders.findMany({
        where: eq(restaurantOrders.stayId, stayId),
        with: { items: { orderBy: asc(orderItems.line), with: { menuItem: true } } },
        orderBy: desc(restaurantOrders.createdAt)
      }),
      db().select().from(guestServiceRequests).where(eq(guestServiceRequests.stayId, stayId)).orderBy(desc(guestServiceRequests.createdAt))
    ]);
    res.json({ status: 'success', data: { orders, requests } });
  } catch (error) {
    sendError(res, error);
  }
};

export const requestExpressCheckout = async (req: AuthenticatedGuestRequest, res: Response): Promise<void> => {
  try {
    const stay = req.stay!;
    const { preferredTime, notes } = req.body;
    const { roomNumber } = stay.room;
    const request = await transaction(async () => {
      const saved = await saveRequest(stay, 'EXP', {
        category: 'EXPRESS_CHECKOUT',
        item: `Express Check-out Request (Target: ${preferredTime || '11:00 AM'})`,
        priority: 'HIGH',
        specialInstructions: notes || 'Guest requested express folio review and keycard handover.'
      });
      await notify({
        title: `Express check-out: Room ${roomNumber}`,
        message: `${stay.guest.fullName} would like to check out at ${preferredTime || '11:00'}. Please prepare the bill.`,
        type: 'UPCOMING_DEPARTURE',
        referenceId: stay._id,
        referenceModel: 'Stay',
        targetRoles: ['RECEPTIONIST', 'HOTEL_MANAGER']
      });
      await logGuestAction(
        stay,
        'EXPRESS_CHECKOUT_REQUEST',
        'GuestServiceRequest',
        saved._id,
        `Guest in Room ${roomNumber} submitted an express check-out notification.`
      );
      return saved;
    });
    res.json({
      status: 'success',
      message: 'Express check-out notice sent to Front Desk. Your final invoice is being prepared.',
      request
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** Whether a room has a guest, for the sign-in page behind the QR code. */
export const getRoomPublicStatus = async (req: Request, res: Response): Promise<void> => {
  try {
    const roomNumber = req.params.roomNumber.trim();
    const room = await db().query.rooms.findFirst({ where: eq(rooms.roomNumber, roomNumber) });
    if (!room) throw new HttpError(404, `Room ${roomNumber} does not exist.`);
    const isOccupied = room.status === 'OCCUPIED' && !!room.currentStayId;
    res.json({
      status: 'success',
      roomNumber,
      isOccupied,
      roomStatus: room.status,
      message: isOccupied
        ? 'Room is currently occupied with an active stay.'
        : 'Room is currently checked out / unoccupied. Guest portal access is only active during an in-house stay.'
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** Good night: wake-up call, turndown, breakfast and do not disturb, all in one message to reception. */
export const placeDayFinished = async (req: AuthenticatedGuestRequest, res: Response): Promise<void> => {
  try {
    const { enableDnd = true, turndownItem = 'Extra mineral water & fresh linens' } = req.body;
    const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
    const wakeUpCallTime = text(req.body.wakeUpCallTime);
    const breakfastPreference = text(req.body.breakfastPreference);
    const dayFinishedNotes = text(req.body.notes);
    const turndownRequested = Boolean(req.body.turndownRequested);

    const stay = req.stay!;
    const { roomNumber } = stay.room;
    const guestName = stay.guest.fullName;

    const { night, request } = await transaction(async () => {
      const [updated] = await db()
        .update(stays)
        .set({
          dayFinished: true,
          dayFinishedAt: new Date(),
          wakeUpCallTime,
          turndownRequested,
          breakfastPreference,
          dayFinishedNotes,
          ...(enableDnd && { doNotDisturb: true })
        })
        .where(eq(stays._id, stay._id))
        .returning();

      const saved = await saveRequest(stay, 'DAY', {
        category: 'DAY_FINISHED',
        item: wakeUpCallTime ? `Good night, wake-up call at ${wakeUpCallTime}` : 'Good night, no wake-up call',
        priority: wakeUpCallTime || turndownRequested ? 'HIGH' : 'MEDIUM',
        specialInstructions: [
          `Do Not Disturb: ${enableDnd ? 'Active' : 'Off'}`,
          `Wake-Up Call: ${wakeUpCallTime || 'None'}`,
          turndownRequested && `Turndown Requested: Yes (${turndownItem})`,
          breakfastPreference && `Tomorrow Breakfast: ${breakfastPreference}`,
          dayFinishedNotes && `Guest Note: ${dayFinishedNotes}`
        ]
          .filter(Boolean)
          .join(' | ')
      });

      if (turndownRequested) {
        await db()
          .insert(housekeepingTasks)
          .values({
            taskNumber: newCode('HK'),
            roomId: stay.roomId,
            taskType: 'TURNDOWN',
            priority: 'HIGH',
            stage: 'DIRTY',
            guestServiceRequestId: saved._id,
            notes: `Evening Turndown for Room ${roomNumber} (${guestName}): ${turndownItem}. Notes: ${dayFinishedNotes || 'None'}`
          });
      }

      const wishes = [
        wakeUpCallTime ? `Wake-up call at ${wakeUpCallTime}.` : 'No wake-up call.',
        enableDnd && 'Do not disturb is on.',
        turndownRequested && 'Wants evening room service and water.',
        breakfastPreference && `${breakfastPreference}.`,
        dayFinishedNotes && `Note: ${dayFinishedNotes}`
      ];
      await notify({
        title: `Good night: Room ${roomNumber}`,
        message: `${guestName} is going to sleep. ${wishes.filter(Boolean).join(' ')}`,
        type: 'GUEST_DAY_FINISHED',
        referenceId: stay._id,
        referenceModel: 'Stay',
        targetRoles: ['RECEPTIONIST', 'HOTEL_MANAGER']
      });
      await logGuestAction(
        stay,
        'GUEST_DAY_FINISHED',
        'Stay',
        stay._id,
        `Guest in Room ${roomNumber} marked day as finished. Wake-up: ${wakeUpCallTime || 'None'}. DND: ${enableDnd ? 'ON' : 'OFF'}.`
      );
      return { night: updated, request: saved };
    });

    const { stayId, checkInTime, scheduledCheckOut, ...state } = describeStay(night);
    res.json({
      status: 'success',
      message: `Day marked as finished! Good night, ${guestName}. Front Desk and Reception have been notified.`,
      ...state,
      request
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** Back to day mode, for a guest who is up again. */
export const reopenDay = async (req: AuthenticatedGuestRequest, res: Response): Promise<void> => {
  try {
    const stay = req.stay!;
    await db().update(stays).set({ dayFinished: false }).where(eq(stays._id, stay._id));
    await logGuestAction(stay, 'GUEST_RESUMED_DAY', 'Stay', stay._id, `Guest in Room ${stay.room.roomNumber} resumed/reopened their day.`);
    res.json({ status: 'success', message: 'Day resumed! In-room daytime services and concierge are active.', dayFinished: false });
  } catch (error) {
    sendError(res, error);
  }
};
