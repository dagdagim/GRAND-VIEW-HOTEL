import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { 
  LayoutDashboard, 
  ConciergeBell, 
  CalendarCheck, 
  CalendarRange, 
  BedDouble, 
  Users, 
  Sparkles, 
  Wrench, 
  UtensilsCrossed, 
  Receipt, 
  BarChart3,
  MoonStar,
  Wallet, 
  UserCog, 
  Settings, 
  ScrollText, 
  LogOut, 
  Bell, 
  ExternalLink,
  PlusCircle,
  Clock,
  Menu,
  X,
  Moon
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { toast } from './Feedback';
import { formatDateTime } from '../../lib/dates';
import { errorMessage } from '../../lib/errors';
import api from '../../api/client';
import { canOpen } from '../../lib/access';
import { Glide } from '../../lib/motion';

interface PmsLayoutProps {
  children: React.ReactNode;
}

export const PmsLayout: React.FC<PmsLayoutProps> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  const [currentTime, setCurrentTime] = useState<string>('');
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [showNotifications, setShowNotifications] = useState<boolean>(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(
    () => localStorage.getItem('hotel_pms_sidebar') === 'collapsed'
  );
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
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
  }, [location.pathname]);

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

  // Live time updater
  useEffect(() => {
    const update = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleString('en-GB', {
          timeZone: 'Africa/Addis_Ababa',
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        })
      );
    };
    update();
    const interval = setInterval(update, 10000);
    return () => clearInterval(interval);
  }, []);

  // Fetch notifications
  useEffect(() => {
    const fetchNotifications = async () => {
      try {
        const res = await api.get('/pms/notifications');
        setUnreadCount(res.data.unreadCount || 0);
        setNotifications(res.data.notifications || []);
      } catch (e) {
        // Silently handle if unauthenticated
      }
    };
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 15000);
    return () => clearInterval(interval);
  }, []);

  const markNotificationRead = async (id: string) => {
    try {
      await api.patch(`/pms/notifications/${id}/read`);
      setNotifications(prev => prev.map(n => n._id === id ? { ...n, isRead: true } : n));
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (e) {}
  };

  const markAllRead = async () => {
    try {
      await api.patch('/pms/notifications/read-all');
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not mark the alerts as read.'));
    }
  };

  interface NavItem {
    name: string;
    path: string;
    icon: any;
  }

  interface NavGroup {
    title: string;
    items: NavItem[];
  }

  const navGroups: NavGroup[] = [
    {
      title: 'OPERATIONS',
      items: [
        { name: 'Dashboard', path: '/pms/dashboard', icon: LayoutDashboard },
        { 
          name: 'Front Desk', 
          path: '/pms/front-desk', 
          icon: ConciergeBell
        },
        { 
          name: 'Reservations', 
          path: '/pms/reservations', 
          icon: CalendarCheck
        },
        { 
          name: 'Tape Chart', 
          path: '/pms/calendar', 
          icon: CalendarRange
        },
        { 
          name: 'Rooms', 
          path: '/pms/rooms', 
          icon: BedDouble
        },
        { 
          name: 'Guests', 
          path: '/pms/guests', 
          icon: Users
        }
      ]
    },
    {
      title: 'SERVICES & POS',
      items: [
        { 
          name: 'Housekeeping', 
          path: '/pms/housekeeping', 
          icon: Sparkles
        },
        { 
          name: 'Maintenance', 
          path: '/pms/maintenance', 
          icon: Wrench
        },
        { 
          name: 'Restaurant / POS', 
          path: '/pms/restaurant', 
          icon: UtensilsCrossed
        }
      ]
    },
    {
      title: 'FINANCIALS',
      items: [
        { 
          name: 'Billing & Folios', 
          path: '/pms/billing', 
          icon: Receipt
        },
        { 
          name: 'Cashier Shift', 
          path: '/pms/cashier', 
          icon: Wallet
        },
        { 
          name: 'Night Audit', 
          path: '/pms/night-audit', 
          icon: MoonStar
        },
        { 
          name: 'Reports & Analytics', 
          path: '/pms/reports', 
          icon: BarChart3
        }
      ]
    },
    {
      title: 'ADMINISTRATION',
      items: [
        { 
          name: 'Staff Management', 
          path: '/pms/staff', 
          icon: UserCog
        },
        { 
          name: 'Hotel Settings', 
          path: '/pms/settings', 
          icon: Settings
        },
        { 
          name: 'Audit Logs', 
          path: '/pms/audit-logs', 
          icon: ScrollText
        }
      ]
    }
  ];

  const filteredNavGroups = navGroups
    .map(group => ({
      ...group,
      items: group.items.filter(item => canOpen(item.path, user?.role))
    }))
    .filter(group => group.items.length > 0);

  const isActive = (path: string) => location.pathname === path;

  // On phones the menu always opens at full width
  const compact = sidebarCollapsed && !mobileNavOpen;

  return (
    <div className="flex h-screen bg-slate-100 overflow-hidden font-sans">
      {/* Dark cover behind the menu on phones */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/60 lg:hidden animate-fade-in"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* SIDEBAR: a drawer on phones and tablets, a fixed column on desktop */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 w-72 max-w-[85vw] flex-col bg-slate-900 text-slate-200 border-r border-slate-800 lg:static lg:z-30 lg:flex lg:shrink-0 lg:transition-[width] lg:duration-200 lg:animate-none ${
          mobileNavOpen ? 'flex animate-slide-in' : 'hidden'
        } ${sidebarCollapsed ? 'lg:w-18' : 'lg:w-64'}`}
      >
        {/* Sidebar Header */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-slate-800/80 bg-slate-950/40">
          {!compact && (
            <Link to="/pms/dashboard" className="flex items-center space-x-2.5">
              <div className="w-8 h-8 rounded-lg bg-gold/20 border border-gold flex items-center justify-center text-gold font-serif font-bold text-base">
                G
              </div>
              <div>
                <span className="font-serif font-bold text-white tracking-wide text-sm block leading-none">
                  GRAND VIEW
                </span>
                <span className="text-[11px] uppercase tracking-[0.2em] text-gold font-medium block mt-0.5">
                  Staff System
                </span>
              </div>
            </Link>
          )}
          {compact && (
            <div className="w-8 h-8 mx-auto rounded-lg bg-gold/20 border border-gold flex items-center justify-center text-gold font-serif font-bold text-base">
              G
            </div>
          )}
          <button
            type="button"
            onClick={toggleSidebar}
            className="hidden lg:block text-slate-400 hover:text-white p-1 rounded-md transition-colors"
            aria-label={compact ? 'Expand menu' : 'Collapse menu'}
            title={compact ? 'Expand menu' : 'Collapse menu'}
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden text-slate-400 hover:text-white p-2 -mr-2 rounded-md"
            aria-label="Close menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Items */}
        <nav aria-label="Staff pages" className="relative flex-1 overflow-y-auto px-3 py-4 space-y-6">
          {filteredNavGroups.map((group) => (
            <div key={group.title}>
              {!compact && (
                <div className="px-3 mb-2 text-[11px] font-semibold text-slate-400 tracking-wider">
                  {group.title}
                </div>
              )}
              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = isActive(item.path);
                  return (
                    <Link
                      key={item.name}
                      to={item.path}
                      title={compact ? item.name : undefined}
                      aria-current={active ? 'page' : undefined}
                      data-on={active}
                      className={`relative z-[1] flex items-center space-x-3 px-3 py-2.5 lg:py-2 rounded-lg text-sm font-medium transition-colors duration-200 ${
                        active
                          ? 'text-gold-light font-semibold'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-gold' : 'text-slate-400'}`} />
                      {!compact && <span>{item.name}</span>}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
          <Glide on={`${location.pathname} ${compact} ${user?.role}`} className="rounded-lg border-l-2 border-gold bg-gold/20" />
        </nav>

        {/* Sidebar Footer: Public website link and User logout */}
        <div className="p-3 border-t border-slate-800 bg-slate-950/30 space-y-2">
          <Link
            to="/"
            target="_blank"
            className="flex items-center space-x-2 px-3 py-2 rounded-md text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-gold transition-colors"
          >
            <ExternalLink className="w-4 h-4 text-slate-400" />
            {!compact && <span>View Public Website</span>}
          </Link>

          <button
            onClick={logout}
            className="w-full flex items-center space-x-2 px-3 py-2 rounded-md text-xs font-medium text-rose-400 hover:bg-rose-950/40 hover:text-rose-300 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            {!compact && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* RIGHT MAIN WORKSPACE */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* TOP OPERATIONAL APP BAR */}
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between gap-3 px-4 lg:px-6 shrink-0 z-20 no-print">
          {/* Left search & clock */}
          <div className="flex items-center gap-3 lg:gap-6 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden -ml-2 p-2 rounded-lg text-slate-700 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center space-x-2 whitespace-nowrap text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg">
              <Clock className="w-3.5 h-3.5 text-gold-dark" />
              <span>{currentTime}</span>
            </div>

            <div className="hidden md:flex items-center text-xs text-slate-500">
              <span>Bole, Addis Ababa</span>
            </div>
          </div>

          {/* Right actions: Quick Action, Notifications, User */}
          <div className="flex items-center gap-2 lg:gap-4">
            {/* Quick Action Buttons */}
            {canOpen('/pms/front-desk', user?.role) && (
              <button
                type="button"
                onClick={() => navigate('/pms/front-desk?action=walkin')}
                aria-label="New walk-in"
                className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white px-3 py-2 rounded-lg text-xs font-semibold transition-colors"
              >
                <PlusCircle className="w-4 h-4 text-gold-light" />
                <span className="hidden sm:inline">New walk-in</span>
              </button>
            )}

            {/* Notifications Dropdown */}
            <div className="relative" ref={notificationsRef}>
              <button
                type="button"
                aria-label={unreadCount > 0 ? `Alerts, ${unreadCount} unread` : 'Alerts'}
                aria-expanded={showNotifications}
                onClick={() => setShowNotifications(!showNotifications)}
                className="relative p-2 rounded-lg text-slate-500 hover:bg-slate-100 transition-colors"
                title="Notifications"
              >
                <Bell key={unreadCount} className={`w-5 h-5 origin-top ${unreadCount > 0 ? 'animate-ring' : ''}`} />
                {unreadCount > 0 && (
                  <span key={unreadCount} className="animate-bump absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-rose-600 text-white text-[11px] font-bold leading-[18px] text-center rounded-full ring-2 ring-white">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {showNotifications && (
                <div className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 mt-2 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl py-2 z-50 animate-pop-in">
                  <div className="px-4 py-2 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900">
                      Alerts{unreadCount > 0 && <span className="ml-1.5 text-xs font-semibold text-slate-500">{unreadCount} new</span>}
                    </span>
                    {unreadCount > 0 && (
                      <button type="button" onClick={markAllRead} className="text-xs font-semibold text-gold-dark hover:underline">
                        Mark all as read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-50">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">No recent alerts</div>
                    ) : (
                      notifications.slice(0, 8).map((n) => {
                        const isDayFinished = n.type === 'GUEST_DAY_FINISHED' || n.title?.includes('Day Finished');
                        return (
                          <div
                            key={n._id}
                            onClick={() => {
                              markNotificationRead(n._id);
                              if (isDayFinished) {
                                setShowNotifications(false);
                                navigate('/pms/front-desk');
                              }
                            }}
                            className={`p-3 text-xs hover:bg-slate-50 cursor-pointer transition-colors ${
                              !n.isRead 
                                ? (isDayFinished ? 'bg-indigo-50/70 border-l-2 border-indigo-600' : 'bg-amber-50/50') 
                                : ''
                            }`}
                          >
                            <div className="flex items-center space-x-1.5 font-semibold text-slate-800">
                              {isDayFinished && <Moon className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                              <span>{n.title}</span>
                            </div>
                            <div className="mt-0.5 whitespace-pre-line break-words text-xs leading-relaxed text-slate-600">
                              {n.message}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-1 flex items-center justify-between">
                              <span>
                                {formatDateTime(n.createdAt)}
                              </span>
                              {isDayFinished && (
                                <span className="text-[11px] font-bold text-indigo-700 hover:underline">
                                  Open the front desk
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                  {canOpen('/pms/audit-logs', user?.role) && (
                  <div className="p-2 border-t border-slate-100 text-center">
                    <Link
                      to="/pms/audit-logs"
                      onClick={() => setShowNotifications(false)}
                      className="text-[11px] font-semibold text-gold-dark hover:underline"
                    >
                      Open the activity log
                    </Link>
                  </div>
                  )}
                </div>
              )}
            </div>

            {/* Current Staff User profile */}
            <div className="flex items-center space-x-2.5 border-l border-slate-200 pl-3 lg:pl-4">
              <div className="w-8 h-8 rounded-full bg-slate-900 text-gold font-semibold text-xs flex items-center justify-center border border-gold/40 shadow-xs">
                {user?.name ? user.name.charAt(0).toUpperCase() : 'S'}
              </div>
              <div className="hidden lg:block text-left">
                <span className="block text-xs font-semibold text-slate-800 leading-tight">
                  {user?.name || 'Staff User'}
                </span>
                <span className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  {user?.role?.replace(/_/g, ' ') || 'STAFF'}
                </span>
              </div>
            </div>
          </div>
        </header>

        {/* WORKSPACE CONTENT AREA */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-4 lg:p-6 bg-slate-50/80">
          <div key={location.pathname} className="page-in max-w-7xl mx-auto">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
