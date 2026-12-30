import { Response } from 'express';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import {
  db,
  menuItems,
  orderItems,
  RestaurantOrder,
  restaurantCategories,
  restaurantOrders,
  restaurantTables,
  rooms,
  stays,
  transaction
} from '../db/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { chargeToRoom, findOrder, freeTable, longestPreparation, Order, placeOrder, readyIn, takeOffRoomBill } from '../services/orderService.js';
import { HttpError, sendError } from '../utils/http.js';

const ORDER_STATUSES = ['NEW', 'PREPARING', 'READY', 'SERVED', 'PAID', 'CANCELLED'];
const PAYMENT_METHODS = ['CASH', 'CREDIT_CARD', 'TELEBIRR', 'BANK_TRANSFER'];

export const getMenuCatalog = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const [categories, items, tables] = await Promise.all([
      db().select().from(restaurantCategories).where(eq(restaurantCategories.isActive, true)).orderBy(asc(restaurantCategories.displayOrder)),
      db().query.menuItems.findMany({ where: eq(menuItems.isAvailable, true), with: { category: true }, orderBy: asc(menuItems.name) }),
      db().select().from(restaurantTables).orderBy(asc(restaurantTables.tableNumber))
    ]);
    res.json({ categories, items, tables });
  } catch (error) {
    sendError(res, error);
  }
};

export const listOrders = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status } = req.query;
    const orders = await db().query.restaurantOrders.findMany({
      where: status && status !== 'ALL' ? eq(restaurantOrders.status, status as RestaurantOrder['status']) : undefined,
      with: { table: true, room: true, guest: true, items: { orderBy: asc(orderItems.line), with: { menuItem: true } } },
      orderBy: desc(restaurantOrders.createdAt),
      limit: 100
    });
    res.json({ orders });
  } catch (error) {
    sendError(res, error);
  }
};

/** Rooms with a guest in house, for "charge to room". */
export const listInHouseRooms = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const inHouse = await db().query.stays.findMany({
      where: eq(stays.status, 'IN_HOUSE'),
      with: { room: { columns: { roomNumber: true } }, guest: { columns: { fullName: true } } }
    });
    const list = inHouse
      .map(({ room, guest }) => ({ roomNumber: room.roomNumber, guestName: guest.fullName }))
      .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
    res.json({ rooms: list });
  } catch (error) {
    sendError(res, error);
  }
};

export const createOrder = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { tableId, orderType = 'DINE_IN', items, notes, chargeRoomNumber } = req.body;
    if (orderType === 'ROOM_SERVICE' && !chargeRoomNumber) throw new HttpError(400, 'Please choose the room for room service.');

    const { order, guestName } = await placeOrder({
      orderType,
      items,
      notes,
      tableId,
      roomNumber: chargeRoomNumber ? String(chargeRoomNumber) : undefined,
      staffId: req.user?._id
    });
    await logAuditAction(
      req,
      'CREATE_RESTAURANT_ORDER',
      'RestaurantOrder',
      order._id,
      `Order ${order.orderNumber} for ETB ${order.total}${chargeRoomNumber ? `, charged to Room ${chargeRoomNumber}` : ''}`
    );
    res.status(201).json({
      message: chargeRoomNumber
        ? `Order ${order.orderNumber} was sent to the kitchen and charged to Room ${chargeRoomNumber} (${guestName}).`
        : `Order ${order.orderNumber} was sent to the kitchen.`,
      order
    });
  } catch (error) {
    sendError(res, error);
  }
};

/** Lock an order for the rest of the transaction, so a second click cannot do the same thing again. */
const lockOrder = async (orderId: string): Promise<RestaurantOrder> => {
  const [order] = await db().select().from(restaurantOrders).where(eq(restaurantOrders._id, orderId)).for('update');
  if (!order) throw new HttpError(404, 'Order not found.');
  return order;
};

const assertOrderOpen = (order: RestaurantOrder): void => {
  if (order.status === 'PAID' || order.status === 'CANCELLED') {
    throw new HttpError(400, `Order ${order.orderNumber} is already ${order.status.toLowerCase()}.`);
  }
};

/** Move an order to a new status, with everything that must follow from it. */
const applyOrderStatus = async (req: AuthenticatedRequest, orderId: string, status: RestaurantOrder['status']): Promise<void> => {
  const { paymentMethod } = req.body;
  if (!ORDER_STATUSES.includes(status)) throw new HttpError(400, 'Unknown order status.');
  const order = await lockOrder(orderId);
  assertOrderOpen(order);

  const changes: Partial<RestaurantOrder> = { status };
  if (status === 'CANCELLED' && order.chargedToRoom) {
    const inHouse = await db().$count(stays, and(eq(stays._id, order.stayId!), eq(stays.status, 'IN_HOUSE')));
    if (inHouse === 0) throw new HttpError(400, 'The guest has checked out, so this order can no longer be cancelled.');
    await takeOffRoomBill(order);
  }
  if (status === 'PAID') {
    changes.paidAt = new Date();
    if (!order.chargedToRoom) {
      if (!PAYMENT_METHODS.includes(paymentMethod)) throw new HttpError(400, 'Please choose how the guest paid.');
      changes.paymentMethod = paymentMethod;
      changes.paidToId = req.user?._id;
    }
  }
  await db().update(restaurantOrders).set(changes).where(eq(restaurantOrders._id, orderId));
  if (status === 'PAID' || status === 'CANCELLED' || (status === 'SERVED' && order.chargedToRoom)) await freeTable(order);
};

export const updateOrderStatus = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const order = await transaction(async () => {
      await applyOrderStatus(req, req.params.id, req.body.status);
      return (await findOrder(req.params.id))!;
    });
    await logAuditAction(req, 'UPDATE_ORDER_STATUS', 'RestaurantOrder', order._id, `Order ${order.orderNumber}: ${order.status}`);
    res.json({ message: `Order ${order.orderNumber} is ${order.status.toLowerCase()}.`, order });
  } catch (error) {
    sendError(res, error);
  }
};

export const chargeOrderToRoom = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const roomNumber = String(req.body.roomNumber || '').trim();
    if (!roomNumber) throw new HttpError(400, 'Please choose the room.');

    const { order, guestName } = await transaction(async () => {
      const current = await lockOrder(req.params.id);
      if (current.chargedToRoom) throw new HttpError(400, 'This order is already on a room bill.');
      assertOrderOpen(current);
      const name = await chargeToRoom(current._id, roomNumber, req.user?._id);
      if (current.status === 'SERVED') await freeTable(current);
      return { order: (await findOrder(current._id))!, guestName: name };
    });

    await logAuditAction(
      req,
      'CHARGE_ORDER_TO_ROOM',
      'RestaurantOrder',
      order._id,
      `Order ${order.orderNumber} (ETB ${order.total}) charged to Room ${roomNumber}`
    );
    res.json({ message: `Order ${order.orderNumber} was charged to Room ${roomNumber} (${guestName}).`, order });
  } catch (error) {
    sendError(res, error);
  }
};

const readMinutes = (value: unknown): number => Math.min(24 * 60, Math.max(0, Math.round(Number(value)) || 0));

/** Set when an order will be ready, for the whole order or for single dishes. The guest sees the same countdown. */
export const setOrderTimer = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { minutes, status, itemTimers } = req.body;

    const order = await transaction(async () => {
      const current = await lockOrder(req.params.id);
      assertOrderOpen(current);
      const { items } = (await findOrder(current._id))!;
      for (const timer of Array.isArray(itemTimers) ? itemTimers : []) {
        const item =
          typeof timer?.index === 'number'
            ? items[timer.index]
            : items.find(({ _id, menuItemId }) => timer?.itemId && (_id === timer.itemId || menuItemId === timer.itemId));
        if (!item) continue;
        item.preparationTimeMinutes = readMinutes(timer.minutes) || 15;
        await db()
          .update(orderItems)
          .set({ preparationTimeMinutes: item.preparationTimeMinutes })
          .where(eq(orderItems._id, item._id));
      }

      await db()
        .update(restaurantOrders)
        .set({
          ...readyIn(readMinutes(minutes) || longestPreparation(items)),
          status: status === 'PREPARING' || status === 'READY' ? status : current.status === 'NEW' ? 'PREPARING' : current.status
        })
        .where(eq(restaurantOrders._id, current._id));
      return (await db().query.restaurantOrders.findFirst({
        where: eq(restaurantOrders._id, current._id),
        with: { room: true, items: { orderBy: asc(orderItems.line), with: { menuItem: true } } }
      }))!;
    });

    const ready = order.estimatedReadyMinutes;
    await logAuditAction(req, 'SET_ORDER_TIMER', 'RestaurantOrder', order._id, `Order ${order.orderNumber} will be ready in ${ready} minutes`);
    res.json({ status: 'success', message: `The guest now sees: ready in ${ready} minutes.`, order });
  } catch (error) {
    sendError(res, error);
  }
};

/** Update all open orders of a room at once. */
export const batchUpdateRoomOrders = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status } = req.body;
    const minutes = readMinutes(req.body.minutes);
    const room = await db().query.rooms.findFirst({ where: eq(rooms.roomNumber, req.params.roomNumber.trim()) });
    if (!room) throw new HttpError(404, `Room ${req.params.roomNumber} not found.`);

    const orders = await transaction(async () => {
      const open = await db()
        .select({ _id: restaurantOrders._id })
        .from(restaurantOrders)
        .where(and(eq(restaurantOrders.roomId, room._id), inArray(restaurantOrders.status, ['NEW', 'PREPARING', 'READY'])));
      if (open.length === 0) throw new HttpError(404, `Room ${room.roomNumber} has no open orders.`);

      const updated: Order[] = [];
      for (const { _id } of open) {
        if (status) await applyOrderStatus(req, _id, status);
        if (minutes) await db().update(restaurantOrders).set(readyIn(minutes)).where(eq(restaurantOrders._id, _id));
        updated.push((await findOrder(_id))!);
      }
      return updated;
    });

    const count = `${orders.length} order${orders.length === 1 ? '' : 's'}`;
    await logAuditAction(
      req,
      'BATCH_UPDATE_ROOM_ORDERS',
      'RestaurantOrder',
      room._id,
      `Updated ${count} for Room ${room.roomNumber} (status: ${status || 'unchanged'}, timer: ${minutes ? `${minutes} minutes` : 'unchanged'})`
    );
    res.json({ status: 'success', message: `Updated ${count} for Room ${room.roomNumber}.`, orders });
  } catch (error) {
    sendError(res, error);
  }
};
