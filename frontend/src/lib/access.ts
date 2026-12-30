import type { UserRole } from '../context/AuthContext';

/** Which roles may open each staff page. Used by both the router and the sidebar so they cannot disagree. */
export const PAGE_ROLES: Record<string, UserRole[] | undefined> = {
  '/pms/dashboard': undefined,
  '/pms/front-desk': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'RECEPTIONIST'],
  '/pms/reservations': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT'],
  '/pms/calendar': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'RECEPTIONIST'],
  '/pms/rooms': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'RECEPTIONIST', 'HOUSEKEEPING', 'MAINTENANCE'],
  '/pms/guests': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'RECEPTIONIST'],
  '/pms/housekeeping': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'HOUSEKEEPING', 'RECEPTIONIST'],
  '/pms/maintenance': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'MAINTENANCE', 'HOUSEKEEPING', 'RECEPTIONIST'],
  '/pms/restaurant': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'RESTAURANT_STAFF'],
  '/pms/billing': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST'],
  '/pms/cashier': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST', 'RESTAURANT_STAFF'],
  '/pms/night-audit': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'ACCOUNTANT', 'RECEPTIONIST'],
  '/pms/reports': ['SUPER_ADMIN', 'HOTEL_MANAGER', 'ACCOUNTANT'],
  '/pms/staff': ['SUPER_ADMIN', 'HOTEL_MANAGER'],
  '/pms/settings': ['SUPER_ADMIN', 'HOTEL_MANAGER'],
  '/pms/audit-logs': ['SUPER_ADMIN', 'HOTEL_MANAGER']
};

export const canOpen = (path: string, role?: UserRole): boolean => {
  const roles = PAGE_ROLES[path];
  if (!roles) return true;
  if (!role) return false;
  // HOUSEKEEPER is the older name of the HOUSEKEEPING role.
  return roles.includes(role === 'HOUSEKEEPER' ? 'HOUSEKEEPING' : role);
};
