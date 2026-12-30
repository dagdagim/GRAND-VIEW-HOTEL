import { Router } from 'express';
import { authenticate, authorize } from '../middleware/auth.js';

// Controllers
import * as ReservationCtrl from '../controllers/pmsReservationController.js';
import * as FrontDeskCtrl from '../controllers/pmsFrontDeskController.js';
import * as RoomCtrl from '../controllers/pmsRoomController.js';
import * as TapeChartCtrl from '../controllers/pmsTapeChartController.js';
import * as GuestCtrl from '../controllers/pmsGuestController.js';
import * as FolioCtrl from '../controllers/pmsFolioController.js';
import * as HousekeepingCtrl from '../controllers/pmsHousekeepingController.js';
import * as MaintenanceCtrl from '../controllers/pmsMaintenanceController.js';
import * as RestaurantCtrl from '../controllers/pmsRestaurantController.js';
import * as ReportsCtrl from '../controllers/pmsReportsController.js';
import * as CashCtrl from '../controllers/pmsCashController.js';
import * as SettingsCtrl from '../controllers/pmsSettingsController.js';
import { listStaffDirectory } from '../controllers/authController.js';

const router = Router();

// Protect all PMS routes with authentication
router.use(authenticate);

// Who may use what. These match the pages each role can open in the staff system.
// The super admin always has access.
const manager = authorize('HOTEL_MANAGER');
const frontDesk = authorize('HOTEL_MANAGER', 'RECEPTIONIST');
const billing = authorize('HOTEL_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT');
const finance = authorize('HOTEL_MANAGER', 'ACCOUNTANT');
const rooms = authorize('HOTEL_MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING', 'MAINTENANCE');
const housekeeping = authorize('HOTEL_MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING');
const cashier = authorize('HOTEL_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT', 'RESTAURANT_STAFF');
const restaurant = authorize('HOTEL_MANAGER', 'RESTAURANT_STAFF');

// ==================== DASHBOARD & REPORTS ====================
router.get('/dashboard', ReportsCtrl.getDashboardSummary);
router.get('/reports', finance, ReportsCtrl.getReports);

// ==================== FRONT DESK ====================
router.get('/frontdesk/board', frontDesk, FrontDeskCtrl.getFrontDeskBoard);
router.post('/frontdesk/check-in', frontDesk, FrontDeskCtrl.checkInGuest);
router.post('/frontdesk/check-out', frontDesk, FrontDeskCtrl.checkOutGuest);
router.post('/frontdesk/confirm-chapa-checkout', frontDesk, FrontDeskCtrl.confirmChapaCheckout);
router.post('/frontdesk/transfer-room', frontDesk, FrontDeskCtrl.transferRoom);
router.get('/frontdesk/room/:roomNumber/portal-access', frontDesk, FrontDeskCtrl.getRoomPortalDetails);
router.post('/frontdesk/room/:roomNumber/regenerate-passcode', frontDesk, FrontDeskCtrl.regenerateRoomPasscode);
router.post('/frontdesk/room/:roomNumber/send-passcode-email', frontDesk, FrontDeskCtrl.sendRoomPasscodeEmail);
router.get('/frontdesk/stay/:stayId/checkout-summary', frontDesk, FrontDeskCtrl.getCheckOutSummary);
router.get('/frontdesk/service-requests', frontDesk, FrontDeskCtrl.listGuestRequests);
router.post('/frontdesk/service-requests/:id/dispatch-housekeeping', frontDesk, FrontDeskCtrl.dispatchGuestRequestToHousekeeping);
router.patch('/frontdesk/service-requests/:id/status', frontDesk, FrontDeskCtrl.updateGuestRequestStatus);

// ==================== RESERVATIONS & TAPE CHART ====================
router.get('/reservations', billing, ReservationCtrl.listReservations);
router.get('/reservations/availability', frontDesk, ReservationCtrl.listAvailability);
router.get('/reservations/:id', billing, ReservationCtrl.getReservationDetails);
router.post('/reservations', frontDesk, ReservationCtrl.createStaffReservation);
router.post('/reservations/walk-in', frontDesk, ReservationCtrl.createWalkInReservation);
router.patch('/reservations/:id', frontDesk, ReservationCtrl.changeReservation);
router.post('/reservations/:id/cancel', frontDesk, ReservationCtrl.cancelReservation);
router.post('/reservations/:id/no-show', frontDesk, ReservationCtrl.markNoShow);
router.get('/reservations/:id/available-rooms', frontDesk, ReservationCtrl.listRoomsForReservation);
router.post('/reservations/:id/assign-room', frontDesk, ReservationCtrl.assignRoom);
router.get('/calendar/tape-chart', frontDesk, TapeChartCtrl.getTapeChartData);

// ==================== ROOMS & ROOM TYPES ====================
router.get('/rooms', rooms, RoomCtrl.listRooms);
router.post('/rooms', manager, RoomCtrl.createRoom);
router.patch('/rooms/:id/status', rooms, RoomCtrl.updateRoomStatus);
router.get('/room-types', RoomCtrl.listRoomTypes);
router.patch('/room-types/:id', manager, RoomCtrl.updateRoomType);

// ==================== GUESTS ====================
router.get('/guests', billing, GuestCtrl.listGuests);
router.get('/guests/:id', billing, GuestCtrl.getGuestProfile);
router.post('/guests', frontDesk, GuestCtrl.createGuest);
router.patch('/guests/:id', frontDesk, GuestCtrl.updateGuest);

// ==================== FOLIO, BILLING & INVOICES ====================
router.get('/folios', billing, FolioCtrl.listFolios);
router.get('/folios/:id', billing, FolioCtrl.getFolioDetails);
router.post('/folios/:id/charges', billing, FolioCtrl.addFolioCharge);
router.post('/folios/:id/payments', billing, FolioCtrl.processPayment);
router.post('/folios/:id/payments/:paymentId/refund', billing, FolioCtrl.refundPayment);
router.post('/folios/:id/discount', finance, FolioCtrl.applyDiscount);
router.get('/folios/:id/invoice', billing, FolioCtrl.getInvoice);

// ==================== CASHIER SHIFTS & NIGHT AUDIT ====================
router.get('/shifts/mine', cashier, CashCtrl.getMyShift);
router.get('/shifts', cashier, CashCtrl.listShifts);
router.get('/shifts/:id', cashier, CashCtrl.getShift);
router.post('/shifts', cashier, CashCtrl.openShift);
router.post('/shifts/:id/close', cashier, CashCtrl.closeShift);
router.get('/night-audit', billing, CashCtrl.getNightAudit);
router.post('/night-audit', billing, CashCtrl.closeHotelDay);

// ==================== HOUSEKEEPING ====================
router.get('/housekeeping/tasks', housekeeping, HousekeepingCtrl.listHousekeepingTasks);
router.post('/housekeeping/tasks', housekeeping, HousekeepingCtrl.createHousekeepingTask);
router.patch('/housekeeping/tasks/:id/stage', housekeeping, HousekeepingCtrl.updateTaskStage);

// ==================== MAINTENANCE ====================
router.get('/maintenance/tickets', rooms, MaintenanceCtrl.listMaintenanceTickets);
router.post('/maintenance/tickets', rooms, MaintenanceCtrl.createMaintenanceTicket);
router.patch('/maintenance/tickets/:id', rooms, MaintenanceCtrl.updateMaintenanceTicket);

// ==================== RESTAURANT POS ====================
router.get('/restaurant/catalog', restaurant, RestaurantCtrl.getMenuCatalog);
router.get('/restaurant/in-house-rooms', restaurant, RestaurantCtrl.listInHouseRooms);
router.get('/restaurant/orders', restaurant, RestaurantCtrl.listOrders);
router.post('/restaurant/orders', restaurant, RestaurantCtrl.createOrder);
router.patch('/restaurant/orders/:id/status', restaurant, RestaurantCtrl.updateOrderStatus);
router.patch('/restaurant/orders/:id/timer', restaurant, RestaurantCtrl.setOrderTimer);
router.patch('/restaurant/rooms/:roomNumber/orders', restaurant, RestaurantCtrl.batchUpdateRoomOrders);
router.post('/restaurant/orders/:id/charge-room', restaurant, RestaurantCtrl.chargeOrderToRoom);

// ==================== SETTINGS, AUDIT & NOTIFICATIONS ====================
router.get('/settings', SettingsCtrl.getHotelSettings);
router.patch('/settings', manager, SettingsCtrl.updateHotelSettings);
router.get('/audit-logs', manager, SettingsCtrl.listAuditLogs);
router.get('/staff-directory', listStaffDirectory);
router.patch('/notifications/read-all', SettingsCtrl.markAllNotificationsAsRead);
router.get('/notifications', SettingsCtrl.listNotifications);
router.patch('/notifications/:id/read', SettingsCtrl.markNotificationAsRead);

export default router;
