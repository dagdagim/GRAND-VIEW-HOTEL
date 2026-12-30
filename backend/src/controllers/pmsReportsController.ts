import { Response } from 'express';
import { and, asc, desc, eq, gte, inArray, lt, ne } from 'drizzle-orm';
import {
  auditLogs,
  db,
  housekeepingTasks,
  maintenanceTickets,
  restaurantOrders,
  restaurantTables,
  rooms,
  stays
} from '../db/index.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { buildReport } from '../services/reportService.js';
import { OPEN_REPAIR, syncReservedRooms } from '../services/roomService.js';
import { getTodaysMovements } from './pmsFrontDeskController.js';
import { addDays, dayStart, hotelDay } from '../utils/hotelTime.js';
import { sendError } from '../utils/http.js';

/** Today's work for the signed-in role. Money, guests and activity go only to roles that need them. */
export const getDashboardSummary = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const role = req.user?.role || '';
    const isManager = ['SUPER_ADMIN', 'HOTEL_MANAGER'].includes(role);
    const seesMoney = isManager || role === 'ACCOUNTANT';
    const seesGuests = isManager || role === 'RECEPTIONIST';
    const seesRestaurant = isManager || role === 'RESTAURANT_STAFF';
    const today = hotelDay();
    await syncReservedRooms();

    const [allRooms, { arrivals, departures }, inHouseStays, todayOrders, tables, hkTasks, openMaintenanceCount, report, recentLogs] =
      await Promise.all([
        db().query.rooms.findMany({
          where: eq(rooms.isActive, true),
          with: { roomType: true },
          orderBy: [asc(rooms.floor), asc(rooms.roomNumber)]
        }),
        getTodaysMovements(),
        seesGuests
          ? db().query.stays.findMany({
              where: eq(stays.status, 'IN_HOUSE'),
              with: { guest: true, room: true, reservation: true },
              orderBy: desc(stays.checkInTime),
              limit: 10
            })
          : [],
        seesRestaurant
          ? db().query.restaurantOrders.findMany({
              where: and(
                gte(restaurantOrders.createdAt, dayStart(today)),
                lt(restaurantOrders.createdAt, dayStart(addDays(today, 1)))
              ),
              with: { table: true, room: true, items: true },
              orderBy: desc(restaurantOrders.createdAt)
            })
          : [],
        db().select().from(restaurantTables).orderBy(asc(restaurantTables.tableNumber)),
        db().query.housekeepingTasks.findMany({
          where: ne(housekeepingTasks.stage, 'READY'),
          with: { room: true, assignedStaff: { columns: { _id: true, name: true, email: true } } },
          orderBy: desc(housekeepingTasks.createdAt),
          limit: 10
        }),
        db().$count(maintenanceTickets, inArray(maintenanceTickets.status, OPEN_REPAIR)),
        seesMoney ? buildReport(today, today) : null,
        isManager ? db().select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(8) : []
      ]);

    const withStatus = (...statuses: string[]) => allRooms.filter((room) => statuses.includes(room.status)).length;
    const dirtyRooms = allRooms.filter((room) => room.cleanStatus === 'DIRTY' && room.status !== 'CLEANING');
    const cleaningRooms = allRooms.filter((room) => room.status === 'CLEANING');
    const cleanCount = allRooms.filter((room) => room.cleanStatus === 'CLEAN').length;
    const inspectedCount = allRooms.filter((room) => room.cleanStatus === 'INSPECTED').length;
    const totalRooms = allRooms.length;
    const occupiedRooms = withStatus('OCCUPIED');
    const percentOfRooms = (count: number) => (totalRooms ? Math.round((count / totalRooms) * 100) : 0);
    const restaurantRevenueToday = todayOrders
      .filter((order) => order.status === 'PAID' || (order.chargedToRoom && order.status !== 'CANCELLED'))
      .reduce((total, order) => total + order.total, 0);
    const tablesWith = (status: string) => tables.filter((table) => table.status === status).length;

    res.json({
      status: 'success',
      role,
      metrics: {
        totalRooms,
        occupiedRooms,
        availableRooms: withStatus('AVAILABLE'),
        reservedRooms: withStatus('RESERVED'),
        cleaningRooms: cleaningRooms.length,
        dirtyRoomsCount: dirtyRooms.length,
        emptyDirtyRooms: withStatus('DIRTY'),
        maintenanceRooms: withStatus('MAINTENANCE', 'OUT_OF_SERVICE'),
        occupancyRate: percentOfRooms(occupiedRooms),
        todayArrivalsCount: arrivals.length,
        todayDeparturesCount: departures.length,
        openMaintenanceCount,
        housekeepingProgress: percentOfRooms(cleanCount + inspectedCount),
        tablesOccupied: tablesWith('OCCUPIED'),
        tablesAvailable: tablesWith('AVAILABLE'),
        totalTables: tables.length,
        restaurantOrdersTodayCount: todayOrders.length,
        ...(report && {
          revenueToday: report.summary.totalRevenue,
          roomRevenueToday: report.summary.roomRevenue,
          restaurantRevenueToday: report.summary.fbRevenue,
          otherRevenueToday: report.summary.otherRevenue,
          paymentsReceivedToday: report.summary.paymentsReceived
        })
      },
      rooms: allRooms.map(({ roomNumber, floor, status }) => ({ roomNumber, floor, status })),
      ...(seesGuests && { receptionist: { arrivals, departures, inHouseStays } }),
      ...(seesRestaurant && {
        restaurant: {
          todayOrders,
          revenueToday: restaurantRevenueToday,
          tables,
          tablesOccupied: tablesWith('OCCUPIED'),
          tablesAvailable: tablesWith('AVAILABLE'),
          roomChargeOrders: todayOrders.filter((order) => order.chargedToRoom)
        }
      }),
      housekeeping: {
        dirtyRooms,
        cleaningRooms,
        dirtyCount: dirtyRooms.length,
        cleaningCount: cleaningRooms.length,
        inspectedCount,
        cleanCount,
        progressPct: percentOfRooms(cleanCount + inspectedCount),
        tasks: hkTasks
      },
      ...(isManager && { manager: { recentAuditLogs: recentLogs } })
    });
  } catch (error) {
    sendError(res, error);
  }
};

export const getReports = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const today = hotelDay();
    const range = String(req.query.range || '30d').toLowerCase();
    const starts: Record<string, Date> = {
      today,
      '7d': addDays(today, -6),
      '30d': addDays(today, -29),
      this_month: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1))
    };
    const from = starts[range] || starts['30d'];
    const { totalRooms, ...data } = await buildReport(from, today);
    res.json({ status: 'success', data, range, from, to: today, totalRooms });
  } catch (error) {
    sendError(res, error);
  }
};
