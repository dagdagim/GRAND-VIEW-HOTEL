import { relations } from 'drizzle-orm';
import {
  auditLogs,
  cashierShifts,
  folioItems,
  folios,
  guests,
  guestServiceRequests,
  housekeepingTasks,
  maintenanceTickets,
  menuItems,
  orderItems,
  payments,
  refunds,
  reservations,
  restaurantCategories,
  restaurantOrders,
  restaurantTables,
  rooms,
  roomTypes,
  stayRooms,
  stays,
  users
} from './schema.js';

/* What "with" can load next to a row. An xxxId column has its row under the name xxx. */

export const roomRelations = relations(rooms, ({ one }) => ({
  roomType: one(roomTypes, { fields: [rooms.roomTypeId], references: [roomTypes._id] }),
  currentStay: one(stays, { fields: [rooms.currentStayId], references: [stays._id] }),
  currentReservation: one(reservations, { fields: [rooms.currentReservationId], references: [reservations._id] })
}));

export const reservationRelations = relations(reservations, ({ one }) => ({
  guest: one(guests, { fields: [reservations.guestId], references: [guests._id] }),
  roomType: one(roomTypes, { fields: [reservations.roomTypeId], references: [roomTypes._id] }),
  assignedRoom: one(rooms, { fields: [reservations.assignedRoomId], references: [rooms._id] }),
  // These two exist only once the bill is made and the guest has arrived
  stay: one(stays),
  folio: one(folios)
}));

export const stayRelations = relations(stays, ({ one, many }) => ({
  reservation: one(reservations, { fields: [stays.reservationId], references: [reservations._id] }),
  guest: one(guests, { fields: [stays.guestId], references: [guests._id] }),
  room: one(rooms, { fields: [stays.roomId], references: [rooms._id] }),
  roomType: one(roomTypes, { fields: [stays.roomTypeId], references: [roomTypes._id] }),
  // The bill belongs to the booking, so both point to the same reservation
  folio: one(folios, { fields: [stays.reservationId], references: [folios.reservationId] }),
  roomHistory: many(stayRooms)
}));

export const stayRoomRelations = relations(stayRooms, ({ one }) => ({
  stay: one(stays, { fields: [stayRooms.stayId], references: [stays._id] }),
  room: one(rooms, { fields: [stayRooms.roomId], references: [rooms._id] })
}));

export const folioRelations = relations(folios, ({ one, many }) => ({
  reservation: one(reservations, { fields: [folios.reservationId], references: [reservations._id] }),
  stay: one(stays, { fields: [folios.reservationId], references: [stays.reservationId] }),
  guest: one(guests, { fields: [folios.guestId], references: [guests._id] }),
  room: one(rooms, { fields: [folios.roomId], references: [rooms._id] }),
  items: many(folioItems),
  payments: many(payments)
}));

export const folioItemRelations = relations(folioItems, ({ one }) => ({
  folio: one(folios, { fields: [folioItems.folioId], references: [folios._id] }),
  postedBy: one(users, { fields: [folioItems.postedById], references: [users._id] })
}));

export const paymentRelations = relations(payments, ({ one }) => ({
  folio: one(folios, { fields: [payments.folioId], references: [folios._id] }),
  reservation: one(reservations, { fields: [payments.reservationId], references: [reservations._id] }),
  guest: one(guests, { fields: [payments.guestId], references: [guests._id] }),
  processedBy: one(users, { fields: [payments.processedById], references: [users._id] })
}));

export const refundRelations = relations(refunds, ({ one }) => ({
  reservation: one(reservations, { fields: [refunds.reservationId], references: [reservations._id] }),
  guest: one(guests, { fields: [refunds.guestId], references: [guests._id] }),
  processedBy: one(users, { fields: [refunds.processedById], references: [users._id] })
}));

export const cashierShiftRelations = relations(cashierShifts, ({ one }) => ({
  staff: one(users, { fields: [cashierShifts.staffId], references: [users._id] })
}));

export const housekeepingTaskRelations = relations(housekeepingTasks, ({ one }) => ({
  room: one(rooms, { fields: [housekeepingTasks.roomId], references: [rooms._id] }),
  assignedStaff: one(users, { fields: [housekeepingTasks.assignedStaffId], references: [users._id] }),
  inspectedBy: one(users, { fields: [housekeepingTasks.inspectedById], references: [users._id] })
}));

export const guestServiceRequestRelations = relations(guestServiceRequests, ({ one }) => ({
  stay: one(stays, { fields: [guestServiceRequests.stayId], references: [stays._id] }),
  room: one(rooms, { fields: [guestServiceRequests.roomId], references: [rooms._id] }),
  assignedStaff: one(users, { fields: [guestServiceRequests.assignedStaffId], references: [users._id] })
}));

export const maintenanceTicketRelations = relations(maintenanceTickets, ({ one }) => ({
  room: one(rooms, { fields: [maintenanceTickets.roomId], references: [rooms._id] }),
  reportedBy: one(users, { fields: [maintenanceTickets.reportedById], references: [users._id] }),
  assignedTo: one(users, { fields: [maintenanceTickets.assignedToId], references: [users._id] })
}));

export const menuItemRelations = relations(menuItems, ({ one }) => ({
  category: one(restaurantCategories, { fields: [menuItems.categoryId], references: [restaurantCategories._id] })
}));

export const restaurantOrderRelations = relations(restaurantOrders, ({ one, many }) => ({
  table: one(restaurantTables, { fields: [restaurantOrders.tableId], references: [restaurantTables._id] }),
  room: one(rooms, { fields: [restaurantOrders.roomId], references: [rooms._id] }),
  guest: one(guests, { fields: [restaurantOrders.guestId], references: [guests._id] }),
  paidTo: one(users, { fields: [restaurantOrders.paidToId], references: [users._id] }),
  items: many(orderItems)
}));

export const orderItemRelations = relations(orderItems, ({ one }) => ({
  order: one(restaurantOrders, { fields: [orderItems.orderId], references: [restaurantOrders._id] }),
  menuItem: one(menuItems, { fields: [orderItems.menuItemId], references: [menuItems._id] })
}));

export const auditLogRelations = relations(auditLogs, ({ one }) => ({
  user: one(users, { fields: [auditLogs.userId], references: [users._id] })
}));
