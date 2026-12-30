import { Response } from 'express';
import { 
  RestaurantCategory, 
  MenuItem, 
  RestaurantTable, 
  RestaurantOrder, 
  Room, 
  Stay
} from '../models/index.js';
import { AuthenticatedRequest, logAuditAction } from '../middleware/auth.js';
import { FolioService } from '../services/folioService.js';
import { newCode } from '../utils/codes.js';
import { HttpError, sendError } from '../utils/http.js';
import { getRates, priceOf } from '../utils/pricing.js';

const ORDER_STATUSES = ['NEW', 'PREPARING', 'READY', 'SERVED', 'PAID', 'CANCELLED'];
const PAYMENT_METHODS = ['CASH', 'CREDIT_CARD', 'TELEBIRR', 'BANK_TRANSFER'];

const freeTable = async (order: { _id: unknown; table?: unknown }): Promise<void> => {
  if (!order.table) return;
  // Only when this order still holds the table: new guests may already be sitting there
  await RestaurantTable.updateOne(
    { _id: order.table, currentOrder: order._id },
    { $set: { status: 'AVAILABLE' }, $unset: { currentOrder: 1 } }
  );
};

export const getMenuCatalog = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const categories = await RestaurantCategory.find({ isActive: true }).sort({ displayOrder: 1 });
    const items = await MenuItem.find({ isAvailable: true }).populate('category').sort({ name: 1 });
    const tables = await RestaurantTable.find().sort({ tableNumber: 1 });

    res.json({ categories, items, tables });
  } catch (error) {
    sendError(res, error);
  }
};

export const listOrders = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { status } = req.query;
    const filter: any = {};
    if (status && status !== 'ALL') filter.status = status;

    const orders = await RestaurantOrder.find(filter)
      .populate('table')
      .populate('room')
      .populate('guest')
      .populate('items.menuItem')
      .sort({ createdAt: -1 })
      .limit(100);

    res.json({ orders });
  } catch (error) {
    sendError(res, error);
  }
};

/** Rooms with a guest in house, for "charge to room". */
export const listInHouseRooms = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const stays = await Stay.find({ status: 'IN_HOUSE' }).populate('room', 'roomNumber').populate('guest', 'firstName lastName');
    const rooms = stays
      .filter((stay) => stay.room && stay.folio)
      .map((stay) => ({ roomNumber: (stay.room as any).roomNumber, guestName: (stay.guest as any)?.fullName }))
      .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, undefined, { numeric: true }));
    res.json({ rooms });
  } catch (error) {
    sendError(res, error);
  }
};

/** Put an order on the bill of the guest staying in a room. */
const chargeToRoom = async (order: any, roomNumber: string, staffId: any): Promise<string> => {
  const { stay } = await FolioService.chargeRoomByRoomNumber(roomNumber, {
    category: order.orderType === 'ROOM_SERVICE' ? 'ROOM_SERVICE' : 'RESTAURANT',
    description: `Restaurant ${order.orderNumber}: ${order.items.map((item: any) => `${item.quantity}x ${item.name}`).join(', ')}`,
    amount: order.subtotal, // tax and service are added when the charge is posted
    referenceId: order.orderNumber,
    postedBy: staffId
  });
  order.set({
    chargedToRoom: true,
    room: stay.room,
    stay: stay._id,
    guest: stay.guest._id,
    folio: stay.folio,
    paymentMethod: 'ROOM_CHARGE'
  });
  await order.save();
  return stay.guest.fullName;
};

export const createOrder = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { tableId, orderType = 'DINE_IN', items, notes, chargeRoomNumber } = req.body;
    if (!Array.isArray(items) || !items.length) throw new HttpError(400, 'Please add at least one item to the order.');
    if (orderType === 'ROOM_SERVICE' && !chargeRoomNumber) throw new HttpError(400, 'Please choose the room for room service.');

    const lines = [];
    for (const line of items) {
      const menuItem = await MenuItem.findById(line.menuItemId);
      if (!menuItem || !menuItem.isAvailable) {
        throw new HttpError(400, `${menuItem?.name || 'An item in this order'} is no longer on the menu. Please remove it.`);
      }
      const quantity = Math.min(99, Math.max(1, parseInt(line.quantity) || 1));
      lines.push({
        menuItem: menuItem._id,
        name: menuItem.name,
        quantity,
        unitPrice: menuItem.price,
        subtotal: Math.round(menuItem.price * quantity * 100) / 100,
        specialInstructions: line.specialInstructions,
        preparationTimeMinutes: menuItem.preparationTimeMinutes || 20
      });
    }
    const price = priceOf(lines.reduce((sum, line) => sum + line.subtotal, 0), await getRates());
    const prepMinutes = Math.max(...lines.map((line) => line.preparationTimeMinutes), 15);

    const order = new RestaurantOrder({
      orderNumber: newCode('ORD'),
      table: orderType === 'DINE_IN' && tableId ? tableId : undefined,
      orderType,
      items: lines,
      ...price,
      status: 'NEW',
      serverStaff: req.user?._id,
      notes,
      estimatedReadyMinutes: prepMinutes,
      estimatedReadyAt: new Date(Date.now() + prepMinutes * 60 * 1000)
    });

    // Charge first: if the room has no guest, no order is left behind in the kitchen
    const guestName = chargeRoomNumber ? await chargeToRoom(order, String(chargeRoomNumber), req.user?._id) : '';
    if (!chargeRoomNumber) await order.save();
    if (order.table) {
      await RestaurantTable.updateOne({ _id: order.table }, { status: 'OCCUPIED', currentOrder: order._id });
    }

    await logAuditAction(
      req,
      'CREATE_RESTAURANT_ORDER',
      'RestaurantOrder',
      String(order._id),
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

/** Move an order to a new status, with everything that must follow from it. */
const applyOrderStatus = async (req: AuthenticatedRequest, order: any, status: string): Promise<void> => {
  const { paymentMethod } = req.body;
  if (!ORDER_STATUSES.includes(status)) throw new HttpError(400, 'Unknown order status.');
  if (order.status === 'PAID' || order.status === 'CANCELLED') {
    throw new HttpError(400, `Order ${order.orderNumber} is already ${order.status.toLowerCase()}.`);
  }

  if (status === 'CANCELLED' && order.chargedToRoom) {
    const stay = await Stay.findOne({ _id: order.stay, status: 'IN_HOUSE' });
    if (!stay) throw new HttpError(400, 'The guest has checked out, so this order can no longer be cancelled.');
    // A minus line keeps the history of the bill readable
    await FolioService.addCharge(order.folio, {
      category: order.orderType === 'ROOM_SERVICE' ? 'ROOM_SERVICE' : 'RESTAURANT',
      description: `Cancelled order ${order.orderNumber}`,
      quantity: 1,
      unitPrice: -order.subtotal,
      referenceId: order.orderNumber
    });
  }
  if (status === 'PAID') {
    if (!order.chargedToRoom && !PAYMENT_METHODS.includes(paymentMethod || '')) {
      throw new HttpError(400, 'Please choose how the guest paid.');
    }
    order.paidAt = new Date();
    if (!order.chargedToRoom) {
      order.paymentMethod = paymentMethod;
      order.paidTo = req.user?._id;
    }
  }

  order.status = status;
  await order.save();
  if (status === 'PAID' || status === 'CANCELLED' || (status === 'SERVED' && order.chargedToRoom)) await freeTable(order);
};

export const updateOrderStatus = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const order = await RestaurantOrder.findById(req.params.id);
    if (!order) throw new HttpError(404, 'Order not found.');
    await applyOrderStatus(req, order, req.body.status);

    await logAuditAction(req, 'UPDATE_ORDER_STATUS', 'RestaurantOrder', String(order._id), `Order ${order.orderNumber}: ${order.status}`);
    res.json({ message: `Order ${order.orderNumber} is ${order.status.toLowerCase()}.`, order });
  } catch (error) {
    sendError(res, error);
  }
};

export const chargeOrderToRoom = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const roomNumber = String(req.body.roomNumber || '').trim();
    if (!roomNumber) throw new HttpError(400, 'Please choose the room.');
    const order = await RestaurantOrder.findById(req.params.id);
    if (!order) throw new HttpError(404, 'Order not found.');
    if (order.chargedToRoom) throw new HttpError(400, 'This order is already on a room bill.');
    if (order.status === 'PAID' || order.status === 'CANCELLED') {
      throw new HttpError(400, `This order is already ${order.status.toLowerCase()}.`);
    }

    const guestName = await chargeToRoom(order, roomNumber, req.user?._id);
    if (order.status === 'SERVED') await freeTable(order);

    await logAuditAction(req, 'CHARGE_ORDER_TO_ROOM', 'RestaurantOrder', String(order._id), `Order ${order.orderNumber} (ETB ${order.total}) charged to Room ${roomNumber}`);
    res.json({ message: `Order ${order.orderNumber} was charged to Room ${roomNumber} (${guestName}).`, order });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Set food preparation & delivery timer for an order, with support for per-item food timers
 * Ticking timer is visible to both kitchen staff and in-room guest!
 */
export const setOrderTimer = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { minutes, status, itemTimers } = req.body;

    const order = await RestaurantOrder.findById(id).populate('room').populate('items.menuItem');
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    // If per-food item timers are specified, update each food item
    if (itemTimers && Array.isArray(itemTimers)) {
      for (const it of itemTimers) {
        if (typeof it.index === 'number' && order.items[it.index]) {
          order.items[it.index].preparationTimeMinutes = Number(it.minutes) || 15;
        } else if (it.itemId) {
          const item = order.items.find(i => (i as any)._id?.toString() === it.itemId || i.menuItem?.toString() === it.itemId);
          if (item) {
            item.preparationTimeMinutes = Number(it.minutes) || 15;
          }
        }
      }
    }

    // Determine total preparation time: explicit minutes or longest food item
    let prepMinutes = Number(minutes);
    if (!prepMinutes || isNaN(prepMinutes)) {
      prepMinutes = Math.max(...order.items.map(i => i.preparationTimeMinutes || 20), 15);
    }

    order.estimatedReadyMinutes = prepMinutes;
    order.estimatedReadyAt = new Date(Date.now() + prepMinutes * 60 * 1000);

    if (order.status === 'PAID' || order.status === 'CANCELLED') {
      throw new HttpError(400, `This order is already ${order.status.toLowerCase()}.`);
    }
    if (['PREPARING', 'READY'].includes(status)) {
      order.status = status;
    } else if (order.status === 'NEW') {
      order.status = 'PREPARING';
    }

    await order.save();

    await logAuditAction(
      req,
      'SET_ORDER_TIMER',
      'RestaurantOrder',
      order._id.toString(),
      `Set prep timer of ${prepMinutes} mins for Order #${order.orderNumber}`
    );

    res.json({
      status: 'success',
      message: `The guest now sees: ready in ${prepMinutes} minutes.`,
      order
    });
  } catch (error) {
    sendError(res, error);
  }
};

/**
 * Batch update all active orders for a room (e.g. from same room)
 */
export const batchUpdateRoomOrders = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { roomNumber } = req.params;
    const { status, minutes } = req.body;

    const room = await Room.findOne({ roomNumber: roomNumber.trim() });
    if (!room) {
      res.status(404).json({ error: `Room ${roomNumber} not found` });
      return;
    }

    const activeFilter: any = {
      room: room._id,
      status: { $in: ['NEW', 'PREPARING', 'READY'] }
    };

    const orders = await RestaurantOrder.find(activeFilter);
    if (orders.length === 0) {
      res.status(404).json({ error: `No active food orders found for Room ${roomNumber}` });
      return;
    }

    const updatedOrders = [];
    for (const order of orders) {
      if (status) await applyOrderStatus(req, order, status);
      if (minutes) {
        const prepMin = Number(minutes);
        order.estimatedReadyMinutes = prepMin;
        order.estimatedReadyAt = new Date(Date.now() + prepMin * 60 * 1000);
      }
      await order.save();
      updatedOrders.push(order);
    }

    await logAuditAction(
      req,
      'BATCH_UPDATE_ROOM_ORDERS',
      'RestaurantOrder',
      room._id.toString(),
      `Updated ${updatedOrders.length} orders for Room ${roomNumber} (status: ${status || 'unchanged'}, timer: ${minutes ? `${minutes}m` : 'unchanged'})`
    );

    res.json({
      status: 'success',
      message: `Updated ${updatedOrders.length} orders for Room ${roomNumber}`,
      orders: updatedOrders
    });
  } catch (error) {
    sendError(res, error);
  }
};
