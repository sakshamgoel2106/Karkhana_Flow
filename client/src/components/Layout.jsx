import React, { useState, useEffect, useRef } from 'react';
import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import {
  Package, MapPin, BarChart3, LayoutDashboard,
  ArrowDownToLine, ArrowUpFromLine, ArrowRightLeft, Sliders,
  LogOut, UserCircle, BookOpen, Menu, X, Hash, Layers, ClipboardList,
  Clock, DollarSign, ClipboardCheck,
  Search, Bell, Settings, Users, Receipt, Building2, Check,
  ChevronRight, ChevronLeft, Plus, Truck
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { usePermissions } from '../hooks/usePermissions';
import { useRevision } from '../hooks/useRevision';
import api, { getCompanyLogoUrl, getUserAvatarUrl, parseApiError } from '../lib/api';
import toast from 'react-hot-toast';
import SafeImage from './SafeImage';

const Layout = () => {
  const { user, company, role, permissions, logout, switchCompany, switchingCompany } = useAuth();
  const { can, canAny, isCompanyAdmin, isManagerOrAdmin } = usePermissions();
  const canApproveTransfers = can('transfers.approve');
  const canApproveAdjustments = can('adjustments.approve');
  const canViewReceipts = can('receipts.view');
  const canViewDeliveries = can('deliveries.view');
  const canViewTransfers = can('transfers.view');
  const canViewOperations = canAny([
    'receipts.view',
    'deliveries.view',
    'transfers.view',
    'adjustments.view',
  ]);

  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [switchingCompanyId, setSwitchingCompanyId] = useState(null);
  
  // Header state
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  
  const liveOperations = useRevision('operations');
  const [notifications, setNotifications] = useState([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState(null);
  const [notifReloadTick, setNotifReloadTick] = useState(0);
  const [readNotifIds, setReadNotifIds] = useState(new Set());
  const notifSeqRef = useRef(0);
  const readNotifIdsRef = useRef(readNotifIds);
  const prevNotifScopeRef = useRef(`${company?._id || ''}:${permissions.length}`);
  readNotifIdsRef.current = readNotifIds;

  useEffect(() => {
    const seq = ++notifSeqRef.current;
    const controller = new AbortController();
    const currentScope = `${company?._id || ''}:${permissions.length}`;

    if (prevNotifScopeRef.current !== currentScope) {
      // Clear previous company notifications immediately when workspace or permissions change
      prevNotifScopeRef.current = currentScope;
      setNotifications([]);
      setReadNotifIds(new Set());
    }
    setNotifError(null);

    const loadNotifications = async () => {
      if (!company?._id || !canViewOperations) {
        setNotifLoading(false);
        return;
      }
      setNotifLoading(true);
      try {
        const res = await api.get('/inventory/operations', { signal: controller.signal });
        if (seq !== notifSeqRef.current || controller.signal.aborted) return;

        const ops = Array.isArray(res.data) ? res.data : [];
        const alerts = [];
        const seenIds = new Set();
        const addUnique = (entry) => {
          if (!entry?.id || seenIds.has(entry.id)) return;
          seenIds.add(entry.id);
          alerts.push({
            ...entry,
            unread: !readNotifIdsRef.current.has(entry.id),
          });
        };

        // Approval alerts shown ONLY to users authorized to approve transfers/adjustments
        if (canApproveTransfers) {
          ops
            .filter((op) => op.type === 'TRANSFER' && op.approvalStatus === 'PENDING' && op.status === 'DRAFT')
            .slice(0, 4)
            .forEach((op) =>
              addUnique({
                id: `tr-approve-${op._id}`,
                title: 'Transfer Pending Approval',
                message: `${op.sourceWarehouse?.name || 'Source'} -> ${op.destinationWarehouse?.name || 'Destination'} (${(op.items || []).length} item${(op.items || []).length === 1 ? '' : 's'})`,
                time: new Date(op.createdAt).toLocaleDateString('en-IN'),
                link: '/transfers?tab=approvals',
              })
            );
        }

        if (canApproveAdjustments) {
          ops
            .filter((op) => op.type === 'ADJUSTMENT' && op.approvalStatus === 'PENDING' && op.status === 'DRAFT')
            .slice(0, 3)
            .forEach((op) =>
              addUnique({
                id: `adj-approve-${op._id}`,
                title: 'Adjustment Awaiting Approval',
                message: `${op.destinationWarehouse?.name || 'Warehouse'} (${(op.items || []).length} item${(op.items || []).length === 1 ? '' : 's'})`,
                time: new Date(op.createdAt).toLocaleDateString('en-IN'),
                link: '/adjustments',
              })
            );
        }

        // Operational draft alerts for floor operators & managers within permitted views
        if (canViewReceipts) {
          ops
            .filter((op) => op.type === 'RECEIPT' && op.status === 'DRAFT')
            .slice(0, 2)
            .forEach((op) =>
              addUnique({
                id: `rec-draft-${op._id}`,
                title: 'Draft Goods Receipt',
                message: `${op.destinationWarehouse?.name || 'Warehouse'} receipt ready for verification`,
                time: new Date(op.createdAt).toLocaleDateString('en-IN'),
                link: '/receipts',
              })
            );
        }

        if (canViewDeliveries) {
          ops
            .filter((op) => op.type === 'DELIVERY' && op.status === 'DRAFT')
            .slice(0, 2)
            .forEach((op) =>
              addUnique({
                id: `del-draft-${op._id}`,
                title: 'Draft Delivery Order',
                message: `${op.sourceWarehouse?.name || 'Warehouse'} dispatch awaiting confirmation`,
                time: new Date(op.createdAt).toLocaleDateString('en-IN'),
                link: '/deliveries',
              })
            );
        }

        if (canViewTransfers && !canApproveTransfers) {
          ops
            .filter((op) => op.type === 'TRANSFER' && op.approvalStatus === 'PENDING' && op.status === 'DRAFT')
            .slice(0, 2)
            .forEach((op) =>
              addUnique({
                id: `tr-status-${op._id}`,
                title: 'Transfer Request Submitted',
                message: `${op.sourceWarehouse?.name || 'Source'} -> ${op.destinationWarehouse?.name || 'Destination'} awaiting manager approval`,
                time: new Date(op.createdAt).toLocaleDateString('en-IN'),
                link: '/transfers',
              })
            );
        }

        setNotifications(alerts.slice(0, 8));
        setNotifError(null);
      } catch (err) {
        if (
          err?.code === 'ERR_CANCELED' ||
          err?.name === 'CanceledError' ||
          err?.name === 'AbortError' ||
          controller.signal.aborted ||
          seq !== notifSeqRef.current
        ) {
          return;
        }
        setNotifError(parseApiError(err, { fallback: 'Could not load notifications.' }).message);
      } finally {
        if (seq === notifSeqRef.current && !controller.signal.aborted) {
          setNotifLoading(false);
        }
      }
    };

    loadNotifications();
    return () => controller.abort();
  }, [
    company?._id,
    permissions.length,
    canViewOperations,
    canApproveTransfers,
    canApproveAdjustments,
    canViewReceipts,
    canViewDeliveries,
    canViewTransfers,
    notifReloadTick,
    liveOperations,
  ]);
  
  const searchInputRef = useRef(null);
  const searchRef = useRef(null);
  const notifRef = useRef(null);
  const profileRef = useRef(null);
  const profileButtonRef = useRef(null);
  const profileMenuRef = useRef(null);
  const quickAddRef = useRef(null);

  // Keyboard shortcut Ctrl+K / Cmd+K for global search & Escape handling
  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 50);
      }
      if (e.key === 'Escape') {
        const wasProfileOpen = isProfileOpen;
        setIsSearchOpen(false);
        setIsNotifOpen(false);
        setIsProfileOpen(false);
        setIsQuickAddOpen(false);
        if (wasProfileOpen) {
          setTimeout(() => profileButtonRef.current?.focus(), 0);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isProfileOpen]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (searchRef.current && !searchRef.current.contains(event.target)) setIsSearchOpen(false);
      if (notifRef.current && !notifRef.current.contains(event.target)) setIsNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(event.target)) setIsProfileOpen(false);
      if (quickAddRef.current && !quickAddRef.current.contains(event.target)) setIsQuickAddOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleLogout = () => {
    logout();
    toast.success("Logged out successfully");
    navigate('/login');
  };

  const handleSearch = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/products?search=${encodeURIComponent(searchQuery.trim())}`);
      setSearchQuery('');
      setIsSearchOpen(false);
    }
  };

  const markAllRead = () => {
    setReadNotifIds(new Set(notifications.map((n) => n.id)));
    setNotifications(prev => prev.map(n => ({ ...n, unread: false })));
  };

  const normalizedRole = role === 'ADMIN' ? 'COMPANY_ADMIN' : (role || 'WORKER');
  const displayRoleLabel = normalizedRole === 'COMPANY_ADMIN' ? 'Company Admin' : (normalizedRole === 'MANAGER' ? 'Manager' : 'Worker');

  const navSections = [
    ...(can('dashboard.view')
      ? [{
          label: 'Dashboard',
          items: [{ to: '/', icon: <LayoutDashboard size={18} />, label: 'Dashboard' }],
        }]
      : []),
    {
      label: 'Inventory',
      items: [
        ...(can('products.view') ? [{ to: '/products', icon: <Package size={18} />, label: 'Products' }] : []),
        ...(can('inventory.view') ? [{ to: '/stock-overview', icon: <BarChart3 size={18} />, label: 'Stock Overview' }] : []),
        ...(can('warehouses.view') ? [{ to: '/warehouses', icon: <MapPin size={18} />, label: 'Warehouses' }] : []),
        ...(can('inventory.view') ? [{ to: '/serials', icon: <Hash size={18} />, label: 'Serial Numbers' }] : []),
        ...(can('inventory.view') ? [{ to: '/lots', icon: <Layers size={18} />, label: 'Lots & Expiry' }] : []),
      ],
    },
    {
      label: 'Purchases',
      items: [
        ...(can('suppliers.view') ? [{ to: '/suppliers', icon: <Truck size={18} />, label: 'Suppliers' }] : []),
        ...(can('purchases.view') ? [{ to: '/purchase-orders', icon: <ClipboardList size={18} />, label: 'Purchase Orders' }] : []),
        ...(can('receipts.view') ? [{ to: '/receipts', icon: <ArrowDownToLine size={18} />, label: 'Goods Receipts' }] : []),
      ],
    },
    {
      label: 'Sales & Billing',
      items: [
        ...(can('deliveries.view') ? [{ to: '/deliveries', icon: <ArrowUpFromLine size={18} />, label: 'Deliveries' }] : []),
        ...(can('invoices.view') ? [{ to: '/invoices', icon: <Receipt size={18} className="text-emerald-400" />, label: 'Invoices & Bills' }] : []),
      ],
    },
    {
      label: 'Stock Operations',
      items: [
        ...(can('transfers.view') ? [{ to: '/transfers', icon: <ArrowRightLeft size={18} />, label: 'Stock Transfers & Approvals' }] : []),
        ...(can('adjustments.view') ? [{ to: '/adjustments', icon: <Sliders size={18} />, label: 'Stock Adjustments' }] : []),
        ...(can('audits.view') ? [{ to: '/audits', icon: <ClipboardCheck size={18} />, label: 'Stock Counting' }] : []),
        ...(can('ledger.view') ? [{ to: '/ledger', icon: <BookOpen size={18} />, label: 'Stock Ledger' }] : []),
      ],
    },
    ...(canAny(['aging.view', 'valuation.view'])
      ? [{
          label: 'Reports & Analytics',
          items: [
            ...(can('aging.view') ? [{ to: '/aging', icon: <Clock size={18} />, label: 'Stock Aging' }] : []),
            ...(can('valuation.view') ? [{ to: '/valuation', icon: <DollarSign size={18} />, label: 'Inventory Valuation' }] : []),
          ],
        }]
      : []),
  ].filter((sec) => sec.items.length > 0);

  // Derive current page title for breadcrumb
  const getCurrentPageTitle = () => {
    const path = location.pathname;
    if (path === '/') return 'Dashboard';
    if (path.startsWith('/team')) return 'Team Management';
    if (path.startsWith('/products')) return 'Products';
    if (path.startsWith('/warehouses')) return 'Warehouses';
    if (path.startsWith('/stock-overview')) return 'Stock Overview';
    if (path.startsWith('/serials')) return 'Serial Numbers';
    if (path.startsWith('/lots')) return 'Lots & Expiry';
    if (path.startsWith('/ledger')) return 'Stock Ledger';
    if (path.startsWith('/purchase-orders')) return 'Purchase Orders';
    if (path.startsWith('/suppliers')) return 'Suppliers';
    if (path.startsWith('/receipts')) return 'Goods Receipts';
    if (path.startsWith('/deliveries')) return 'Deliveries';
    if (path.startsWith('/invoices') || path.startsWith('/payments')) return 'Invoices & Bills';
    if (path.startsWith('/transfers') || path.startsWith('/approvals')) return 'Stock Transfers & Approvals';
    if (path.startsWith('/adjustments')) return 'Stock Adjustments';
    if (path.startsWith('/aging')) return 'Stock Aging';
    if (path.startsWith('/valuation')) return 'Stock Valuation';
    if (path.startsWith('/audits')) return 'Stock Counting';
    if (path.startsWith('/profile')) return 'My Profile';
    if (path.startsWith('/settings')) return 'Company Settings';
    return 'KarkhanaFlow';
  };

  const NavItem = ({ to, icon, label, badge }) => {
    const isActive = location.pathname === to || (to !== '/' && location.pathname.startsWith(to));
    return (
      <Link
        to={to}
        title={sidebarCollapsed ? label : undefined}
        onClick={() => setMobileMenuOpen(false)}
        className={`group relative flex items-center ${sidebarCollapsed ? 'md:justify-center md:px-2.5' : 'justify-between'} justify-between px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 ${
          isActive
            ? 'bg-gradient-to-r from-brand-600 to-brand-500 text-cream shadow-terracotta font-bold'
            : 'text-cream/75 hover:bg-white/[0.07] hover:text-cream'
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className={`shrink-0 transition-transform duration-200 ${isActive ? 'text-cream' : 'text-cream/55 group-hover:text-brand-400 group-hover:scale-110'}`}>
            {icon}
          </span>
          <span className={`truncate ${sidebarCollapsed ? 'md:hidden' : ''}`}>{label}</span>
        </div>
        {badge && (
          <span className={`${sidebarCollapsed ? 'md:hidden' : ''} text-[10px] font-extrabold px-1.5 py-0.5 rounded-md uppercase tracking-wider ${
            isActive
              ? 'bg-white/20 text-cream'
              : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/25'
          }`}>
            {badge}
          </span>
        )}
      </Link>
    );
  };

  const unreadCount = notifications.filter(n => n.unread).length;

  return (
    <div className="flex h-screen bg-espresso-50 overflow-hidden relative">
      {switchingCompany && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 bg-espresso-950/35 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="bg-[#FFFDF9] border border-espresso-200 rounded-2xl px-6 py-4 shadow-2xl flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-brand-600 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm font-bold text-espresso-900">Switching workspace...</span>
          </div>
        </div>
      )}
      {/* Mobile Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-espresso-950/70 backdrop-blur-sm z-30 md:hidden transition-opacity duration-300"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Espresso Brand Sidebar */}
      <aside className={`fixed inset-y-0 left-0 transform ${
        mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
      } md:relative md:translate-x-0 ${sidebarCollapsed ? 'w-64 md:w-20' : 'w-64 lg:w-72'} bg-espresso-900 border-r border-white/10 flex flex-col z-40 transition-all duration-300 ease-in-out shadow-2xl md:shadow-none`}>

        {/* Brand Header (Dark Espresso -> Light-Text Cream + Coral Squirrel Logo) */}
        <div className={`h-16 flex items-center ${sidebarCollapsed ? 'justify-between md:justify-center md:px-2' : 'justify-between px-4'} px-4 border-b border-white/10 bg-espresso-950/40 gap-2`}>
          <Link to="/" aria-label="KarkhanaFlow Home" onClick={() => setMobileMenuOpen(false)} className="flex items-center min-w-0">
            <img
              src="/brand/karkhanaflow-logo.png"
              alt="KarkhanaFlow"
              className={`h-8 w-auto max-w-[175px] object-contain ${sidebarCollapsed ? 'md:hidden' : ''}`}
            />
            {sidebarCollapsed && (
              <img
                src="/brand/karkhanaflow-mark.png"
                alt="KarkhanaFlow"
                className="hidden md:block h-8 w-8 object-contain"
              />
            )}
          </Link>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => setSidebarCollapsed((c) => !c)}
              className="hidden md:inline-flex text-cream/55 hover:text-cream p-1.5 rounded-lg hover:bg-white/10 transition-colors"
            >
              {sidebarCollapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
            </button>
            <button
              className="md:hidden text-cream/60 hover:text-cream p-1.5 rounded-lg hover:bg-white/10 transition-colors"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close menu"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Navigation Section */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto custom-scrollbar">
          {navSections.map((section, idx) => (
            <div key={section.label} className={idx > 0 ? 'pt-4' : ''}>
              <div className={`px-3 pb-1.5 ${sidebarCollapsed ? 'md:hidden' : ''}`}>
                <span className="text-[10px] font-extrabold uppercase tracking-widest text-espresso-400">
                  {section.label}
                </span>
              </div>
              <div className="space-y-1">
                {section.items.map((link) => (
                  <NavItem key={link.to} {...link} />
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* User Mini Bar in Sidebar */}
        <div className="p-3.5 border-t border-white/10 bg-espresso-950/60 space-y-2.5">
          {company && (
            <div className="md:hidden flex items-center justify-between gap-2 bg-espresso-800/90 border border-white/10 px-2.5 py-1.5 rounded-xl text-[11px] font-bold text-cream">
              <span className="truncate">{company.name}</span>
              <span className="font-mono text-[10px] text-brand-300 bg-brand-500/20 px-1.5 py-0.5 rounded">{company.code}</span>
            </div>
          )}
          <div className="flex items-center gap-3">
            <div className="relative shrink-0">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-brand-600 to-brand-400 text-cream font-bold text-sm flex items-center justify-center shadow-sm overflow-hidden">
                <SafeImage
                  src={getUserAvatarUrl(user)}
                  alt={user?.name}
                  className="h-full w-full object-cover"
                  fallback={<span>{(user?.displayName || user?.name)?.charAt(0)?.toUpperCase() || 'U'}</span>}
                />
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-emerald-400 rounded-full border-2 border-espresso-950"></span>
            </div>
            <div className={`flex-1 min-w-0 ${sidebarCollapsed ? 'md:hidden' : ''}`}>
              <p className="text-xs font-bold text-cream truncate">{user?.displayName || user?.name}</p>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[10px] font-semibold text-brand-300 bg-brand-500/20 border border-brand-400/25 px-1.5 py-0.2 rounded-md truncate max-w-[110px]">
                  {displayRoleLabel}
                </span>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between border-b border-espresso-200 bg-[#FFFDF9]/90 backdrop-blur-md px-4 sm:px-6">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="md:hidden text-espresso-700 p-2 hover:bg-espresso-100 rounded-xl transition-colors shrink-0"
            >
              <Menu size={20} />
            </button>

            <Link to="/" aria-label="KarkhanaFlow Home" className="md:hidden flex items-center shrink-0">
              <img
                src="/brand/karkhanaflow-mark.png"
                alt="KarkhanaFlow"
                className="h-8 w-8 object-contain"
              />
            </Link>

            {/* Breadcrumb / Screen Title */}
            <div className="flex items-center gap-2 min-w-0">
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-espresso-400 font-semibold">
                <span>KarkhanaFlow</span>
                <ChevronRight size={14} className="text-espresso-300" />
              </div>
              <h2 className="text-sm sm:text-base font-extrabold text-espresso-900 truncate tracking-tight">
                {getCurrentPageTitle()}
              </h2>
            </div>
          </div>

          {/* Right Header Utilities */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Active Company Pill */}
            {company && (
              <div className="hidden md:flex items-center gap-1.5 bg-espresso-100/80 hover:bg-espresso-100 border border-espresso-200 text-espresso-800 px-3 py-1.5 rounded-xl text-xs font-bold transition-colors">
                <Building2 size={13} className="text-brand-600" />
                <span className="truncate max-w-[130px]">{company.name}</span>
                <span className="text-[10px] bg-white border border-espresso-200 text-espresso-700 px-1.5 py-0.2 rounded font-mono ml-0.5">
                  {company.code}
                </span>
              </div>
            )}

            {/* Quick Action Button */}
            {canAny(['receipts.create', 'deliveries.create', 'transfers.create', 'products.create']) && (
              <div className="relative" ref={quickAddRef}>
                <button
                  onClick={() => setIsQuickAddOpen(!isQuickAddOpen)}
                  className="hidden sm:flex items-center gap-1.5 bg-brand-600 hover:bg-brand-700 text-cream px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm hover:shadow-terracotta"
                >
                  <Plus size={14} />
                  <span>Quick Action</span>
                </button>

                {isQuickAddOpen && (
                  <div className="absolute right-0 mt-2 w-56 bg-[#FFFDF9] rounded-2xl shadow-editorial-lg border border-espresso-200 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
                    <div className="px-3.5 py-1.5 text-[10px] font-extrabold uppercase text-espresso-400 tracking-wider">
                      Create Operation
                    </div>
                    {can('receipts.create') && (
                      <Link
                        to="/receipts/new"
                        onClick={() => setIsQuickAddOpen(false)}
                        className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-espresso-800 hover:bg-brand-50 hover:text-brand-700 transition-colors"
                      >
                        <ArrowDownToLine size={15} className="text-brand-600" /> Inbound Receipt
                      </Link>
                    )}
                    {can('deliveries.create') && (
                      <Link
                        to="/deliveries/new"
                        onClick={() => setIsQuickAddOpen(false)}
                        className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-espresso-800 hover:bg-brand-50 hover:text-brand-700 transition-colors"
                      >
                        <ArrowUpFromLine size={15} className="text-emerald-600" /> Customer Delivery
                      </Link>
                    )}
                    {can('transfers.create') && (
                      <Link
                        to="/transfers/new"
                        onClick={() => setIsQuickAddOpen(false)}
                        className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-espresso-800 hover:bg-brand-50 hover:text-brand-700 transition-colors"
                      >
                        <ArrowRightLeft size={15} className="text-amber-600" /> Hub Transfer
                      </Link>
                    )}
                    {can('products.create') && canAny(['receipts.create', 'deliveries.create', 'transfers.create']) && (
                      <div className="my-1 border-t border-espresso-100" />
                    )}
                    {can('products.create') && (
                      <Link
                        to="/products/new"
                        onClick={() => setIsQuickAddOpen(false)}
                        className="flex items-center gap-2.5 px-3.5 py-2 text-xs font-semibold text-espresso-800 hover:bg-brand-50 hover:text-brand-700 transition-colors"
                      >
                        <Package size={15} className="text-espresso-600" /> Add New SKU
                      </Link>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Global Search Bar with Keyboard Hint */}
            {can('products.view') && (
              <div className="relative flex items-center" ref={searchRef}>
                <div className={`overflow-hidden transition-all duration-300 ease-in-out flex items-center ${
                  isSearchOpen ? 'w-56 sm:w-72 opacity-100 mr-1.5' : 'w-0 opacity-0'
                }`}>
                  <form onSubmit={handleSearch} className="w-full relative">
                    <input
                      ref={searchInputRef}
                      type="text"
                      placeholder="Search products by name or SKU..."
                      className="w-full pl-3.5 pr-8 py-1.5 text-xs bg-espresso-100/80 border border-espresso-200 rounded-xl focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-100 outline-none transition-all placeholder:text-espresso-400 font-medium text-espresso-900"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                    {searchQuery && (
                      <button type="button" onClick={() => setSearchQuery('')} className="absolute right-2.5 top-2 text-espresso-400 hover:text-espresso-700">
                        <X size={12} />
                      </button>
                    )}
                  </form>
                </div>
                <button
                  onClick={() => {
                    setIsSearchOpen(!isSearchOpen);
                    if (!isSearchOpen) setTimeout(() => searchInputRef.current?.focus(), 50);
                  }}
                  className={`p-2 rounded-xl transition-all flex items-center gap-1.5 ${
                    isSearchOpen ? 'bg-brand-100 text-brand-700' : 'text-espresso-600 hover:bg-espresso-100 hover:text-espresso-900'
                  }`}
                  title="Search (Ctrl + K)"
                >
                  <Search size={18} />
                  <span className="hidden lg:inline text-[10px] font-mono font-semibold bg-espresso-100 border border-espresso-200 text-espresso-500 px-1.5 py-0.5 rounded-md">
                    ⌘K
                  </span>
                </button>
              </div>
            )}

            {/* Notifications Popover */}
            <div className="relative" ref={notifRef}>
              <button
                onClick={() => setIsNotifOpen(!isNotifOpen)}
                className={`p-2 rounded-xl transition-colors relative ${
                  isNotifOpen ? 'bg-brand-100 text-brand-700' : 'text-espresso-600 hover:bg-espresso-100 hover:text-espresso-900'
                }`}
                title="Notifications"
              >
                <Bell size={18} />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-brand-600 rounded-full ring-2 ring-[#FFFDF9] animate-pulse"></span>
                )}
              </button>

              {isNotifOpen && (
                <div className="absolute right-0 mt-2 w-84 sm:w-96 bg-[#FFFDF9] rounded-2xl shadow-editorial-lg border border-espresso-200 py-2 z-50 animate-in fade-in zoom-in-95 duration-150">
                  <div className="px-4 py-2.5 border-b border-espresso-100 flex justify-between items-center">
                    <div className="flex items-center gap-2">
                      <h3 className="font-extrabold text-sm text-espresso-900">Telemetry Notifications</h3>
                      {unreadCount > 0 && (
                        <span className="text-[10px] font-extrabold bg-brand-100 text-brand-700 px-2 py-0.2 rounded-full">
                          {unreadCount} Unread
                        </span>
                      )}
                    </div>
                    {unreadCount > 0 && (
                      <button
                        onClick={markAllRead}
                        className="text-xs text-brand-600 font-bold hover:text-brand-700 transition-colors"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-espresso-100 custom-scrollbar">
                    {notifLoading ? (
                      <div className="px-4 py-6 text-center text-xs text-espresso-500">
                        Loading notifications...
                      </div>
                    ) : notifError ? (
                      <div className="px-4 py-5 text-center space-y-2">
                        <p className="text-xs font-semibold text-red-700">{notifError}</p>
                        <button
                          type="button"
                          onClick={() => setNotifReloadTick((t) => t + 1)}
                          className="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-[11px] font-bold text-red-700"
                        >
                          Retry
                        </button>
                      </div>
                    ) : notifications.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-espresso-500">
                        No pending operational alerts in this workspace.
                      </div>
                    ) : (
                      notifications.map((notif) => (
                        <div
                          key={notif.id}
                          onClick={() => {
                            if (notif.link) navigate(notif.link);
                            setIsNotifOpen(false);
                          }}
                          className={`px-4 py-3 hover:bg-espresso-50 transition-colors cursor-pointer ${
                            notif.unread ? 'bg-brand-50/40' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-bold text-espresso-900 leading-tight">{notif.title}</p>
                            <span className="text-[10px] text-espresso-400 shrink-0">{notif.time}</span>
                          </div>
                          <p className="text-xs text-espresso-600 mt-1 leading-snug">{notif.message}</p>
                        </div>
                      ))
                    )}
                  </div>

                  {can('inventory.view') && (
                    <div className="px-4 py-2 border-t border-espresso-100 bg-espresso-50/70 text-center">
                      <Link
                        to="/stock-overview"
                        onClick={() => setIsNotifOpen(false)}
                        className="text-xs font-bold text-brand-600 hover:text-brand-700 inline-flex items-center gap-1"
                      >
                        <BarChart3 size={13} /> View Stock Overview
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* User Profile Dropdown */}
            <div className="relative" ref={profileRef}>
              <button
                ref={profileButtonRef}
                type="button"
                aria-label="Open account menu"
                aria-haspopup="menu"
                aria-expanded={isProfileOpen}
                onClick={() => setIsProfileOpen((open) => !open)}
                className={`h-9 w-9 rounded-full bg-gradient-to-tr from-brand-50 to-brand-100 border border-brand-200 text-brand-700 flex items-center justify-center font-bold text-sm transition-all hover:ring-2 hover:ring-brand-300 overflow-hidden ${
                  isProfileOpen ? 'ring-2 ring-brand-500' : ''
                }`}
              >
                <SafeImage
                  src={getUserAvatarUrl(user)}
                  alt={user?.name}
                  className="h-full w-full object-cover"
                  fallback={<span>{(user?.displayName || user?.name)?.charAt(0)?.toUpperCase() || 'U'}</span>}
                />
              </button>

              {isProfileOpen && (
                <div
                  ref={profileMenuRef}
                  role="menu"
                  aria-label="Account navigation"
                  onKeyDown={(e) => {
                    const items = Array.from(profileMenuRef.current?.querySelectorAll('[role="menuitem"]') || []);
                    if (items.length === 0) return;
                    const idx = items.indexOf(document.activeElement);
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      items[(idx + 1) % items.length]?.focus();
                    } else if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      items[(idx - 1 + items.length) % items.length]?.focus();
                    }
                  }}
                  className="absolute right-0 mt-2 w-72 sm:w-80 max-w-[calc(100vw-1rem)] bg-[#FFFDF9] rounded-2xl shadow-editorial-lg border border-espresso-200 py-2 z-50"
                >
                  {/* Header */}
                  <div className="px-4 py-3 border-b border-espresso-100 flex items-start gap-3">
                    <div className="h-11 w-11 rounded-full bg-brand-100 border border-brand-200 text-brand-700 flex items-center justify-center font-extrabold text-base shrink-0 overflow-hidden">
                      <SafeImage
                        src={getUserAvatarUrl(user)}
                        alt={user?.name}
                        className="h-full w-full object-cover"
                        fallback={<span>{(user?.displayName || user?.name)?.charAt(0)?.toUpperCase() || 'U'}</span>}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold text-espresso-900 truncate">
                        {user?.displayName || user?.name}
                      </p>
                      <p className="text-xs text-espresso-500 truncate">{user?.email}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {company && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-espresso-700 bg-espresso-100 px-2 py-0.5 rounded-md truncate max-w-[140px]">
                            <Building2 size={10} className="text-brand-600 shrink-0" />
                            <span className="truncate">{company.name}</span>
                          </span>
                        )}
                        <span className="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-md bg-brand-50 text-brand-700 border border-brand-200">
                          {displayRoleLabel}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Account & Authorized Workspace Menu */}
                  <div className="py-1.5 px-1.5 space-y-0.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsProfileOpen(false);
                        navigate('/profile');
                        profileButtonRef.current?.focus();
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                        location.pathname.startsWith('/profile')
                          ? 'bg-brand-50 text-brand-700 font-bold'
                          : 'text-espresso-800 hover:bg-espresso-100/70'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <UserCircle size={15} className={location.pathname.startsWith('/profile') ? 'text-brand-600' : 'text-espresso-500'} />
                        My Profile
                      </span>
                    </button>

                    {can('company.viewSettings') && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsProfileOpen(false);
                          navigate('/settings');
                          profileButtonRef.current?.focus();
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                          location.pathname.startsWith('/settings')
                            ? 'bg-brand-50 text-brand-700 font-bold'
                            : 'text-espresso-800 hover:bg-espresso-100/70'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Settings size={15} className={location.pathname.startsWith('/settings') ? 'text-brand-600' : 'text-espresso-500'} />
                          Company Settings
                        </span>
                      </button>
                    )}

                    {can('team.view') && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsProfileOpen(false);
                          navigate('/team');
                          profileButtonRef.current?.focus();
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                          location.pathname.startsWith('/team')
                            ? 'bg-brand-50 text-brand-700 font-bold'
                            : 'text-espresso-800 hover:bg-espresso-100/70'
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <Users size={15} className={location.pathname.startsWith('/team') ? 'text-brand-600' : 'text-espresso-500'} />
                          Team Management
                        </span>
                      </button>
                    )}
                  </div>

                  {/* Multi-Company Switcher (only shown when belonging to multiple companies) */}
                  {Array.isArray(user?.companies) && user.companies.length > 1 && (
                    <div className="py-1.5 px-1.5 border-t border-espresso-100">
                      <div className="px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-espresso-400">
                        Switch Company
                      </div>
                      <div className="max-h-40 overflow-y-auto space-y-0.5">
                        {user.companies.map((entry) => {
                          const targetComp = entry.company;
                          if (!targetComp?._id) return null;
                          const isCurrent = String(targetComp._id) === String(company?._id);
                          const logoSrc = getCompanyLogoUrl(targetComp);
                          return (
                            <button
                              key={targetComp._id}
                              type="button"
                              role="menuitem"
                              disabled={Boolean(switchingCompanyId || switchingCompany)}
                              onClick={async () => {
                                if (isCurrent) {
                                  setIsProfileOpen(false);
                                  return;
                                }
                                try {
                                  setSwitchingCompanyId(targetComp._id);
                                  const switched = await switchCompany(targetComp._id);
                                  if (switched?.aborted || switched?.stale) return;
                                  setIsProfileOpen(false);
                                  toast.success(`Switched to ${targetComp.name}`);
                                  navigate('/', { replace: true });
                                } catch (err) {
                                  const parsed = parseApiError(err, { fallback: 'Could not switch company workspace.' });
                                  toast.error(parsed.message);
                                } finally {
                                  setSwitchingCompanyId(null);
                                }
                              }}
                              className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs transition-colors ${
                                isCurrent
                                  ? 'bg-espresso-100 text-espresso-900 font-bold'
                                  : 'text-espresso-700 hover:bg-espresso-50 font-semibold'
                              }`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="h-6 w-6 rounded-md bg-white border border-espresso-200 flex items-center justify-center shrink-0 overflow-hidden text-[10px] font-bold text-espresso-700">
                                  {logoSrc ? (
                                    <img src={logoSrc} alt={targetComp.name} className="max-h-full max-w-full object-contain" />
                                  ) : (
                                    <span>{targetComp.name?.slice(0, 2).toUpperCase()}</span>
                                  )}
                                </div>
                                <div className="min-w-0 text-left">
                                  <div className="truncate">{targetComp.name}</div>
                                  <div className="text-[10px] text-espresso-400 font-mono">
                                    {targetComp.code} • {entry.role === 'COMPANY_ADMIN' ? 'Admin' : entry.role}
                                  </div>
                                </div>
                              </div>
                              {isCurrent && <Check size={14} className="text-brand-600 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Bottom Sign Out */}
                  <div className="pt-1.5 px-1.5 border-t border-espresso-100">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsProfileOpen(false);
                        handleLogout();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-bold text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <LogOut size={15} /> Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>

          </div>
        </header>

        {/* Scrollable Viewport */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 custom-scrollbar">
          <div className="max-w-[1440px] mx-auto">
            <Outlet key={company?._id || 'workspace'} />
          </div>
        </main>
      </div>
    </div>
  );
};

export default Layout;
