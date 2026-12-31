import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import {
  AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex
} from 'drizzle-orm/pg-core';

/*
 * The hotel's tables. Column names are the snake_case form of the keys below (see db/client.ts).
 * After a change here, run "npm run db:generate" to write the migration.
 *
 * The reservation is the hub: its stay and its bill point to it, one of each at most.
 */

// ---- Shared column kinds

/** The key is called _id in the API, as the website and staff pages expect. */
const id = () => text('id').primaryKey().$defaultFn(() => randomUUID());
const money = () => numeric({ precision: 12, scale: 2, mode: 'number' });
/** An exact moment. Milliseconds, like JavaScript dates, so a value read back equals the one written. */
const moment = () => timestamp({ precision: 3, withTimezone: true });
/** A hotel calendar day, read as midnight UTC (see utils/hotelTime.ts). */
const day = () => date({ mode: 'date' });
const createdAt = () => moment().notNull().$defaultFn(() => new Date());
const updatedAt = () =>
  moment()
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdate(() => new Date());
const textList = () => text().array().notNull().default(sql`'{}'::text[]`);

// ---- Fixed lists of values

export const userRole = pgEnum('user_role', [
  'SUPER_ADMIN',
  'HOTEL_MANAGER',
  'RECEPTIONIST',
  'ACCOUNTANT',
  'HOUSEKEEPER',
  'HOUSEKEEPING',
  'MAINTENANCE',
  'RESTAURANT_STAFF'
]);
export const roomCategory = pgEnum('room_category', ['Single', 'Double', 'Twin', 'Deluxe', 'Suite', 'Family', 'Presidential']);
export const roomStatus = pgEnum('room_status', [
  'AVAILABLE',
  'OCCUPIED',
  'RESERVED',
  'CLEANING',
  'DIRTY',
  'MAINTENANCE',
  'OUT_OF_SERVICE'
]);
export const cleanStatus = pgEnum('clean_status', ['CLEAN', 'DIRTY', 'INSPECTED']);
export const idType = pgEnum('id_type', ['PASSPORT', 'NATIONAL_ID', 'DRIVERS_LICENSE']);
export const vipLevel = pgEnum('vip_level', ['STANDARD', 'SILVER', 'GOLD', 'PLATINUM']);
export const bookingSource = pgEnum('booking_source', ['WEBSITE', 'WALK_IN', 'PHONE', 'EMAIL', 'TRAVEL_AGENT', 'CORPORATE', 'OTHER']);
export const reservationStatus = pgEnum('reservation_status', [
  'PENDING',
  'CONFIRMED',
  'CHECKED_IN',
  'CHECKED_OUT',
  'CANCELLED',
  'NO_SHOW'
]);
export const paymentState = pgEnum('payment_state', ['PENDING', 'PARTIAL', 'PAID', 'FAILED', 'REFUNDED']);
export const bookingPaymentMethod = pgEnum('booking_payment_method', [
  'CASH',
  'CREDIT_CARD',
  'CHAPA',
  'TELEBIRR',
  'BANK_TRANSFER',
  'PAY_AT_HOTEL'
]);
export const paymentProvider = pgEnum('payment_provider', ['CASH', 'CREDIT_CARD', 'CHAPA', 'TELEBIRR', 'BANK_TRANSFER', 'STRIPE']);
export const paymentStatus = pgEnum('payment_status', ['PENDING', 'PROCESSING', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED']);
export const stayStatus = pgEnum('stay_status', ['IN_HOUSE', 'CHECKED_OUT']);
export const folioStatus = pgEnum('folio_status', ['OPEN', 'CLOSED', 'SETTLED']);
export const chargeCategory = pgEnum('charge_category', [
  'ROOM_CHARGE',
  'RESTAURANT',
  'ROOM_SERVICE',
  'MINIBAR',
  'LAUNDRY',
  'SPA',
  'TRANSPORT',
  'CANCELLATION_FEE',
  'OTHER'
]);
export const cleaningStage = pgEnum('cleaning_stage', ['DIRTY', 'ASSIGNED', 'CLEANING', 'INSPECTED', 'READY']);
export const cleaningType = pgEnum('cleaning_type', ['DEPARTURE_CLEAN', 'STAYOVER_CLEAN', 'TOUCH_UP', 'DEEP_CLEAN', 'TURNDOWN']);
export const priority = pgEnum('priority', ['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
export const repairPriority = pgEnum('repair_priority', ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
export const repairCategory = pgEnum('repair_category', [
  'PLUMBING',
  'ELECTRICAL',
  'HVAC',
  'FURNITURE',
  'KEY_LOCK',
  'ELECTRONICS',
  'STRUCTURAL',
  'OTHER'
]);
export const repairStatus = pgEnum('repair_status', ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']);
export const requestCategory = pgEnum('request_category', [
  'HOUSEKEEPING',
  'MAINTENANCE',
  'CONCIERGE',
  'EXPRESS_CHECKOUT',
  'AMENITIES',
  'DAY_FINISHED'
]);
export const requestStatus = pgEnum('request_status', ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']);
export const tableStatus = pgEnum('table_status', ['AVAILABLE', 'OCCUPIED', 'RESERVED']);
export const orderType = pgEnum('order_type', ['DINE_IN', 'ROOM_SERVICE', 'TAKEAWAY']);
export const orderStatus = pgEnum('order_status', ['NEW', 'PREPARING', 'READY', 'SERVED', 'PAID', 'CANCELLED']);
export const shiftStatus = pgEnum('shift_status', ['OPEN', 'CLOSED']);
export const notificationType = pgEnum('notification_type', [
  'NEW_ONLINE_BOOKING',
  'PAYMENT_RECEIVED',
  'BOOKING_CANCELLED',
  'UPCOMING_ARRIVAL',
  'UPCOMING_DEPARTURE',
  'ROOM_READY',
  'MAINTENANCE_ALERT',
  'ROOM_CHARGED',
  'GUEST_DAY_FINISHED',
  'GUEST_MESSAGE'
]);

// ---- Staff and hotel

export const users = pgTable('users', {
  _id: id(),
  name: text().notNull(),
  email: text().notNull().unique(),
  /** Always a bcrypt hash, see utils/passwords.ts. */
  password: text().notNull(),
  role: userRole().notNull().default('RECEPTIONIST'),
  phone: text(),
  avatar: text(),
  isActive: boolean().notNull().default(true),
  lastLogin: moment(),
  createdAt: createdAt(),
  updatedAt: updatedAt()
});

export interface HotelAddress {
  street: string;
  city: string;
  subCity?: string;
  state?: string;
  country: string;
  zipCode?: string;
}
export interface HotelContact {
  phone: string;
  email: string;
  website?: string;
  supportEmail?: string;
}
export interface HotelOperational {
  checkInTime: string; // "14:00"
  checkOutTime: string; // "11:00"
  bookingPolicy: string;
  cancellationPolicy: string;
  maxGuestsPerBooking: number;
}
/** What a guest pays when a confirmed booking is cancelled late or the guest never arrives. */
export interface HotelCancellation {
  freeHours: number; // free until this many hours before check-in time
  lateFeeNights: number;
  noShowFeeNights: number;
}
export interface HotelFinance {
  currency: string;
  currencySymbol: string;
  taxRate: number; // 0.15 is 15% VAT
  serviceChargeRate: number;
  acceptedPaymentMethods: string[];
  chapaEnabled: boolean;
  telebirrEnabled: boolean;
  stripeEnabled: boolean;
}

/** One row. Its sections are read and saved whole, so each is one JSON value. */
export const hotelSettings = pgTable('hotel_settings', {
  _id: id(),
  hotelName: text().notNull(),
  legalName: text(),
  tagline: text().notNull(),
  description: text().notNull(),
  logo: text(),
  address: jsonb().$type<HotelAddress>().notNull(),
  contact: jsonb().$type<HotelContact>().notNull(),
  operational: jsonb().$type<HotelOperational>().notNull(),
  cancellation: jsonb().$type<HotelCancellation>().notNull(),
  finance: jsonb().$type<HotelFinance>().notNull(),
  // Shown to checked-in guests only (portal, room card and passcode email)
  wifiSsid: text().notNull(),
  wifiPassword: text().notNull(),
  features: textList(),
  createdAt: createdAt(),
  updatedAt: updatedAt()
});

// ---- Rooms

export const roomTypes = pgTable(
  'room_types',
  {
    _id: id(),
    code: text().notNull().unique(),
    name: text().notNull(),
    category: roomCategory().notNull(),
    description: text().notNull(),
    shortDescription: text().notNull(),
    /** A night, before VAT and service charge. */
    basePrice: money().notNull(),
    maxAdults: integer().notNull().default(2),
    maxChildren: integer().notNull().default(1),
    maxOccupancy: integer().notNull().default(2),
    bedType: text().notNull(),
    sizeSquareMeters: integer().notNull(),
    amenities: textList(),
    features: textList(),
    mealPlan: text().notNull().default('Breakfast Included'),
    cancellationPolicy: text().notNull().default('Free cancellation up to 24 hours before check-in'),
    images: textList(),
    isActive: boolean().notNull().default(true),
    displayOrder: integer().notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  () => [check('room_types_price_not_negative', sql`base_price >= 0`)]
);

export const rooms = pgTable(
  'rooms',
  {
    _id: id(),
    roomNumber: text().notNull().unique(),
    floor: integer().notNull(),
    roomTypeId: text()
      .notNull()
      .references(() => roomTypes._id),
    status: roomStatus().notNull().default('AVAILABLE'),
    cleanStatus: cleanStatus().notNull().default('CLEAN'),
    currentStayId: text().references((): AnyPgColumn => stays._id, { onDelete: 'set null' }),
    currentReservationId: text().references((): AnyPgColumn => reservations._id, { onDelete: 'set null' }),
    keyCardCode: text(),
    isSmoking: boolean().notNull().default(false),
    connectingRoom: text(),
    notes: text(),
    isActive: boolean().notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (room) => [index().on(room.floor, room.status), index().on(room.roomTypeId)]
);

// ---- Guests and bookings

export const guests = pgTable(
  'guests',
  {
    _id: id(),
    firstName: text().notNull(),
    lastName: text().notNull(),
    fullName: text()
      .notNull()
      .generatedAlwaysAs(sql`first_name || ' ' || last_name`),
    email: text().notNull(),
    phone: text().notNull(),
    secondaryPhone: text(),
    nationality: text().notNull().default('Ethiopian'),
    idType: idType().notNull().default('PASSPORT'),
    idNumber: text().notNull().default('PENDING-REG'),
    address: jsonb().$type<{ street?: string; city?: string; state?: string; country?: string; zipCode?: string }>(),
    vipLevel: vipLevel().notNull().default('STANDARD'),
    preferences: jsonb().$type<{ dietary?: string; bedType?: string; floorPreference?: string; specialNeeds?: string }>(),
    notes: text(),
    totalStays: integer().notNull().default(0),
    totalSpend: money().notNull().default(0),
    lastStayDate: moment(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (guest) => [index().on(guest.email), index().on(guest.phone)]
);

/** The price of a booking: the agreed rate, and a copy of the bill's totals for lists. The bill is the record. */
export interface Pricing {
  roomRatePerNight: number;
  subtotal: number;
  tax: number;
  serviceCharge: number;
  discount: number;
  total: number;
  paidAmount: number;
  balance: number;
}

export const reservations = pgTable(
  'reservations',
  {
    _id: id(),
    bookingNumber: text().notNull().unique(),
    source: bookingSource().notNull().default('WEBSITE'),
    guestId: text()
      .notNull()
      .references(() => guests._id),
    roomTypeId: text()
      .notNull()
      .references(() => roomTypes._id),
    assignedRoomId: text().references(() => rooms._id),
    checkInDate: day().notNull(),
    checkOutDate: day().notNull(),
    nights: integer().notNull(),
    adults: integer().notNull().default(1),
    children: integer().notNull().default(0),
    status: reservationStatus().notNull().default('CONFIRMED'),
    paymentStatus: paymentState().notNull().default('PENDING'),
    paymentMethod: bookingPaymentMethod().notNull().default('PAY_AT_HOTEL'),
    pricing: jsonb().$type<Pricing>().notNull(),
    specialRequests: text(),
    arrivalTime: text().default('14:00'),
    promoCode: text(),
    paymentGatewayReference: text(),
    cancellationReason: text(),
    cancelledAt: moment(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (booking) => [
    index().on(booking.checkInDate, booking.checkOutDate, booking.status),
    index().on(booking.assignedRoomId, booking.checkInDate),
    index().on(booking.guestId),
    index().on(booking.createdAt),
    check('reservations_leave_after_arrival', sql`check_out_date > check_in_date`)
  ]
);

export const stays = pgTable(
  'stays',
  {
    _id: id(),
    reservationId: text()
      .notNull()
      .unique()
      .references(() => reservations._id),
    guestId: text()
      .notNull()
      .references(() => guests._id),
    roomId: text()
      .notNull()
      .references(() => rooms._id),
    roomTypeId: text()
      .notNull()
      .references(() => roomTypes._id),
    checkInTime: moment().notNull(),
    scheduledCheckOut: day().notNull(),
    actualCheckOutTime: moment(),
    keyCardsIssued: integer().notNull().default(1),
    status: stayStatus().notNull().default('IN_HOUSE'),
    guestAccessCode: text(),
    guestAccessCodeExpiresAt: moment(),
    doNotDisturb: boolean().notNull().default(false),
    dayFinished: boolean().notNull().default(false),
    dayFinishedAt: moment(),
    wakeUpCallTime: text(),
    turndownRequested: boolean().notNull().default(false),
    breakfastPreference: text(),
    dayFinishedNotes: text(),
    notes: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (stay) => [
    index().on(stay.guestId),
    index().on(stay.checkInTime),
    // A room can never have two guests at once
    uniqueIndex('stays_one_guest_per_room')
      .on(stay.roomId)
      .where(sql`status = 'IN_HOUSE'`)
  ]
);

/** The rooms a guest had during a stay, in order. */
export const stayRooms = pgTable(
  'stay_rooms',
  {
    _id: id(),
    stayId: text()
      .notNull()
      .references(() => stays._id, { onDelete: 'cascade' }),
    roomId: text()
      .notNull()
      .references(() => rooms._id),
    from: moment().notNull(),
    to: moment(),
    reason: text(),
    changedById: text().references(() => users._id)
  },
  (row) => [index().on(row.stayId)]
);

// ---- Bills and money

export const folios = pgTable(
  'folios',
  {
    _id: id(),
    folioNumber: text().notNull().unique(),
    reservationId: text()
      .notNull()
      .unique()
      .references(() => reservations._id),
    guestId: text()
      .notNull()
      .references(() => guests._id),
    roomId: text().references(() => rooms._id),
    subtotal: money().notNull().default(0),
    taxTotal: money().notNull().default(0),
    serviceChargeTotal: money().notNull().default(0),
    discountTotal: money().notNull().default(0),
    grandTotal: money().notNull().default(0),
    paidTotal: money().notNull().default(0),
    balance: money().notNull().default(0),
    status: folioStatus().notNull().default('OPEN'),
    closedAt: moment(),
    recalculatedAt: moment(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (folio) => [index().on(folio.guestId), index().on(folio.status), index().on(folio.createdAt)]
);

export const folioItems = pgTable(
  'folio_items',
  {
    _id: id(),
    folioId: text()
      .notNull()
      .references(() => folios._id, { onDelete: 'cascade' }),
    /** Keeps the lines of a bill in the order they were added. */
    line: serial().notNull(),
    date: moment().notNull(),
    category: chargeCategory().notNull(),
    description: text().notNull(),
    quantity: numeric({ precision: 10, scale: 2, mode: 'number' }).notNull().default(1),
    unitPrice: money().notNull(),
    subtotal: money().notNull(),
    tax: money().notNull().default(0),
    serviceCharge: money().notNull().default(0),
    total: money().notNull(),
    /** Number of the restaurant order the line came from. */
    referenceId: text(),
    postedById: text().references(() => users._id)
  },
  (item) => [index().on(item.folioId), index().on(item.date)]
);

export const payments = pgTable(
  'payments',
  {
    _id: id(),
    transactionId: text().notNull().unique(),
    folioId: text()
      .notNull()
      .references(() => folios._id),
    reservationId: text()
      .notNull()
      .references(() => reservations._id),
    guestId: text()
      .notNull()
      .references(() => guests._id),
    amount: money().notNull(),
    currency: text().notNull().default('ETB'),
    paymentMethod: paymentProvider().notNull(),
    status: paymentStatus().notNull().default('PENDING'),
    providerReference: text(),
    notes: text(),
    processedById: text().references(() => users._id),
    paidAt: moment(),
    refundedAt: moment(),
    refundAmount: money().notNull().default(0),
    refundReason: text(),
    metadata: jsonb().$type<Record<string, any>>(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (payment) => [
    index().on(payment.folioId),
    index().on(payment.reservationId),
    index().on(payment.paidAt),
    check('payments_amount_not_negative', sql`amount >= 0`),
    check('payments_refund_within_amount', sql`refund_amount >= 0 and refund_amount <= amount`)
  ]
);

/** Money given back to a guest. A payment can be refunded in parts, each part with its own record. */
export const refunds = pgTable(
  'refunds',
  {
    _id: id(),
    paymentId: text()
      .notNull()
      .references(() => payments._id),
    folioId: text()
      .notNull()
      .references(() => folios._id),
    reservationId: text()
      .notNull()
      .references(() => reservations._id),
    guestId: text()
      .notNull()
      .references(() => guests._id),
    amount: money().notNull(),
    /** How the money went back, which can differ from how it was paid. */
    method: paymentProvider().notNull(),
    reason: text().notNull(),
    reference: text(),
    processedById: text().references(() => users._id),
    refundedAt: moment().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (refund) => [
    index().on(refund.paymentId),
    index().on(refund.folioId),
    index().on(refund.refundedAt),
    check('refunds_amount_not_negative', sql`amount >= 0`)
  ]
);

export interface MethodTotal {
  method: string;
  received: number;
  refunded: number;
}

/** One staff member's time at the cash drawer, from counting the starting cash to counting it again. */
export const cashierShifts = pgTable(
  'cashier_shifts',
  {
    _id: id(),
    staffId: text()
      .notNull()
      .references(() => users._id),
    staffName: text().notNull(),
    status: shiftStatus().notNull().default('OPEN'),
    openedAt: moment().notNull(),
    openingCash: money().notNull(),
    closedAt: moment(),
    closedById: text().references(() => users._id),
    closedByName: text(),
    countedCash: money(),
    expectedCash: money(),
    difference: money(),
    notes: text(),
    /** The totals as they were when the shift was closed. */
    totals: jsonb().$type<MethodTotal[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (shift) => [
    index().on(shift.openedAt),
    uniqueIndex('cashier_shifts_one_open_per_staff')
      .on(shift.staffId)
      .where(sql`status = 'OPEN'`),
    check('cashier_shifts_cash_not_negative', sql`opening_cash >= 0`)
  ]
);

/** A closed hotel day with its final figures. Each day is closed once, in order. */
export const nightAudits = pgTable('night_audits', {
  _id: id(),
  day: day().notNull().unique(),
  closedAt: moment().notNull(),
  closedById: text().references(() => users._id),
  closedByName: text().notNull(),
  notes: text(),
  figures: jsonb().$type<Record<string, any>>().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt()
});

// ---- Housekeeping, repairs and guest requests

export const housekeepingTasks = pgTable(
  'housekeeping_tasks',
  {
    _id: id(),
    taskNumber: text().notNull().unique(),
    roomId: text()
      .notNull()
      .references(() => rooms._id),
    taskType: cleaningType().notNull().default('DEPARTURE_CLEAN'),
    priority: priority().notNull().default('MEDIUM'),
    stage: cleaningStage().notNull().default('DIRTY'),
    assignedStaffId: text().references(() => users._id),
    inspectedById: text().references(() => users._id),
    guestServiceRequestId: text().references((): AnyPgColumn => guestServiceRequests._id),
    notes: text(),
    startedAt: moment(),
    completedAt: moment(),
    inspectedAt: moment(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (task) => [index().on(task.roomId), index().on(task.stage)]
);

export const guestServiceRequests = pgTable(
  'guest_service_requests',
  {
    _id: id(),
    requestNumber: text().notNull().unique(),
    stayId: text()
      .notNull()
      .references(() => stays._id),
    roomId: text()
      .notNull()
      .references(() => rooms._id),
    roomNumber: text().notNull(),
    guestId: text()
      .notNull()
      .references(() => guests._id),
    guestName: text().notNull(),
    category: requestCategory().notNull(),
    item: text().notNull(),
    priority: priority().notNull().default('MEDIUM'),
    status: requestStatus().notNull().default('PENDING'),
    specialInstructions: text(),
    housekeepingTaskId: text().references(() => housekeepingTasks._id),
    assignedStaffId: text().references(() => users._id),
    assignedStaffName: text(),
    completedAt: moment(),
    completedById: text().references(() => users._id),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (request) => [index().on(request.stayId), index().on(request.status)]
);

export const maintenanceTickets = pgTable(
  'maintenance_tickets',
  {
    _id: id(),
    ticketNumber: text().notNull().unique(),
    roomId: text().references(() => rooms._id),
    facilityArea: text(),
    issueTitle: text().notNull(),
    description: text().notNull(),
    category: repairCategory().notNull().default('PLUMBING'),
    priority: repairPriority().notNull().default('MEDIUM'),
    status: repairStatus().notNull().default('OPEN'),
    blockRoomFromBooking: boolean().notNull().default(false),
    reportedById: text().references(() => users._id),
    reportedByName: text(),
    assignedToId: text().references(() => users._id),
    guestServiceRequestId: text().references(() => guestServiceRequests._id),
    resolutionNotes: text(),
    cost: money().notNull().default(0),
    resolvedAt: moment(),
    closedAt: moment(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (ticket) => [index().on(ticket.roomId), index().on(ticket.status)]
);

// ---- Restaurant

export const restaurantCategories = pgTable('restaurant_categories', {
  _id: id(),
  name: text().notNull().unique(),
  description: text(),
  displayOrder: integer().notNull().default(0),
  isActive: boolean().notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt()
});

export const menuItems = pgTable(
  'menu_items',
  {
    _id: id(),
    name: text().notNull(),
    categoryId: text()
      .notNull()
      .references(() => restaurantCategories._id),
    description: text().notNull(),
    price: money().notNull(),
    isAvailable: boolean().notNull().default(true),
    preparationTimeMinutes: integer().notNull().default(15),
    dietaryTags: textList(),
    image: text(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (item) => [index().on(item.categoryId), check('menu_items_price_not_negative', sql`price >= 0`)]
);

export const restaurantTables = pgTable('restaurant_tables', {
  _id: id(),
  tableNumber: text().notNull().unique(),
  capacity: integer().notNull().default(4),
  status: tableStatus().notNull().default('AVAILABLE'),
  currentOrderId: text().references((): AnyPgColumn => restaurantOrders._id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt()
});

export const restaurantOrders = pgTable(
  'restaurant_orders',
  {
    _id: id(),
    orderNumber: text().notNull().unique(),
    tableId: text().references(() => restaurantTables._id),
    orderType: orderType().notNull().default('DINE_IN'),
    subtotal: money().notNull().default(0),
    tax: money().notNull().default(0),
    serviceCharge: money().notNull().default(0),
    total: money().notNull().default(0),
    status: orderStatus().notNull().default('NEW'),
    chargedToRoom: boolean().notNull().default(false),
    roomId: text().references(() => rooms._id),
    stayId: text().references(() => stays._id),
    guestId: text().references(() => guests._id),
    folioId: text().references(() => folios._id),
    /** A payment method, or ROOM_CHARGE when the order is on a room bill. */
    paymentMethod: text(),
    serverStaffId: text().references(() => users._id),
    notes: text(),
    paidAt: moment(),
    /** Staff member who took the money, for their cashier shift. */
    paidToId: text().references(() => users._id),
    estimatedReadyMinutes: integer().default(20),
    estimatedReadyAt: moment(),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (order) => [index().on(order.status), index().on(order.stayId), index().on(order.createdAt), index().on(order.paidAt)]
);

export const orderItems = pgTable(
  'order_items',
  {
    _id: id(),
    orderId: text()
      .notNull()
      .references(() => restaurantOrders._id, { onDelete: 'cascade' }),
    line: serial().notNull(),
    menuItemId: text()
      .notNull()
      .references(() => menuItems._id),
    /** Name and price as they were when the order was made. */
    name: text().notNull(),
    quantity: integer().notNull(),
    unitPrice: money().notNull(),
    subtotal: money().notNull(),
    specialInstructions: text(),
    preparationTimeMinutes: integer().notNull().default(15)
  },
  (item) => [index().on(item.orderId), check('order_items_quantity_positive', sql`quantity >= 1`)]
);

// ---- History and alerts

export const auditLogs = pgTable(
  'audit_logs',
  {
    _id: id(),
    userId: text().references(() => users._id),
    userName: text().notNull(),
    action: text().notNull(),
    resource: text().notNull(),
    resourceId: text(),
    details: text(),
    ipAddress: text(),
    createdAt: createdAt()
  },
  (log) => [index().on(log.createdAt), index().on(log.action), index().on(log.resource)]
);

export const notifications = pgTable(
  'notifications',
  {
    _id: id(),
    title: text().notNull(),
    message: text().notNull(),
    type: notificationType().notNull(),
    referenceId: text(),
    referenceModel: text(),
    /** Who sees it. Empty means everyone. */
    targetRoles: text().array().notNull(),
    isRead: boolean().notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt()
  },
  (alert) => [index().on(alert.createdAt)]
);

// ---- Row types

export type User = typeof users.$inferSelect;
export type UserRole = User['role'];
export type HotelSettings = typeof hotelSettings.$inferSelect;
export type RoomType = typeof roomTypes.$inferSelect;
export type Room = typeof rooms.$inferSelect;
export type Guest = typeof guests.$inferSelect;
export type Reservation = typeof reservations.$inferSelect;
export type Stay = typeof stays.$inferSelect;
export type Folio = typeof folios.$inferSelect;
export type FolioItem = typeof folioItems.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type PaymentProvider = Payment['paymentMethod'];
export type CashierShift = typeof cashierShifts.$inferSelect;
export type HousekeepingTask = typeof housekeepingTasks.$inferSelect;
export type MaintenanceTicket = typeof maintenanceTickets.$inferSelect;
export type RestaurantOrder = typeof restaurantOrders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
