import { and, asc, eq, inArray } from 'drizzle-orm';
import { db, menuItems, orderItems, RestaurantOrder, restaurantOrders, restaurantTables, transaction } from '../db/index.js';
import { FolioService } from './folioService.js';
import { newCode } from '../utils/codes.js';
import { HttpError } from '../utils/http.js';
import { getRates, priceOf, round2 } from '../utils/pricing.js';

/** What to load with an order: its dishes, in the order they were chosen. */
export const orderParts = { items: { orderBy: asc(orderItems.line) } } as const;

export const findOrder = (orderId: string) =>
  db().query.restaurantOrders.findFirst({ where: eq(restaurantOrders._id, orderId), with: orderParts });

export type Order = NonNullable<Awaited<ReturnType<typeof findOrder>>>;

const MAX_QUANTITY = 99;

/** The dishes of a new order, with names and prices from the menu and never from the browser. */
const readLines = async (items: unknown) => {
  if (!Array.isArray(items) || items.length === 0) throw new HttpError(400, 'Please add at least one item to the order.');
  const dishes = await db()
    .select()
    .from(menuItems)
    .where(inArray(menuItems._id, items.map((line) => String(line?.menuItemId))));
  return items.map((line) => {
    const dish = dishes.find(({ _id }) => _id === line?.menuItemId);
    if (!dish?.isAvailable) {
      throw new HttpError(400, `${dish?.name || 'An item in this order'} is no longer on the menu. Please remove it.`);
    }
    const quantity = Math.min(MAX_QUANTITY, Math.max(1, Math.floor(Number(line.quantity)) || 1));
    return {
      menuItemId: dish._id,
      name: dish.name,
      quantity,
      unitPrice: dish.price,
      subtotal: round2(dish.price * quantity),
      specialInstructions: line.specialInstructions ? String(line.specialInstructions) : undefined,
      preparationTimeMinutes: dish.preparationTimeMinutes
    };
  });
};

export const readyIn = (minutes: number) => ({
  estimatedReadyMinutes: minutes,
  estimatedReadyAt: new Date(Date.now() + minutes * 60 * 1000)
});

/** The kitchen works on all dishes at once, so the slowest one decides. */
export const longestPreparation = (items: { preparationTimeMinutes: number }[]): number =>
  Math.max(...items.map((item) => item.preparationTimeMinutes || 20), 15);

const chargeCategory = (order: RestaurantOrder) => (order.orderType === 'ROOM_SERVICE' ? 'ROOM_SERVICE' : 'RESTAURANT');

/** Put an order on the bill of the guest staying in a room. Returns the name of that guest. */
export const chargeToRoom = (orderId: string, roomNumber: string, staffId?: string): Promise<string> =>
  transaction(async () => {
    const order = (await findOrder(orderId))!;
    const { stay, folio } = await FolioService.chargeRoomByRoomNumber(roomNumber, {
      category: chargeCategory(order),
      description: `${order.orderType === 'ROOM_SERVICE' ? 'Room service' : 'Restaurant'} ${order.orderNumber}: ${order.items.map((item) => `${item.quantity}x ${item.name}`).join(', ')}`,
      amount: order.subtotal, // tax and service are added when the charge is posted
      referenceId: order.orderNumber,
      postedById: staffId
    });
    await db()
      .update(restaurantOrders)
      .set({
        chargedToRoom: true,
        roomId: stay.roomId,
        stayId: stay._id,
        guestId: stay.guestId,
        folioId: folio._id,
        paymentMethod: 'ROOM_CHARGE'
      })
      .where(eq(restaurantOrders._id, orderId));
    return stay.guest.fullName;
  });

/** Take the order off the room bill. A minus line keeps the history of the bill readable. */
export const takeOffRoomBill = async (order: RestaurantOrder): Promise<void> => {
  await FolioService.addCharge(order.folioId!, {
    category: chargeCategory(order),
    description: `Cancelled order ${order.orderNumber}`,
    quantity: 1,
    unitPrice: -order.subtotal,
    referenceId: order.orderNumber
  });
};

/** Send an order to the kitchen, on a room bill when a room is given. If the room has no guest, nothing is saved. */
export const placeOrder = (input: {
  orderType: RestaurantOrder['orderType'];
  items: unknown;
  notes?: string;
  tableId?: string;
  roomNumber?: string;
  staffId?: string;
}): Promise<{ order: Order; guestName: string }> =>
  transaction(async () => {
    const lines = await readLines(input.items);
    const price = priceOf(lines.reduce((sum, line) => sum + line.subtotal, 0), await getRates());
    const tableId = input.orderType === 'DINE_IN' && input.tableId ? input.tableId : undefined;
    const [{ _id }] = await db()
      .insert(restaurantOrders)
      .values({
        orderNumber: newCode('ORD'),
        orderType: input.orderType,
        tableId,
        ...price,
        status: 'NEW',
        serverStaffId: input.staffId,
        notes: input.notes,
        ...readyIn(longestPreparation(lines))
      })
      .returning({ _id: restaurantOrders._id });
    await db().insert(orderItems).values(lines.map((line) => ({ orderId: _id, ...line })));

    const guestName = input.roomNumber ? await chargeToRoom(_id, input.roomNumber, input.staffId) : '';
    if (tableId) {
      await db().update(restaurantTables).set({ status: 'OCCUPIED', currentOrderId: _id }).where(eq(restaurantTables._id, tableId));
    }
    return { order: (await findOrder(_id))!, guestName };
  });

/** Free the table of an order, unless new guests already sit there. */
export const freeTable = async (order: Pick<RestaurantOrder, '_id' | 'tableId'>): Promise<void> => {
  if (!order.tableId) return;
  await db()
    .update(restaurantTables)
    .set({ status: 'AVAILABLE', currentOrderId: null })
    .where(and(eq(restaurantTables._id, order.tableId), eq(restaurantTables.currentOrderId, order._id)));
};
