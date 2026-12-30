import { Response } from 'express';
import { AuditLog, HousekeepingTask, MaintenanceTicket, RestaurantOrder, RestaurantTable, Room, Stay } from '../models/index.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { buildReport } from '../services/reportService.js';
import { syncReservedRooms } from '../services/roomService.js';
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

    const [rooms, { arrivals, departures }, inHouseStays, todayOrders, tables, hkTasks, openMaintenanceCount, report, auditLogs] =
      await Promise.all([
        Room.find({ isActive: true }).populate('roomType').sort({ floor: 1, roomNumber: 1 }),
        getTodaysMovements(),
        seesGuests
          ? Stay.find({ status: 'IN_HOUSE' }).populate('guest').populate('room').populate('reservation').sort({ checkInTime: -1 }).limit(10)
          : [],
        seesRestaurant
          ? RestaurantOrder.find({ createdAt: { $gte: dayStart(today), $lt: dayStart(addDays(today, 1)) } })
              .populate('table')
              .populate('room')
              .sort({ createdAt: -1 })
          : [],
        RestaurantTable.find().sort({ tableNumber: 1 }),
        HousekeepingTask.find({ stage: { $ne: 'READY' } })
          .populate('room')
          .populate('assignedStaff', 'name email')
          .sort({ createdAt: -1 })
          .limit(10),
        MaintenanceTicket.countDocuments({ status: { $in: ['OPEN', 'ASSIGNED', 'IN_PROGRESS'] } }),
        seesMoney ? buildReport(today, today) : null,
        isManager ? AuditLog.find().sort({ createdAt: -1 }).limit(8) : []
      ]);

    const withStatus = (...statuses: string[]) => rooms.filter((room) => statuses.includes(room.status)).length;
    const dirtyRooms = rooms.filter((room) => room.cleanStatus === 'DIRTY' && room.status !== 'CLEANING');
    const cleaningRooms = rooms.filter((room) => room.status === 'CLEANING');
    const cleanCount = rooms.filter((room) => room.cleanStatus === 'CLEAN').length;
    const inspectedCount = rooms.filter((room) => room.cleanStatus === 'INSPECTED').length;
    const totalRooms = rooms.length;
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
      ...(isManager && { manager: { recentAuditLogs: auditLogs } })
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
