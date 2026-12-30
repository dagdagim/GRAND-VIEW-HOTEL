import { and, eq, gte, inArray, lt, ne, or } from 'drizzle-orm';
import { db, folioItems, reservations, restaurantOrders, rooms, roomTypes, stays } from '../db/index.js';
import { moneyMoves } from './cashService.js';
import { addDays, dayKey, dayStart, hotelDay } from '../utils/hotelTime.js';
import { round2 } from '../utils/pricing.js';

const SOURCE_LABELS: Record<string, string> = {
  WEBSITE: 'Website',
  WALK_IN: 'Walk-in',
  PHONE: 'Phone',
  EMAIL: 'Email',
  TRAVEL_AGENT: 'Travel agent',
  CORPORATE: 'Corporate',
  OTHER: 'Other'
};

interface DayRow {
  date: string;
  roomsOccupied: number;
  roomRevenue: number;
  fbRevenue: number;
  otherRevenue: number;
}

/**
 * Hotel figures for a range of days, both ends included, counted only from recorded stays, orders,
 * charges and payments. Revenue is before VAT, service charge and discounts, on the day it was earned.
 */
export const buildReport = async (from: Date, to: Date) => {
  const end = addDays(to, 1);
  const start = dayStart(from);
  const finish = dayStart(end);

  const [totalRooms, types, guestStays, orders, items, moves, bookings] = await Promise.all([
    db().$count(rooms, eq(rooms.isActive, true)),
    db().select().from(roomTypes),
    db().query.stays.findMany({
      where: and(lt(stays.checkInTime, finish), or(eq(stays.status, 'IN_HOUSE'), gte(stays.actualCheckOutTime, start))),
      with: { reservation: { columns: { pricing: true } } }
    }),
    db()
      .select({ subtotal: restaurantOrders.subtotal, createdAt: restaurantOrders.createdAt })
      .from(restaurantOrders)
      .where(
        and(
          gte(restaurantOrders.createdAt, start),
          lt(restaurantOrders.createdAt, finish),
          or(eq(restaurantOrders.status, 'PAID'), and(eq(restaurantOrders.chargedToRoom, true), ne(restaurantOrders.status, 'CANCELLED')))
        )
      ),
    db()
      .select()
      .from(folioItems)
      .where(and(gte(folioItems.date, start), lt(folioItems.date, finish), ne(folioItems.category, 'ROOM_CHARGE'))),
    moneyMoves(start, finish),
    db()
      .select({ source: reservations.source, nights: reservations.nights })
      .from(reservations)
      .where(
        and(
          gte(reservations.checkInDate, from),
          lt(reservations.checkInDate, end),
          inArray(reservations.status, ['CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'])
        )
      )
  ]);

  const days = new Map<string, DayRow>();
  for (let day = from; day < end; day = addDays(day, 1)) {
    const date = dayKey(day);
    days.set(date, { date, roomsOccupied: 0, roomRevenue: 0, fbRevenue: 0, otherRevenue: 0 });
  }
  const byType = new Map(
    types.map((type) => [type._id, { name: type.name, code: type.code, roomsSold: 0, revenue: 0 }])
  );

  // One room night for each night slept: arrival day up to, not including, the departure day
  const today = hotelDay();
  for (const stay of guestStays) {
    const arrival = hotelDay(stay.checkInTime);
    const departure = stay.actualCheckOutTime ? hotelDay(stay.actualCheckOutTime) : addDays(today, 1);
    const lastNight = departure > arrival ? departure : addDays(arrival, 1);
    const rate = stay.reservation.pricing.roomRatePerNight;
    for (let day = arrival > from ? arrival : from; day < lastNight && day < end; day = addDays(day, 1)) {
      const row = days.get(dayKey(day))!;
      row.roomsOccupied += 1;
      row.roomRevenue += rate;
      const type = byType.get(stay.roomTypeId);
      if (type) {
        type.roomsSold += 1;
        type.revenue += rate;
      }
    }
  }

  for (const order of orders) days.get(dayKey(hotelDay(order.createdAt)))!.fbRevenue += order.subtotal;
  for (const item of items) {
    // Items with a reference come from a restaurant order, which is counted above
    if (item.referenceId) continue;
    const row = days.get(dayKey(hotelDay(item.date)))!;
    if (item.category === 'RESTAURANT' || item.category === 'ROOM_SERVICE') row.fbRevenue += item.subtotal;
    else row.otherRevenue += item.subtotal;
  }

  const rows = [...days.values()];
  const sum = (key: Exclude<keyof DayRow, 'date'>) => rows.reduce((total, row) => total + row[key], 0);
  const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);
  const nightsSold = sum('roomsOccupied');
  const nightsToSell = totalRooms * rows.length;
  const roomRevenue = sum('roomRevenue');

  const sources = new Map<string, number>();
  for (const { source } of bookings) sources.set(source, (sources.get(source) || 0) + 1);
  const methods = new Map<string, number>();
  for (const { method, amount } of moves) methods.set(method, (methods.get(method) || 0) + amount);

  return {
    totalRooms,
    summary: {
      occupancyRate: percent(nightsSold, nightsToSell),
      roomNightsSold: nightsSold,
      adr: nightsSold ? round2(roomRevenue / nightsSold) : 0,
      revPar: nightsToSell ? round2(roomRevenue / nightsToSell) : 0,
      roomRevenue: round2(roomRevenue),
      fbRevenue: round2(sum('fbRevenue')),
      otherRevenue: round2(sum('otherRevenue')),
      totalRevenue: round2(roomRevenue + sum('fbRevenue') + sum('otherRevenue')),
      paymentsReceived: round2(moves.reduce((total, move) => total + move.amount, 0)),
      refundsGiven: round2(moves.reduce((total, move) => total - Math.min(0, move.amount), 0)),
      totalBookings: bookings.length,
      avgLengthOfStay: bookings.length
        ? Math.round((bookings.reduce((total, item) => total + item.nights, 0) / bookings.length) * 10) / 10
        : 0
    },
    dailyMetrics: rows.map((row) => ({
      ...row,
      roomRevenue: round2(row.roomRevenue),
      fbRevenue: round2(row.fbRevenue),
      otherRevenue: round2(row.otherRevenue),
      occupancyRate: percent(row.roomsOccupied, totalRooms),
      totalRevenue: round2(row.roomRevenue + row.fbRevenue + row.otherRevenue)
    })),
    sourceDistribution: [...sources]
      .map(([source, count]) => ({ source: SOURCE_LABELS[source] || source, count, percentage: Math.round(percent(count, bookings.length)) }))
      .sort((a, b) => b.count - a.count),
    paymentMethods: [...methods]
      .map(([method, amount]) => ({ method, amount: round2(amount) }))
      .sort((a, b) => b.amount - a.amount),
    roomTypePerformance: [...byType.values()].filter((type) => type.roomsSold > 0).sort((a, b) => b.revenue - a.revenue)
  };
};
