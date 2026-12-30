import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BedDouble,
  Bell,
  CalendarCheck,
  CalendarRange,
  ConciergeBell,
  ExternalLink,
  LayoutDashboard,
  LogOut,
  Menu,
  MoonStar,
  PanelLeft,
  Plus,
  Receipt,
  ScrollText,
  Settings,
  Sparkles,
  UserCog,
  Users,
  UtensilsCrossed,
  Wallet,
  Wrench,
  X
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { toast } from './Feedback';
import { Button } from './Form';
import { formatDateTime } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import { readable } from '../../lib/labels';
import api from '../../api/client';
import { canOpen } from '../../lib/access';
import { Glide } from '../../lib/motion';

type Icon = React.ComponentType<{ className?: string }>;
interface NavItem {
  name: string;
  path: string;
  icon: Icon;
}

const GROUPS: { title: string; items: NavItem[] }[] = [
  {
    title: 'Reception',
    items: [
      { name: 'Dashboard', path: '/pms/dashboard', icon: LayoutDashboard },
      { name: 'Front desk', path: '/pms/front-desk', icon: ConciergeBell },
      { name: 'Reservations', path: '/pms/reservations', icon: CalendarCheck },
      { name: 'Room calendar', path: '/pms/calendar', icon: CalendarRange },
      { name: 'Rooms', path: '/pms/rooms', icon: BedDouble },
      { name: 'Guests', path: '/pms/guests', icon: Users }
    ]
  },
  {
    title: 'Service',
    items: [
      { name: 'Housekeeping', path: '/pms/housekeeping', icon: Sparkles },
      { name: 'Maintenance', path: '/pms/maintenance', icon: Wrench },
      { name: 'Restaurant', path: '/pms/restaurant', icon: UtensilsCrossed }
    ]
  },
  {
    title: 'Money',
    items: [
      { name: 'Billing', path: '/pms/billing', icon: Receipt },
      { name: 'Cashier shift', path: '/pms/cashier', icon: Wallet },
      { name: 'Night audit', path: '/pms/night-audit', icon: MoonStar },
      { name: 'Reports', path: '/pms/reports', icon: BarChart3 }
    ]
  },
  {
    title: 'Management',
    items: [
      { name: 'Staff', path: '/pms/staff', icon: UserCog },
      { name: 'Hotel settings', path: '/pms/settings', icon: Settings },
      { name: 'Staff activity', path: '/pms/audit-logs', icon: ScrollText }
    ]
  }
];

/** The first four of these that a role may open are one tap away on phones and tablets. */
const QUICK = ['dashboard', 'front-desk', 'reservations', 'rooms', 'housekeeping', 'maintenance', 'restaurant', 'billing', 'cashier', 'reports'].map(
  (page) => `/pms/${page}`
);
const ALL = GROUPS.flatMap((group) => group.items);

/** Three lit windows and a dark one. */
const Mark: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 32 32" className={`h-8 w-8 shrink-0 ${className}`} aria-hidden>
    <rect width="32" height="32" rx="4" fill="#24423a" />
    <path d="M8 8h6v7H8zM18 8h6v7h-6zM8 18h6v7H8z" fill="#e8b454" />
    <path d="M18 18h6v7h-6z" fill="#3d6156" />
  </svg>
);

const hotelClock = () =>
  new Date().toLocaleString('en-GB', {
    timeZone: 'Africa/Addis_Ababa',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });

export const PmsLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const [clock, setClock] = useState(hotelClock);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('hotel_pms_sidebar') === 'collapsed');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const notificationsRef = useRef<HTMLDivElement>(null);

  const toggleSidebar = () => {
    setSidebarCollapsed((collapsed) => {
      localStorage.setItem('hotel_pms_sidebar', collapsed ? 'open' : 'collapsed');
      return !collapsed;
    });
  };

  // Close the phone menu and the alerts list after moving to another page
  useEffect(() => {
    setMobileNavOpen(false);
    setShowNotifications(false);
  }, [pathname]);

  // Close the alerts list on an outside click or Escape
  useEffect(() => {
    if (!showNotifications && !mobileNavOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!notificationsRef.current?.contains(event.target as Node)) setShowNotifications(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setShowNotifications(false);
      setMobileNavOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showNotifications, mobileNavOpen]);

  useEffect(() => {
    const timer = setInterval(() => setClock(hotelClock()), 10_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await api.get('/pms/notifications');
        setUnreadCount(res.data.unreadCount || 0);
        setNotifications(res.data.notifications || []);
      } catch {
        // The next round tries again
      }
    };
    load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, []);

  const openNotification = async (item: any) => {
    if (isNightNote(item) && canOpen('/pms/front-desk', user?.role)) {
      setShowNotifications(false);
      navigate('/pms/front-desk');
    }
    if (item.isRead) return;
    try {
      await api.patch(`/pms/notifications/${item._id}/read`);
      setNotifications((items) => items.map((n) => (n._id === item._id ? { ...n, isRead: true } : n)));
      setUnreadCount((count) => Math.max(0, count - 1));
    } catch {
      // It stays unread
    }
  };

  const markAllRead = async () => {
    try {
      await api.patch('/pms/notifications/read-all');
      setNotifications((items) => items.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not mark the alerts as read.'));
    }
  };

  /** A guest has finished the day: do not disturb, wake-up call and breakfast wishes. */
  const isNightNote = (item: any) => item.type === 'GUEST_DAY_FINISHED' || item.title?.includes('Day Finished');

  const groups = GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => canOpen(item.path, user?.role)) })).filter(
    (group) => group.items.length > 0
  );
  const quick = QUICK.filter((path) => canOpen(path, user?.role))
    .slice(0, 4)
    .map((path) => ALL.find((item) => item.path === path)!);

  // On phones the menu always opens at full width
  const compact = sidebarCollapsed && !mobileNavOpen;
  const sideLink = `flex items-center gap-3 rounded px-3 text-sm transition-colors duration-200 min-h-[44px] lg:min-h-[36px] ${compact ? 'justify-center' : ''}`;

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-white font-body text-ink">
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 animate-fade-in bg-pine-dark/60 lg:hidden" onClick={() => setMobileNavOpen(false)} />
      )}

      {/* The menu: a drawer on phones and tablets, a column on wider screens */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] flex-col bg-pine-dark text-white lg:static lg:z-30 lg:flex lg:shrink-0 lg:animate-none lg:transition-[width] lg:duration-200 ${
          mobileNavOpen ? 'flex animate-slide-in' : 'hidden'
        } ${sidebarCollapsed ? 'lg:w-18' : 'lg:w-60'}`}
      >
        <div className={`flex h-16 shrink-0 items-center gap-2.5 px-4 ${compact ? 'justify-center' : ''}`}>
          {!compact && (
            <Link to="/pms/dashboard" className="flex min-w-0 flex-1 items-center gap-2.5">
              <Mark />
              <span className="min-w-0">
                <span className="block font-display text-lg leading-tight">Grand View</span>
                <span className="block text-xs leading-tight text-white/70">Staff system</span>
              </span>
            </Link>
          )}
          <button
            type="button"
            onClick={toggleSidebar}
            className="hidden rounded p-2 text-white/70 transition-colors hover:bg-white/10 hover:text-white lg:block"
            aria-label={compact ? 'Expand menu' : 'Collapse menu'}
            title={compact ? 'Expand menu' : 'Collapse menu'}
          >
            <PanelLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="-mr-2 rounded p-3 text-white/70 hover:text-white lg:hidden"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Staff pages" className="relative flex-1 space-y-3 overflow-y-auto px-3 pb-3 pt-1">
          <Glide on={`${pathname} ${compact} ${user?.role}`} className="rounded bg-white/10" />
          {groups.map((group) => (
            <div key={group.title}>
              {compact ? (
                <hr className="mx-3 mb-3 border-white/15 first:hidden" />
              ) : (
                <p className="px-3 pb-1 pt-1.5 text-xs text-white/60">{group.title}</p>
              )}
              {group.items.map(({ name, path, icon: ItemIcon }) => {
                const active = pathname === path;
                return (
                  <Link
                    key={path}
                    to={path}
                    title={compact ? name : undefined}
                    aria-label={compact ? name : undefined}
                    aria-current={active ? 'page' : undefined}
                    data-on={active}
                    className={`relative ${sideLink} ${active ? 'font-semibold text-white' : 'text-white/80 hover:bg-white/5 hover:text-white'}`}
                  >
                    <ItemIcon className={`h-4 w-4 shrink-0 transition-colors ${active ? 'text-lamp' : 'text-white/60'}`} />
                    {!compact && name}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className={`flex shrink-0 gap-1 border-t border-white/15 p-3 ${compact ? 'flex-col' : ''}`}>
          <Link
            to="/"
            target="_blank"
            title="Hotel website"
            aria-label="Hotel website"
            className={`${sideLink} flex-1 !gap-2 text-white/80 hover:bg-white/5 hover:text-white`}
          >
            <ExternalLink className="h-4 w-4 shrink-0 text-white/60" />
            {!compact && 'Website'}
          </Link>
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
            className={`${sideLink} flex-1 !gap-2 text-white/80 hover:bg-white/5 hover:text-white`}
          >
            <LogOut className="h-4 w-4 shrink-0 text-white/60" />
            {!compact && 'Sign out'}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="no-print z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-white px-4 lg:h-16 lg:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <Link to="/pms/dashboard" aria-label="Dashboard" className="lg:hidden">
              <Mark />
            </Link>
            <time className="truncate text-sm tabular-nums text-ink-soft" title="Time in Addis Ababa">
              {clock}
            </time>
          </div>

          <div className="flex items-center gap-1.5 lg:gap-3">
            {canOpen('/pms/front-desk', user?.role) && pathname !== '/pms/front-desk' && (
              <Button small variant="secondary" icon={Plus} onClick={() => navigate('/pms/front-desk?action=walkin')} aria-label="New walk-in" className="min-h-[40px]">
                <span className="hidden sm:inline">New walk-in</span>
              </Button>
            )}

            <div className="relative" ref={notificationsRef}>
              <button
                type="button"
                aria-label={unreadCount > 0 ? `Alerts, ${unreadCount} unread` : 'Alerts'}
                aria-expanded={showNotifications}
                onClick={() => setShowNotifications(!showNotifications)}
                className="relative rounded p-2.5 text-ink-soft transition-colors hover:bg-mist"
                title="Notifications"
              >
                <Bell key={unreadCount} className={`h-5 w-5 origin-top ${unreadCount > 0 ? 'animate-ring' : ''}`} />
                {unreadCount > 0 && (
                  <span
                    key={unreadCount}
                    className="absolute right-0.5 top-0.5 h-[18px] min-w-[18px] animate-bump rounded-full bg-madder px-1 text-center text-[11px] font-bold leading-[18px] text-white ring-2 ring-white"
                  >
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="fixed inset-x-3 top-14 z-50 mt-2 animate-pop-in overflow-hidden rounded-md border border-line bg-white shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:w-96">
                  <div className="flex items-center justify-between border-b border-line px-4 py-3">
                    <h2 className="text-sm font-semibold">
                      Alerts{unreadCount > 0 && <span className="ml-1.5 font-normal text-moss">{unreadCount} new</span>}
                    </h2>
                    {unreadCount > 0 && (
                      <button type="button" onClick={markAllRead} className="text-sm font-semibold text-pine hover:underline">
                        Mark all as read
                      </button>
                    )}
                  </div>
                  {notifications.length === 0 ? (
                    <p className="px-4 py-8 text-center text-sm text-moss">No alerts yet.</p>
                  ) : (
                    <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto sm:max-h-96">
                      {notifications.slice(0, 8).map((item) => (
                        <li key={item._id}>
                          <button type="button" onClick={() => openNotification(item)} className="flex w-full gap-3 px-4 py-3 text-left hover:bg-mist">
                            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.isRead ? 'bg-transparent' : 'bg-lamp'}`} />
                            <span className="min-w-0">
                              <span className={`block text-sm ${item.isRead ? 'text-ink-soft' : 'font-semibold text-ink'}`}>
                                {item.title}
                                {!item.isRead && <span className="sr-only"> (new)</span>}
                              </span>
                              <span className="mt-0.5 block whitespace-pre-line break-words text-[13px] leading-relaxed text-ink-soft">{item.message}</span>
                              <span className="mt-1 block text-xs text-moss">{formatDateTime(item.createdAt)}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {canOpen('/pms/audit-logs', user?.role) && (
                    <Link
                      to="/pms/audit-logs"
                      onClick={() => setShowNotifications(false)}
                      className="block border-t border-line px-4 py-3 text-center text-sm font-semibold text-pine hover:bg-mist"
                    >
                      Open staff activity
                    </Link>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2.5 border-l border-line pl-3 lg:pl-4">
              <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-full bg-pine text-xs font-semibold text-white">
                {user?.name ? user.name.charAt(0).toUpperCase() : 'S'}
              </span>
              <span className="hidden text-left lg:block">
                <span className="block text-sm font-semibold leading-tight">{user?.name || 'Staff'}</span>
                <span className="block text-xs leading-tight text-moss">{readable(user?.role) || 'Staff'}</span>
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto overflow-x-hidden bg-mist/50 px-4 py-5 lg:px-6 lg:py-6">
          <div key={pathname} className="page-in mx-auto max-w-7xl">
            {children}
          </div>
        </main>

        {/* The pages this person uses most, in reach of the thumb */}
        <nav aria-label="Main pages" className="no-print flex shrink-0 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
          {quick.map(({ name, path, icon: ItemIcon }) => {
            const active = pathname === path;
            return (
              <Link
                key={path}
                to={path}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[56px] min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs ${active ? 'font-semibold text-pine' : 'text-moss'}`}
              >
                <span className={`absolute inset-x-4 top-0 h-0.5 origin-center bg-lamp transition-transform duration-200 ${active ? '' : 'scale-x-0'}`} />
                <ItemIcon className="h-5 w-5" />
                <span className="max-w-full truncate tracking-tight">{name}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open menu"
            className="flex min-h-[56px] min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs text-moss"
          >
            <Menu className="h-5 w-5" />
            More
          </button>
        </nav>
      </div>
    </div>
  );
};
