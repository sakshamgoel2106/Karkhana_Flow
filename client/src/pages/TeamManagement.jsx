import React, { useState, useEffect, useMemo } from 'react';
import {
  Users, UserPlus, Mail, Shield, Building2, MapPin, CheckCircle2, XCircle,
  Clock, Trash2, Copy, Check, RefreshCw, X, Search, MoreVertical, Edit3,
  Send, History, Eye, Ban, AlertTriangle, ChevronRight, Lock, UserCheck
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import api, { parseApiError, getUserAvatarUrl } from '../lib/api';
import { validateIndianMobile, validateEmailAddress } from '../lib/invoiceUtils';
import ConfirmDialog from '../components/ConfirmDialog';
import LoadErrorState from '../components/LoadErrorState';

const ROLE_LABELS = {
  COMPANY_ADMIN: 'Company Admin',
  ADMIN: 'Company Admin',
  MANAGER: 'Manager',
  WORKER: 'Worker',
};

const ROLE_DESCRIPTIONS = {
  COMPANY_ADMIN: 'Full company authority: manages company settings, team & roles, approvals, valuation, and all warehouses.',
  MANAGER: 'Operations & oversight: views all or assigned warehouses, approves transfers & stock counts, views FIFO valuation & ledger.',
  WORKER: 'Warehouse floor execution: records receipts, deliveries, transfers, and physical stock counts for assigned warehouses.',
};

const EFFECTIVE_PERMISSIONS_BY_ROLE = {
  COMPANY_ADMIN: [
    'Manage Company Settings, Billing, Tax & Bank Details',
    'Invite, Create, Edit Roles & Approve Member Removals',
    'Create & Archive Warehouses, Products, Suppliers',
    'Approve Inter-Warehouse Transfers & Stock Count Adjustments',
    'Create & Collect Payments on GST Tax Invoices',
    'View Inventory Valuation, Stock Aging & Immutable Ledger',
  ],
  MANAGER: [
    'View Team Members, Invitations & Activity History',
    'Submit Team Member Removal Requests for Admin Review',
    'Approve Inter-Warehouse Transfers & Physical Stock Counts',
    'Create Suppliers, Purchase Orders, Receipts, Deliveries & Invoices',
    'View Inventory Valuation, Stock Aging & Stock Ledger (within warehouse scope)',
  ],
  WORKER: [
    'View Products & Warehouse Balances (within assigned warehouses)',
    'Record Goods Receipts, Deliveries, Transfers & Customer Returns',
    'Perform Blind Physical Stock Counts',
  ],
};

const PERMISSION_MATRIX = [
  { module: 'Dashboard', admin: 'View', manager: 'View', worker: 'View (Scoped)' },
  { module: 'Products', admin: 'View, Create, Edit, Export', manager: 'View, Create, Edit, Export', worker: 'View' },
  { module: 'Warehouses', admin: 'View, Create, Edit, Archive', manager: 'View (Scoped)', worker: 'View (Scoped)' },
  { module: 'Inventory Overview', admin: 'View', manager: 'View (Scoped)', worker: 'View (Scoped)' },
  { module: 'Suppliers & Purchases', admin: 'View, Create, Edit, Approve', manager: 'View, Create, Edit, Approve', worker: 'View' },
  { module: 'Goods Receipts', admin: 'View, Create, Edit', manager: 'View, Create, Edit', worker: 'View, Create' },
  { module: 'Deliveries', admin: 'View, Create, Edit', manager: 'View, Create, Edit', worker: 'View, Create' },
  { module: 'Invoices & Payments', admin: 'View, Create, Edit, Export', manager: 'View, Create, Edit, Export', worker: 'View, Create' },
  { module: 'Customer Returns', admin: 'View, Create', manager: 'View, Create', worker: 'View, Create' },
  { module: 'Stock Transfers', admin: 'View, Create, Approve', manager: 'View, Create, Approve', worker: 'View, Create' },
  { module: 'Stock Adjustments', admin: 'View, Create', manager: 'View, Create', worker: 'View, Create' },
  { module: 'Stock Counting', admin: 'View, Create, Approve', manager: 'View, Create, Approve', worker: 'View, Count' },
  { module: 'Stock Ledger', admin: 'View', manager: 'View (Scoped)', worker: 'Restricted' },
  { module: 'Inventory Valuation', admin: 'View, Export', manager: 'View, Export (Scoped)', worker: 'Restricted' },
  { module: 'Stock Aging', admin: 'View', manager: 'View (Scoped)', worker: 'Restricted' },
  { module: 'Team Management', admin: 'Full Control', manager: 'View, Request Removal', worker: 'Restricted' },
  { module: 'Company Settings', admin: 'View, Edit', manager: 'Restricted', worker: 'Restricted' },
];

const ACTION_LABELS = {
  MEMBER_INVITED: 'Member Invited',
  INVITATION_RESENT: 'Invitation Resent',
  INVITATION_REVOKED: 'Invitation Revoked',
  MEMBER_JOINED: 'Member Joined',
  MEMBER_CREATED: 'Member Created',
  ROLE_CHANGED: 'Role Changed',
  WAREHOUSE_ACCESS_CHANGED: 'Warehouse Access Updated',
  MEMBER_UPDATED: 'Member Details Updated',
  MEMBER_SUSPENDED: 'Member Suspended',
  MEMBER_REACTIVATED: 'Member Reactivated',
  REMOVAL_REQUESTED: 'Removal Requested',
  REMOVAL_APPROVED: 'Removal Approved',
  REMOVAL_REJECTED: 'Removal Rejected',
  MEMBER_REMOVED: 'Member Removed',
};

const getStatusBadge = (status) => {
  switch (status) {
    case 'ACTIVE':
      return { label: 'Active', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'INVITED':
    case 'PENDING':
      return { label: 'Invitation Pending', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'SUSPENDED':
      return { label: 'Suspended', cls: 'bg-red-50 text-red-700 border-red-200' };
    case 'PENDING_REMOVAL':
      return { label: 'Removal Pending', cls: 'bg-orange-50 text-orange-800 border-orange-200' };
    case 'EXPIRED':
      return { label: 'Expired', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    case 'REVOKED':
      return { label: 'Revoked', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'ACCEPTED':
      return { label: 'Accepted', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    default:
      return { label: status, cls: 'bg-slate-100 text-slate-700 border-slate-200' };
  }
};

const TeamManagement = () => {
  const { user, company, role, refreshUser } = useAuth();
  const isCompanyAdmin =
    role === 'COMPANY_ADMIN' || role === 'ADMIN' || user?.role === 'COMPANY_ADMIN' || user?.role === 'ADMIN';
  const isManager = role === 'MANAGER' || user?.role === 'MANAGER' || isCompanyAdmin;

  const [activeTab, setActiveTab] = useState('members');
  const [members, setMembers] = useState([]);
  const [invitations, setInvitations] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [activities, setActivities] = useState([]);
  const [activityPage, setActivityPage] = useState(1);
  const [activityTotalPages, setActivityTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters & sorting on members
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('joinedDesc');
  const [page, setPage] = useState(1);
  const pageSize = 12;

  // Row dropdown & details drawer
  const [openMenuId, setOpenMenuId] = useState(null);
  const [drawerMember, setDrawerMember] = useState(null);

  // Multi-step Add Member modal
  const [addDropdownOpen, setAddDropdownOpen] = useState(false);
  const [addModalMode, setAddModalMode] = useState(null); // null | 'invite' | 'direct'
  const [wizardStep, setWizardStep] = useState(1);
  const [whPickerSearch, setWhPickerSearch] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);
  const [generatedInviteResult, setGeneratedInviteResult] = useState(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [addForm, setAddForm] = useState({
    name: '',
    email: '',
    employeeId: '',
    designation: '',
    businessPhone: '',
    password: '',
    role: 'WORKER',
    warehouseAccessMode: 'ALL',
    warehouseIds: [],
    expiresInDays: 7,
  });
  const [addErrors, setAddErrors] = useState({});

  // Unified Edit Member modal
  const [editMember, setEditMember] = useState(null);
  const [editForm, setEditForm] = useState({
    role: 'WORKER',
    warehouseAccessMode: 'ALL',
    warehouseIds: [],
    employeeId: '',
    designation: '',
    businessPhone: '',
  });
  const [editSaving, setEditSaving] = useState(false);
  const [editErrors, setEditErrors] = useState({});

  // Confirmation / Reason dialogs (replaces native confirm/prompt)
  const [confirmState, setConfirmState] = useState(null);
  const [removalModalMember, setRemovalModalMember] = useState(null);
  const [removalReason, setRemovalReason] = useState('');
  const [removalSubmitting, setRemovalSubmitting] = useState(false);

  const loadActivity = async (targetPage = 1) => {
    try {
      const res = await api.get(`/companies/team-activity?page=${targetPage}&limit=20`);
      setActivities(res.data?.activities || []);
      setActivityPage(res.data?.pagination?.page || 1);
      setActivityTotalPages(res.data?.pagination?.totalPages || 1);
    } catch {
      setActivities([]);
    }
  };

  const loadTeamData = async () => {
    if (!isManager) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [mRes, iRes, wRes] = await Promise.all([
        api.get('/companies/members'),
        api.get('/companies/invitations').catch(() => ({ data: [] })),
        api.get('/warehouses').catch(() => ({ data: [] })),
      ]);
      const memList = mRes.data || [];
      setMembers(memList);
      setInvitations(iRes.data || []);
      setWarehouses(Array.isArray(wRes.data) ? wRes.data : wRes.data?.warehouses || []);
      if (drawerMember) {
        const updatedDrawer = memList.find((m) => m._id === drawerMember._id);
        setDrawerMember(updatedDrawer || null);
      }
      await loadActivity(1);
      setError(null);
    } catch (err) {
      setError(parseApiError(err, { fallback: 'Failed to load team data.' }));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTeamData();
  }, [company?._id, isManager]);

  useEffect(() => {
    const closeMenus = () => {
      setOpenMenuId(null);
      setAddDropdownOpen(false);
    };
    window.addEventListener('click', closeMenus);
    return () => window.removeEventListener('click', closeMenus);
  }, []);

  const summary = useMemo(() => {
    const activeCount = members.filter((m) => m.status === 'ACTIVE').length;
    const suspendedCount = members.filter((m) => m.status === 'SUSPENDED').length;
    const pendingInvCount = invitations.filter((i) => i.status === 'PENDING').length;
    return {
      totalMembers: members.length,
      activeCount,
      pendingInvCount,
      suspendedCount,
    };
  }, [members, invitations]);

  const removalRequests = useMemo(
    () => members.filter((m) => m.status === 'PENDING_REMOVAL'),
    [members]
  );

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = members.filter((m) => {
      if (roleFilter !== 'ALL' && m.role !== roleFilter) return false;
      if (statusFilter !== 'ALL' && m.status !== statusFilter) return false;
      if (warehouseFilter !== 'ALL') {
        const mode = m.warehouseAccessMode || ((m.warehouseIds || []).length > 0 ? 'SELECTED' : 'ALL');
        if (warehouseFilter === 'UNRESTRICTED') {
          if (mode !== 'ALL') return false;
        } else {
          const ids = (m.warehouseIds || []).map((w) => String(w._id || w));
          if (mode !== 'ALL' && !ids.includes(warehouseFilter)) return false;
        }
      }
      if (q) {
        const hay = [
          m.userId?.name,
          m.userId?.displayName,
          m.userId?.email,
          m.employeeId,
          m.designation,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'nameAsc') return (a.userId?.name || '').localeCompare(b.userId?.name || '');
      if (sortBy === 'role') return (a.role || '').localeCompare(b.role || '');
      return new Date(b.joinedAt || b.createdAt).getTime() - new Date(a.joinedAt || a.createdAt).getTime();
    });
    return list;
  }, [members, search, roleFilter, statusFilter, warehouseFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / pageSize));
  const pagedMembers = useMemo(
    () => filteredMembers.slice((page - 1) * pageSize, page * pageSize),
    [filteredMembers, page]
  );

  const openAddWizard = (mode) => {
    setAddDropdownOpen(false);
    setAddModalMode(mode);
    setWizardStep(1);
    setWhPickerSearch('');
    setGeneratedInviteResult(null);
    setAddErrors({});
    setAddForm({
      name: '',
      email: '',
      employeeId: '',
      designation: '',
      businessPhone: '',
      password: '',
      role: 'WORKER',
      warehouseAccessMode: 'ALL',
      warehouseIds: [],
      expiresInDays: 7,
    });
  };

  const validateWizardStep = (step) => {
    const errs = {};
    if (step === 1) {
      if (addModalMode === 'direct' && (!addForm.name.trim() || addForm.name.trim().length < 2)) {
        errs.name = 'Full name must be at least 2 characters.';
      }
      const emCheck = validateEmailAddress(addForm.email);
      if (!addForm.email.trim() || !emCheck.valid) {
        errs.email = emCheck.error || 'Valid email address is required.';
      }
      if (addForm.businessPhone.trim()) {
        const phCheck = validateIndianMobile(addForm.businessPhone);
        if (!phCheck.valid) errs.businessPhone = phCheck.error;
      }
    }
    if (step === 3 && addForm.warehouseAccessMode === 'SELECTED' && addForm.warehouseIds.length === 0) {
      errs.warehouseIds = 'Select at least one warehouse when Restricted Access is chosen.';
    }
    setAddErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmitWizard = async () => {
    if (!validateWizardStep(3)) return;
    try {
      setAddSubmitting(true);
      if (addModalMode === 'invite') {
        const res = await api.post('/companies/invitations', {
          email: addForm.email.trim(),
          role: addForm.role === 'COMPANY_ADMIN' ? 'MANAGER' : addForm.role,
          warehouseAccessMode: addForm.warehouseAccessMode,
          warehouseIds: addForm.warehouseAccessMode === 'ALL' ? [] : addForm.warehouseIds,
          expiresInDays: Number(addForm.expiresInDays || 7),
        });
        setGeneratedInviteResult(res.data);
        toast.success('Invitation link created. Copy and share it with the recipient.');
        await loadTeamData();
      } else {
        await api.post('/companies/members/direct', {
          name: addForm.name.trim(),
          email: addForm.email.trim(),
          employeeId: addForm.employeeId.trim(),
          designation: addForm.designation.trim(),
          businessPhone: addForm.businessPhone.trim(),
          password: addForm.password.trim() || undefined,
          role: addForm.role,
          warehouseAccessMode: addForm.warehouseAccessMode,
          warehouseIds: addForm.warehouseAccessMode === 'ALL' ? [] : addForm.warehouseIds,
        });
        toast.success(`Added ${addForm.name || addForm.email} to ${company?.name}.`);
        setAddModalMode(null);
        await loadTeamData();
      }
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Could not complete member action.' });
      if (parsed.fieldErrors) setAddErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setAddSubmitting(false);
    }
  };

  const openEditModal = (m) => {
    const mode = m.warehouseAccessMode || ((m.warehouseIds || []).length > 0 ? 'SELECTED' : 'ALL');
    setEditMember(m);
    setEditErrors({});
    setEditForm({
      role: m.role || 'WORKER',
      warehouseAccessMode: mode,
      warehouseIds: (m.warehouseIds || []).map((w) => String(w._id || w)),
      employeeId: m.employeeId || '',
      designation: m.designation || '',
      businessPhone: m.businessPhone || '',
    });
  };

  const handleSaveEditMember = async (e) => {
    e.preventDefault();
    if (!editMember) return;
    if (editForm.warehouseAccessMode === 'SELECTED' && editForm.warehouseIds.length === 0) {
      setEditErrors({ warehouseIds: 'Select at least one warehouse when Restricted Access is selected.' });
      return;
    }
    if (editForm.businessPhone.trim()) {
      const phCheck = validateIndianMobile(editForm.businessPhone);
      if (!phCheck.valid) {
        setEditErrors({ businessPhone: phCheck.error });
        return;
      }
    }

    try {
      setEditSaving(true);
      await api.put(`/companies/members/${editMember._id}`, {
        role: editForm.role,
        warehouseAccessMode: editForm.warehouseAccessMode,
        warehouseIds: editForm.warehouseAccessMode === 'ALL' ? [] : editForm.warehouseIds,
        employeeId: editForm.employeeId.trim(),
        designation: editForm.designation.trim(),
        businessPhone: editForm.businessPhone.trim(),
      });
      toast.success('Member role, warehouse access, and details updated.');
      const editedUserId = editMember.userId?._id || editMember.userId;
      setEditMember(null);
      await loadTeamData();
      if (String(editedUserId) === String(user?._id)) {
        await refreshUser();
      }
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Could not update team member.' });
      if (parsed.fieldErrors) setEditErrors(parsed.fieldErrors);
      toast.error(parsed.message);
    } finally {
      setEditSaving(false);
    }
  };

  const handleSubmitRemovalRequest = async (e) => {
    e.preventDefault();
    if (!removalModalMember) return;
    try {
      setRemovalSubmitting(true);
      await api.post(`/companies/members/${removalModalMember._id}/request-removal`, {
        reason: removalReason.trim() || 'Requested by management',
      });
      toast.success('Removal request submitted for Company Admin approval.');
      setRemovalModalMember(null);
      setRemovalReason('');
      await loadTeamData();
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Failed to submit removal request.' }).message);
    } finally {
      setRemovalSubmitting(false);
    }
  };

  if (!isManager) {
    return (
      <div className="max-w-2xl mx-auto mt-10 bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-8 text-center shadow-editorial space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center mx-auto">
          <Lock size={22} />
        </div>
        <h1 className="text-xl font-extrabold text-espresso-900">Access Restricted</h1>
        <p className="text-xs sm:text-sm text-espresso-600 max-w-md mx-auto">
          Team Management is available only to Managers and Company Administrators. Contact your Company Admin if you need access changes.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
            Team Management
          </h1>
          <p className="text-xs sm:text-sm text-espresso-500 mt-0.5">
            Manage team members, warehouse access and permissions.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={loadTeamData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FFFDF9] border border-espresso-200 text-xs font-bold text-espresso-800 hover:bg-espresso-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>

          {isCompanyAdmin && (
            <div className="relative" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setAddDropdownOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs sm:text-sm font-bold shadow-terracotta transition-colors"
              >
                <UserPlus size={15} /> + Add Member
              </button>

              {addDropdownOpen && (
                <div className="absolute right-0 mt-1.5 w-60 bg-[#FFFDF9] rounded-2xl shadow-editorial-lg border border-espresso-200 py-1.5 z-40">
                  <button
                    type="button"
                    onClick={() => openAddWizard('invite')}
                    className="w-full text-left px-4 py-2.5 hover:bg-espresso-50 text-xs font-bold text-espresso-900 flex items-start gap-2.5"
                  >
                    <Mail size={15} className="text-brand-600 mt-0.5 shrink-0" />
                    <div>
                      <div>Invite by Email</div>
                      <div className="text-[10px] font-normal text-espresso-500">Generate a single-use invite link</div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => openAddWizard('direct')}
                    className="w-full text-left px-4 py-2.5 hover:bg-espresso-50 text-xs font-bold text-espresso-900 flex items-start gap-2.5"
                  >
                    <UserCheck size={15} className="text-emerald-600 mt-0.5 shrink-0" />
                    <div>
                      <div>Create Member Account</div>
                      <div className="text-[10px] font-normal text-espresso-500">Enroll user immediately into company</div>
                    </div>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {error && (
        <LoadErrorState
          title="Could not load team directory"
          message={error.message}
          requestId={error.requestId}
          onRetry={loadTeamData}
        />
      )}

      {/* 4 Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#FFFDF9] border border-espresso-200 rounded-2xl p-4 shadow-editorial">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-espresso-500">Total Members</span>
          <p className="text-2xl font-extrabold text-espresso-900 mt-1 tabular-nums">{summary.totalMembers}</p>
          <span className="text-[11px] text-espresso-400">Enrolled accounts in {company?.code}</span>
        </div>
        <div className="bg-[#FFFDF9] border border-espresso-200 rounded-2xl p-4 shadow-editorial">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700">Active Members</span>
          <p className="text-2xl font-extrabold text-emerald-700 mt-1 tabular-nums">{summary.activeCount}</p>
          <span className="text-[11px] text-espresso-400">Currently authorized to sign in</span>
        </div>
        <div className="bg-[#FFFDF9] border border-espresso-200 rounded-2xl p-4 shadow-editorial">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700">Pending Invitations</span>
          <p className="text-2xl font-extrabold text-amber-700 mt-1 tabular-nums">{summary.pendingInvCount}</p>
          <span className="text-[11px] text-espresso-400">Awaiting acceptance</span>
        </div>
        <div className="bg-[#FFFDF9] border border-espresso-200 rounded-2xl p-4 shadow-editorial">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-red-600">Suspended Members</span>
          <p className="text-2xl font-extrabold text-red-600 mt-1 tabular-nums">{summary.suspendedCount}</p>
          <span className="text-[11px] text-espresso-400">Access paused</span>
        </div>
      </div>

      {/* 5 Tabs */}
      <div className="bg-[#FFFDF9] border border-espresso-200 rounded-2xl p-1.5 flex items-center gap-1 overflow-x-auto">
        {[
          { id: 'members', label: 'Team Members', count: members.length, icon: Users },
          { id: 'invitations', label: 'Invitations', count: invitations.length, icon: Mail },
          { id: 'removals', label: 'Removal Requests', count: removalRequests.length, icon: AlertTriangle },
          { id: 'permissions', label: 'Roles & Permissions', icon: Shield },
          { id: 'activity', label: 'Activity History', count: activities.length, icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                active ? 'bg-brand-600 text-cream shadow-terracotta' : 'text-espresso-700 hover:bg-espresso-100/70'
              }`}
            >
              <Icon size={14} />
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${active ? 'bg-white/20 text-cream' : 'bg-espresso-100 text-espresso-700'}`}>
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: TEAM MEMBERS */}
      {activeTab === 'members' && (
        <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl shadow-editorial overflow-hidden">
          <div className="p-4 border-b border-espresso-100 bg-espresso-50/50 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={14} className="absolute left-3 top-2.5 text-espresso-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search name, email, employee ID..."
                className="w-full pl-8 pr-7 py-2 text-xs bg-white border border-espresso-200 rounded-xl"
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} className="absolute right-2.5 top-2.5 text-espresso-400">
                  <X size={12} />
                </button>
              )}
            </div>

            <select
              value={roleFilter}
              onChange={(e) => { setRoleFilter(e.target.value); setPage(1); }}
              className="px-3 py-2 text-xs font-semibold bg-white border border-espresso-200 rounded-xl"
            >
              <option value="ALL">All Roles</option>
              <option value="COMPANY_ADMIN">Company Admin</option>
              <option value="MANAGER">Manager</option>
              <option value="WORKER">Worker</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              className="px-3 py-2 text-xs font-semibold bg-white border border-espresso-200 rounded-xl"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="PENDING_REMOVAL">Removal Pending</option>
            </select>

            <select
              value={warehouseFilter}
              onChange={(e) => { setWarehouseFilter(e.target.value); setPage(1); }}
              className="px-3 py-2 text-xs font-semibold bg-white border border-espresso-200 rounded-xl"
            >
              <option value="ALL">All Warehouse Scopes</option>
              <option value="UNRESTRICTED">Unrestricted (All Warehouses)</option>
              {warehouses.map((w) => (
                <option key={w._id} value={w._id}>
                  {w.name} ({w.code})
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="px-3 py-2 text-xs font-semibold bg-white border border-espresso-200 rounded-xl"
            >
              <option value="joinedDesc">Newest Joined</option>
              <option value="nameAsc">Name (A-Z)</option>
              <option value="role">Role</option>
            </select>

            {(search || roleFilter !== 'ALL' || statusFilter !== 'ALL' || warehouseFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setRoleFilter('ALL');
                  setStatusFilter('ALL');
                  setWarehouseFilter('ALL');
                  setPage(1);
                }}
                className="px-3 py-2 text-xs font-bold text-brand-700 bg-brand-50 rounded-xl"
              >
                Clear Filters
              </button>
            )}
          </div>

          {loading ? (
            <div className="p-12 text-center text-xs text-espresso-400 animate-pulse">Loading team members...</div>
          ) : pagedMembers.length === 0 ? (
            <div className="p-12 text-center text-xs text-espresso-500">No team members match the current filters.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-espresso-50/80 border-b border-espresso-200 text-espresso-500 uppercase text-[10px] font-extrabold">
                  <tr>
                    <th className="px-4 py-3">Member</th>
                    <th className="px-4 py-3">Employee ID &amp; Designation</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Warehouse Access</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Joined</th>
                    <th className="px-4 py-3">Last Active</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-espresso-100/70">
                  {pagedMembers.map((m) => {
                    const u = m.userId || {};
                    const st = getStatusBadge(m.status);
                    const whMode = m.warehouseAccessMode || ((m.warehouseIds || []).length > 0 ? 'SELECTED' : 'ALL');
                    const isSelf = String(u._id) === String(user?._id);
                    const avatarSrc = getUserAvatarUrl(u);

                    return (
                      <tr
                        key={m._id}
                        onClick={() => setDrawerMember(m)}
                        className="hover:bg-espresso-50/60 cursor-pointer transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <div className="h-9 w-9 rounded-full bg-brand-100 border border-brand-200 text-brand-700 font-extrabold flex items-center justify-center shrink-0 overflow-hidden">
                              {avatarSrc ? (
                                <img src={avatarSrc} alt={u.name} className="h-full w-full object-cover" />
                              ) : (
                                <span>{u.name?.charAt(0)?.toUpperCase() || 'U'}</span>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-espresso-900 truncate">
                                {u.displayName || u.name} {isSelf && <span className="text-[10px] text-brand-600">(You)</span>}
                              </div>
                              <div className="text-[11px] text-espresso-500 truncate">{u.email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-mono font-bold text-espresso-800">{m.employeeId || '—'}</div>
                          <div className="text-[11px] text-espresso-500">{m.designation || '—'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-lg bg-espresso-100 text-espresso-800 font-bold text-[11px]">
                            {ROLE_LABELS[m.role] || m.role}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          {whMode === 'ALL' ? (
                            <span className="text-espresso-700 font-semibold">All Warehouses</span>
                          ) : (
                            <div className="flex flex-wrap gap-1 max-w-[200px]">
                              {(m.warehouseIds || []).map((wh) => (
                                <span key={wh._id || wh} className="text-[10px] font-mono bg-brand-50 text-brand-700 border border-brand-200 px-1.5 py-0.5 rounded">
                                  {wh.code || wh.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${st.cls}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-espresso-600 whitespace-nowrap">
                          {new Date(m.joinedAt || m.createdAt).toLocaleDateString('en-IN')}
                        </td>
                        <td className="px-4 py-3 text-espresso-500 whitespace-nowrap">
                          {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleDateString('en-IN') : 'Never recorded'}
                        </td>
                        <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="relative inline-block">
                            <button
                              type="button"
                              aria-label="Member actions"
                              onClick={() => setOpenMenuId((cur) => (cur === m._id ? null : m._id))}
                              className="p-1.5 rounded-lg hover:bg-espresso-100 text-espresso-600"
                            >
                              <MoreVertical size={15} />
                            </button>

                            {openMenuId === m._id && (
                              <div className="absolute right-0 mt-1 w-48 bg-[#FFFDF9] rounded-xl shadow-editorial-lg border border-espresso-200 py-1 z-40 text-left">
                                <button
                                  type="button"
                                  onClick={() => { setOpenMenuId(null); setDrawerMember(m); }}
                                  className="w-full px-3.5 py-2 text-xs font-semibold hover:bg-espresso-50 flex items-center gap-2"
                                >
                                  <Eye size={13} /> View Details
                                </button>
                                {isCompanyAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => { setOpenMenuId(null); openEditModal(m); }}
                                    className="w-full px-3.5 py-2 text-xs font-semibold hover:bg-espresso-50 flex items-center gap-2"
                                  >
                                    <Edit3 size={13} /> Edit Role &amp; Access
                                  </button>
                                )}
                                {isCompanyAdmin && !isSelf && m.status !== 'PENDING_REMOVAL' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      const nextStatus = m.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
                                      setConfirmState({
                                        title: nextStatus === 'SUSPENDED' ? 'Suspend Member?' : 'Reactivate Member?',
                                        message: `${nextStatus === 'SUSPENDED' ? 'Suspending' : 'Reactivating'} ${u.name} will immediately ${nextStatus === 'SUSPENDED' ? 'block' : 'restore'} their access to ${company?.name}.`,
                                        confirmLabel: nextStatus === 'SUSPENDED' ? 'Suspend' : 'Reactivate',
                                        variant: nextStatus === 'SUSPENDED' ? 'danger' : 'primary',
                                        onConfirm: async () => {
                                          try {
                                            await api.put(`/companies/members/${m._id}/status`, { status: nextStatus });
                                            toast.success(`Member ${nextStatus === 'SUSPENDED' ? 'suspended' : 'reactivated'}.`);
                                            await loadTeamData();
                                          } catch (err) {
                                            toast.error(parseApiError(err, { fallback: 'Status update failed.' }).message);
                                          } finally {
                                            setConfirmState(null);
                                          }
                                        },
                                      });
                                    }}
                                    className="w-full px-3.5 py-2 text-xs font-semibold hover:bg-espresso-50 flex items-center gap-2"
                                  >
                                    <Ban size={13} /> {m.status === 'ACTIVE' ? 'Suspend Member' : 'Reactivate Member'}
                                  </button>
                                )}
                                {!isSelf && m.status !== 'PENDING_REMOVAL' && (
                                  <button
                                    type="button"
                                    onClick={() => { setOpenMenuId(null); setRemovalModalMember(m); setRemovalReason(''); }}
                                    className="w-full px-3.5 py-2 text-xs font-semibold text-amber-700 hover:bg-amber-50 flex items-center gap-2"
                                  >
                                    <AlertTriangle size={13} /> Request Removal
                                  </button>
                                )}
                                {isCompanyAdmin && !isSelf && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      setConfirmState({
                                        title: 'Remove Member from Company?',
                                        message: `Remove ${u.name} (${u.email}) from ${company?.name}? Their historical ledger & invoice records and any memberships in other companies are preserved.`,
                                        confirmLabel: 'Remove Member',
                                        variant: 'danger',
                                        onConfirm: async () => {
                                          try {
                                            await api.delete(`/companies/members/${m._id}`);
                                            toast.success('Member removed from active company.');
                                            await loadTeamData();
                                          } catch (err) {
                                            toast.error(parseApiError(err, { fallback: 'Could not remove member.' }).message);
                                          } finally {
                                            setConfirmState(null);
                                          }
                                        },
                                      });
                                    }}
                                    className="w-full px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-50 flex items-center gap-2"
                                  >
                                    <Trash2 size={13} /> Remove Member
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="px-5 py-3 border-t border-espresso-100 flex items-center justify-between text-xs">
              <span className="text-espresso-500">Page {page} of {totalPages}</span>
              <div className="flex gap-2">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40">Prev</button>
                <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40">Next</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: INVITATIONS */}
      {activeTab === 'invitations' && (
        <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl shadow-editorial overflow-hidden">
          {invitations.length === 0 ? (
            <div className="p-12 text-center text-xs text-espresso-500">No invitations have been issued yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-espresso-50/80 border-b border-espresso-200 text-espresso-500 uppercase text-[10px] font-extrabold">
                  <tr>
                    <th className="px-4 py-3">Invitee Email</th>
                    <th className="px-4 py-3">Assigned Role</th>
                    <th className="px-4 py-3">Warehouses</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3">Expires</th>
                    <th className="px-4 py-3">Invited By</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-espresso-100/70">
                  {invitations.map((inv) => {
                    const st = getStatusBadge(inv.status);
                    return (
                      <tr key={inv._id} className="hover:bg-espresso-50/50">
                        <td className="px-4 py-3 font-bold text-espresso-900">{inv.email}</td>
                        <td className="px-4 py-3">{ROLE_LABELS[inv.role] || inv.role}</td>
                        <td className="px-4 py-3">
                          {(inv.warehouseIds || []).length === 0
                            ? 'All Warehouses'
                            : inv.warehouseIds.map((w) => w.code || w.name).join(', ')}
                        </td>
                        <td className="px-4 py-3 font-mono text-espresso-500">{new Date(inv.createdAt).toLocaleDateString('en-IN')}</td>
                        <td className="px-4 py-3 font-mono text-espresso-500">{new Date(inv.expiresAt).toLocaleDateString('en-IN')}</td>
                        <td className="px-4 py-3 text-espresso-600">{inv.invitedBy?.name || '—'}</td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${st.cls}`}>
                            {st.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          {isCompanyAdmin && (inv.status === 'PENDING' || inv.status === 'EXPIRED') && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await api.post(`/companies/invitations/${inv._id}/resend`);
                                  setGeneratedInviteResult(res.data);
                                  setAddModalMode('invite');
                                  toast.success('New invitation token generated. Share the link below.');
                                  await loadTeamData();
                                } catch (err) {
                                  toast.error(parseApiError(err, { fallback: 'Could not resend invitation.' }).message);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-brand-50 text-brand-700 hover:bg-brand-100 font-bold"
                            >
                              Resend
                            </button>
                          )}
                          {isCompanyAdmin && inv.status === 'PENDING' && (
                            <button
                              type="button"
                              onClick={() =>
                                setConfirmState({
                                  title: 'Revoke Invitation?',
                                  message: `Revoke pending invitation for ${inv.email}? Existing token will stop working immediately.`,
                                  confirmLabel: 'Revoke Invitation',
                                  variant: 'danger',
                                  onConfirm: async () => {
                                    try {
                                      await api.delete(`/companies/invitations/${inv._id}`);
                                      toast.success('Invitation revoked.');
                                      await loadTeamData();
                                    } catch (err) {
                                      toast.error(parseApiError(err, { fallback: 'Could not revoke invitation.' }).message);
                                    } finally {
                                      setConfirmState(null);
                                    }
                                  },
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 font-bold"
                            >
                              Revoke
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: REMOVAL REQUESTS */}
      {activeTab === 'removals' && (
        <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl shadow-editorial overflow-hidden">
          {removalRequests.length === 0 ? (
            <div className="p-12 text-center text-xs text-espresso-500">No pending member removal requests.</div>
          ) : (
            <div className="divide-y divide-espresso-100">
              {removalRequests.map((reqItem) => (
                <div key={reqItem._id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-espresso-900">{reqItem.userId?.name}</span>
                      <span className="text-xs text-espresso-500">{reqItem.userId?.email}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-orange-50 text-orange-800 border border-orange-200">
                        Removal Pending
                      </span>
                    </div>
                    <p className="text-xs text-espresso-700">
                      Reason: <strong>{reqItem.removalRequest?.reason || '—'}</strong>
                    </p>
                    <p className="text-[11px] text-espresso-400">
                      Requested by {reqItem.removalRequest?.requestedBy?.name || 'Management'} on{' '}
                      {reqItem.removalRequest?.requestedAt
                        ? new Date(reqItem.removalRequest.requestedAt).toLocaleDateString('en-IN')
                        : '—'}
                    </p>
                  </div>

                  {isCompanyAdmin && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            title: 'Approve Member Removal?',
                            message: `Permanently remove ${reqItem.userId?.name} from ${company?.name}? Their historical transactions remain intact.`,
                            confirmLabel: 'Approve Removal',
                            variant: 'danger',
                            onConfirm: async () => {
                              try {
                                await api.post(`/companies/members/${reqItem._id}/approve-removal`);
                                toast.success('Removal approved.');
                                await loadTeamData();
                              } catch (err) {
                                toast.error(parseApiError(err, { fallback: 'Approval failed.' }).message);
                              } finally {
                                setConfirmState(null);
                              }
                            },
                          })
                        }
                        className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
                      >
                        Approve Removal
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmState({
                            title: 'Reject Removal Request?',
                            message: `Restore ${reqItem.userId?.name} to Active status in ${company?.name}?`,
                            confirmLabel: 'Reject Request',
                            variant: 'primary',
                            onConfirm: async () => {
                              try {
                                await api.post(`/companies/members/${reqItem._id}/reject-removal`);
                                toast.success('Removal request rejected; member restored to Active.');
                                await loadTeamData();
                              } catch (err) {
                                toast.error(parseApiError(err, { fallback: 'Action failed.' }).message);
                              } finally {
                                setConfirmState(null);
                              }
                            },
                          })
                        }
                        className="px-3.5 py-2 rounded-xl border border-espresso-200 bg-white hover:bg-espresso-50 text-xs font-bold text-espresso-800"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: ROLES & PERMISSIONS MATRIX */}
      {activeTab === 'permissions' && (
        <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl shadow-editorial overflow-hidden">
          <div className="p-5 border-b border-espresso-100">
            <h2 className="text-base font-extrabold text-espresso-900">Enforced Role Permissions Matrix</h2>
            <p className="text-xs text-espresso-500 mt-0.5">
              Authoritative company-scoped permissions enforced by the API middleware.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-espresso-50/80 border-b border-espresso-200 text-espresso-500 uppercase text-[10px] font-extrabold">
                <tr>
                  <th className="px-5 py-3">Module / Capability</th>
                  <th className="px-5 py-3">Company Admin</th>
                  <th className="px-5 py-3">Manager</th>
                  <th className="px-5 py-3">Worker</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-espresso-100/70">
                {PERMISSION_MATRIX.map((row) => (
                  <tr key={row.module} className="hover:bg-espresso-50/50">
                    <td className="px-5 py-3 font-bold text-espresso-900">{row.module}</td>
                    <td className="px-5 py-3 text-emerald-700 font-semibold">{row.admin}</td>
                    <td className="px-5 py-3 text-espresso-700">{row.manager}</td>
                    <td className="px-5 py-3 text-espresso-500">{row.worker}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: ACTIVITY HISTORY */}
      {activeTab === 'activity' && (
        <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl shadow-editorial overflow-hidden">
          {activities.length === 0 ? (
            <div className="p-12 text-center text-xs text-espresso-500">No recorded team management events yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-espresso-50/80 border-b border-espresso-200 text-espresso-500 uppercase text-[10px] font-extrabold">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Target Member / Email</th>
                    <th className="px-4 py-3">Performed By</th>
                    <th className="px-4 py-3">Details / Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-espresso-100/70">
                  {activities.map((act) => (
                    <tr key={act._id}>
                      <td className="px-4 py-3 font-mono text-espresso-500 whitespace-nowrap">
                        {new Date(act.createdAt).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 font-bold text-espresso-900">
                        {ACTION_LABELS[act.action] || act.action}
                      </td>
                      <td className="px-4 py-3 text-espresso-700">
                        {act.targetName || act.targetEmail || '—'}
                        {act.targetName && act.targetEmail && (
                          <div className="text-[10px] text-espresso-400">{act.targetEmail}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-espresso-700">{act.actorName || act.actorEmail || '—'}</td>
                      <td className="px-4 py-3 text-espresso-600">
                        {act.reason || (act.details ? Object.entries(act.details).map(([k, v]) => `${k}: ${v}`).join(', ') : '—')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activityTotalPages > 1 && (
            <div className="px-5 py-3 border-t border-espresso-100 flex items-center justify-between text-xs">
              <span>Page {activityPage} of {activityTotalPages}</span>
              <div className="flex gap-2">
                <button type="button" disabled={activityPage <= 1} onClick={() => loadActivity(activityPage - 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40">Prev</button>
                <button type="button" disabled={activityPage >= activityTotalPages} onClick={() => loadActivity(activityPage + 1)} className="px-3 py-1 border rounded-lg disabled:opacity-40">Next</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* RIGHT-SIDE MEMBER DETAILS DRAWER */}
      {drawerMember && (
        <div className="fixed inset-0 z-50 flex justify-end bg-espresso-950/60 backdrop-blur-xs">
          <div className="w-full max-w-md bg-[#FFFDF9] h-full shadow-editorial-lg border-l border-espresso-200 flex flex-col">
            <div className="p-5 border-b border-espresso-200 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-12 w-12 rounded-full bg-brand-100 border border-brand-200 text-brand-700 font-extrabold flex items-center justify-center shrink-0 overflow-hidden">
                  {getUserAvatarUrl(drawerMember.userId) ? (
                    <img src={getUserAvatarUrl(drawerMember.userId)} alt={drawerMember.userId?.name} className="h-full w-full object-cover" />
                  ) : (
                    <span>{drawerMember.userId?.name?.charAt(0)?.toUpperCase() || 'U'}</span>
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-espresso-900 truncate">
                    {drawerMember.userId?.displayName || drawerMember.userId?.name}
                  </h3>
                  <p className="text-xs text-espresso-500 truncate">{drawerMember.userId?.email}</p>
                </div>
              </div>
              <button type="button" onClick={() => setDrawerMember(null)} className="p-1.5 rounded-xl hover:bg-espresso-100">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-espresso-50 border border-espresso-200 rounded-2xl p-4">
                <div>
                  <span className="text-espresso-400 block text-[10px] uppercase font-bold">Role</span>
                  <strong className="text-espresso-900">{ROLE_LABELS[drawerMember.role] || drawerMember.role}</strong>
                </div>
                <div>
                  <span className="text-espresso-400 block text-[10px] uppercase font-bold">Status</span>
                  <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-extrabold border mt-0.5 ${getStatusBadge(drawerMember.status).cls}`}>
                    {getStatusBadge(drawerMember.status).label}
                  </span>
                </div>
                <div>
                  <span className="text-espresso-400 block text-[10px] uppercase font-bold">Employee ID</span>
                  <strong className="font-mono text-espresso-900">{drawerMember.employeeId || '—'}</strong>
                </div>
                <div>
                  <span className="text-espresso-400 block text-[10px] uppercase font-bold">Designation</span>
                  <strong className="text-espresso-900">{drawerMember.designation || '—'}</strong>
                </div>
                <div>
                  <span className="text-espresso-400 block text-[10px] uppercase font-bold">Business Phone</span>
                  <strong className="text-espresso-900">{drawerMember.businessPhone || drawerMember.userId?.phone || '—'}</strong>
                </div>
                <div>
                  <span className="text-espresso-400 block text-[10px] uppercase font-bold">Joined Date</span>
                  <strong className="font-mono text-espresso-900">
                    {new Date(drawerMember.joinedAt || drawerMember.createdAt).toLocaleDateString('en-IN')}
                  </strong>
                </div>
              </div>

              <div>
                <h4 className="font-extrabold uppercase text-[10px] tracking-wider text-espresso-500 mb-2">
                  Assigned Warehouses
                </h4>
                {(drawerMember.warehouseAccessMode || ((drawerMember.warehouseIds || []).length > 0 ? 'SELECTED' : 'ALL')) === 'ALL' ? (
                  <p className="font-semibold text-espresso-800 bg-white border border-espresso-200 rounded-xl px-3 py-2">
                    Unrestricted access across all company warehouses
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {(drawerMember.warehouseIds || []).map((w) => (
                      <span key={w._id || w} className="px-2.5 py-1 rounded-xl bg-brand-50 text-brand-700 border border-brand-200 font-semibold">
                        {w.name} ({w.code})
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="font-extrabold uppercase text-[10px] tracking-wider text-espresso-500 mb-2">
                  Effective Permissions
                </h4>
                <ul className="space-y-1.5 bg-white border border-espresso-200 rounded-2xl p-3.5">
                  {(EFFECTIVE_PERMISSIONS_BY_ROLE[drawerMember.role] || []).map((perm) => (
                    <li key={perm} className="flex items-start gap-2 text-espresso-700">
                      <CheckCircle2 size={13} className="text-emerald-600 shrink-0 mt-0.5" />
                      <span>{perm}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <h4 className="font-extrabold uppercase text-[10px] tracking-wider text-espresso-500 mb-2">
                  Recent Team Activity
                </h4>
                <div className="space-y-2">
                  {activities
                    .filter((a) => String(a.targetMembership) === String(drawerMember._id))
                    .slice(0, 5)
                    .map((a) => (
                      <div key={a._id} className="p-2.5 rounded-xl bg-white border border-espresso-200 flex items-center justify-between">
                        <div>
                          <div className="font-bold text-espresso-900">{ACTION_LABELS[a.action] || a.action}</div>
                          <div className="text-[10px] text-espresso-500">By {a.actorName || a.actorEmail}</div>
                        </div>
                        <span className="text-[10px] font-mono text-espresso-400">
                          {new Date(a.createdAt).toLocaleDateString('en-IN')}
                        </span>
                      </div>
                    ))}
                </div>
              </div>
            </div>

            {isCompanyAdmin && (
              <div className="p-4 border-t border-espresso-200 bg-espresso-50/70 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(drawerMember)}
                  className="flex-1 px-3 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs font-bold"
                >
                  Edit Member
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MULTI-STEP ADD / INVITE MEMBER WIZARD */}
      {addModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-950/70 backdrop-blur-xs overflow-y-auto">
          <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial-lg w-full max-w-xl p-6 space-y-5 my-auto">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-espresso-900">
                  {addModalMode === 'invite' ? 'Invite Team Member by Email' : 'Create Member Account'}
                </h2>
                <p className="text-xs text-espresso-500">Step {wizardStep} of 4</p>
              </div>
              <button type="button" onClick={() => setAddModalMode(null)} className="p-1.5 rounded-xl hover:bg-espresso-100">
                <X size={18} />
              </button>
            </div>

            {generatedInviteResult ? (
              <div className="space-y-4 bg-emerald-50 border border-emerald-200 rounded-2xl p-4 text-xs">
                <p className="font-bold text-emerald-900">
                  Single-use invitation created for {generatedInviteResult.invitation?.email}.
                </p>
                <p className="text-emerald-800">
                  No automated email was sent. Copy the onboarding link or invitation code below and share it securely:
                </p>
                <div className="bg-white border border-emerald-200 rounded-xl p-2.5 font-mono text-[11px] break-all select-all">
                  {`${window.location.origin}/onboarding?token=${generatedInviteResult.rawToken}`}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(
                        `${window.location.origin}/onboarding?token=${generatedInviteResult.rawToken}`
                      );
                      setCopiedInvite(true);
                      toast.success('Invitation link copied.');
                      setTimeout(() => setCopiedInvite(false), 2000);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white font-bold"
                  >
                    {copiedInvite ? <Check size={13} /> : <Copy size={13} />} Copy Invite Link
                  </button>
                  <button
                    type="button"
                    onClick={() => { setGeneratedInviteResult(null); setAddModalMode(null); }}
                    className="px-3.5 py-2 rounded-xl border border-espresso-200 bg-white font-bold"
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <>
                {wizardStep === 1 && (
                  <div className="space-y-3 text-xs">
                    {addModalMode === 'direct' && (
                      <div>
                        <label className="block font-bold uppercase text-espresso-700 mb-1">Full Name *</label>
                        <input
                          type="text"
                          value={addForm.name}
                          onChange={(e) => setAddForm((p) => ({ ...p, name: e.target.value }))}
                          className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-sm"
                        />
                        {addErrors.name && <p className="text-red-600 mt-1">{addErrors.name}</p>}
                      </div>
                    )}
                    <div>
                      <label className="block font-bold uppercase text-espresso-700 mb-1">Email Address *</label>
                      <input
                        type="email"
                        value={addForm.email}
                        onChange={(e) => setAddForm((p) => ({ ...p, email: e.target.value }))}
                        className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-sm"
                      />
                      {addErrors.email && <p className="text-red-600 mt-1">{addErrors.email}</p>}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold uppercase text-espresso-700 mb-1">Employee ID</label>
                        <input
                          type="text"
                          value={addForm.employeeId}
                          onChange={(e) => setAddForm((p) => ({ ...p, employeeId: e.target.value.toUpperCase() }))}
                          placeholder="EMP-001"
                          className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-sm font-mono uppercase"
                        />
                      </div>
                      <div>
                        <label className="block font-bold uppercase text-espresso-700 mb-1">Designation</label>
                        <input
                          type="text"
                          value={addForm.designation}
                          onChange={(e) => setAddForm((p) => ({ ...p, designation: e.target.value }))}
                          placeholder="Warehouse Supervisor"
                          className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-sm"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block font-bold uppercase text-espresso-700 mb-1">Business Phone (Optional)</label>
                      <input
                        type="text"
                        value={addForm.businessPhone}
                        onChange={(e) => setAddForm((p) => ({ ...p, businessPhone: e.target.value }))}
                        placeholder="9876543210"
                        className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-sm"
                      />
                      {addErrors.businessPhone && <p className="text-red-600 mt-1">{addErrors.businessPhone}</p>}
                    </div>
                  </div>
                )}

                {wizardStep === 2 && (
                  <div className="space-y-2.5 text-xs">
                    {(addModalMode === 'invite' ? ['WORKER', 'MANAGER'] : ['WORKER', 'MANAGER', 'COMPANY_ADMIN']).map((rCode) => (
                      <label
                        key={rCode}
                        className={`block p-3.5 rounded-2xl border cursor-pointer transition-all ${
                          addForm.role === rCode
                            ? 'bg-brand-50/70 border-brand-500 ring-2 ring-brand-200'
                            : 'bg-white border-espresso-200 hover:border-espresso-300'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-extrabold text-espresso-900">{ROLE_LABELS[rCode]}</span>
                          <input
                            type="radio"
                            name="wizardRole"
                            checked={addForm.role === rCode}
                            onChange={() => setAddForm((p) => ({ ...p, role: rCode }))}
                            className="accent-brand-600"
                          />
                        </div>
                        <p className="text-[11px] text-espresso-600 mt-1">{ROLE_DESCRIPTIONS[rCode]}</p>
                      </label>
                    ))}
                  </div>
                )}

                {wizardStep === 3 && (
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => setAddForm((p) => ({ ...p, warehouseAccessMode: 'ALL', warehouseIds: [] }))}
                        className={`p-3 rounded-xl border text-left ${
                          addForm.warehouseAccessMode === 'ALL'
                            ? 'bg-brand-50 border-brand-500 font-bold text-brand-800'
                            : 'bg-white border-espresso-200'
                        }`}
                      >
                        All Warehouses
                        <span className="block text-[10px] font-normal text-espresso-500 mt-0.5">Unrestricted company access</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddForm((p) => ({ ...p, warehouseAccessMode: 'SELECTED' }))}
                        className={`p-3 rounded-xl border text-left ${
                          addForm.warehouseAccessMode === 'SELECTED'
                            ? 'bg-brand-50 border-brand-500 font-bold text-brand-800'
                            : 'bg-white border-espresso-200'
                        }`}
                      >
                        Selected Warehouses
                        <span className="block text-[10px] font-normal text-espresso-500 mt-0.5">Restricted to checked locations</span>
                      </button>
                    </div>

                    {addForm.warehouseAccessMode === 'SELECTED' && (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={whPickerSearch}
                          onChange={(e) => setWhPickerSearch(e.target.value)}
                          placeholder="Search warehouses..."
                          className="w-full px-3 py-1.5 bg-white border border-espresso-200 rounded-xl text-xs"
                        />
                        <div className="max-h-44 overflow-y-auto border border-espresso-200 rounded-xl divide-y divide-espresso-100 bg-white">
                          {warehouses
                            .filter((w) => !whPickerSearch.trim() || `${w.name} ${w.code}`.toLowerCase().includes(whPickerSearch.trim().toLowerCase()))
                            .map((w) => {
                              const checked = addForm.warehouseIds.includes(w._id);
                              return (
                                <label key={w._id} className="flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-espresso-50">
                                  <span>
                                    <strong className="text-espresso-900">{w.name}</strong>{' '}
                                    <span className="font-mono text-espresso-400">({w.code})</span>
                                  </span>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      setAddForm((p) => ({
                                        ...p,
                                        warehouseIds: checked
                                          ? p.warehouseIds.filter((id) => id !== w._id)
                                          : [...p.warehouseIds, w._id],
                                      }))
                                    }
                                    className="accent-brand-600"
                                  />
                                </label>
                              );
                            })}
                        </div>
                        {addErrors.warehouseIds && <p className="text-red-600 font-semibold">{addErrors.warehouseIds}</p>}
                      </div>
                    )}
                  </div>
                )}

                {wizardStep === 4 && (
                  <div className="space-y-3 text-xs bg-espresso-50 border border-espresso-200 rounded-2xl p-4">
                    <h3 className="font-extrabold text-espresso-900">Review Assignment</h3>
                    <div className="space-y-1.5 text-espresso-700">
                      {addForm.name && <div>Name: <strong>{addForm.name}</strong></div>}
                      <div>Email: <strong>{addForm.email}</strong></div>
                      <div>Role: <strong>{ROLE_LABELS[addForm.role]}</strong></div>
                      <div>
                        Warehouse Access:{' '}
                        <strong>
                          {addForm.warehouseAccessMode === 'ALL'
                            ? 'All Warehouses'
                            : `${addForm.warehouseIds.length} Selected Warehouse(s)`}
                        </strong>
                      </div>
                    </div>
                    <div className="pt-2 border-t border-espresso-200">
                      <span className="font-bold text-[10px] uppercase text-espresso-500 block mb-1">Effective Permissions</span>
                      <ul className="space-y-1">
                        {(EFFECTIVE_PERMISSIONS_BY_ROLE[addForm.role] || []).map((perm) => (
                          <li key={perm} className="flex items-start gap-1.5 text-[11px] text-espresso-700">
                            <CheckCircle2 size={12} className="text-emerald-600 shrink-0 mt-0.5" /> {perm}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-espresso-100">
                  <button
                    type="button"
                    onClick={() => (wizardStep > 1 ? setWizardStep((s) => s - 1) : setAddModalMode(null))}
                    className="px-4 py-2 rounded-xl border border-espresso-200 text-xs font-bold"
                  >
                    {wizardStep > 1 ? 'Back' : 'Cancel'}
                  </button>
                  {wizardStep < 4 ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (validateWizardStep(wizardStep)) setWizardStep((s) => s + 1);
                      }}
                      className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-brand-600 text-cream text-xs font-bold"
                    >
                      Next <ChevronRight size={14} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={addSubmitting}
                      onClick={handleSubmitWizard}
                      className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs font-bold shadow-terracotta disabled:opacity-50"
                    >
                      {addSubmitting ? 'Submitting...' : addModalMode === 'invite' ? 'Confirm & Create Invite' : 'Confirm & Create Member'}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ATOMIC UNIFIED EDIT MEMBER MODAL */}
      {editMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-950/70 backdrop-blur-xs overflow-y-auto">
          <form
            onSubmit={handleSaveEditMember}
            className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial-lg w-full max-w-lg p-6 space-y-4 my-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-espresso-900">Edit Team Member</h2>
                <p className="text-xs text-espresso-500">{editMember.userId?.name} ({editMember.userId?.email})</p>
              </div>
              <button type="button" onClick={() => setEditMember(null)} className="p-1.5 rounded-xl hover:bg-espresso-100">
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold uppercase text-espresso-700 mb-1">Role</label>
                <select
                  value={editForm.role}
                  onChange={(e) => setEditForm((p) => ({ ...p, role: e.target.value }))}
                  className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl text-sm font-semibold"
                >
                  <option value="WORKER">Worker</option>
                  <option value="MANAGER">Manager</option>
                  <option value="COMPANY_ADMIN">Company Admin</option>
                </select>
              </div>
              <div>
                <label className="block font-bold uppercase text-espresso-700 mb-1">Employee ID</label>
                <input
                  type="text"
                  value={editForm.employeeId}
                  onChange={(e) => setEditForm((p) => ({ ...p, employeeId: e.target.value.toUpperCase() }))}
                  className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl text-sm font-mono uppercase"
                />
                {editErrors.employeeId && <p className="text-red-600 mt-1">{editErrors.employeeId}</p>}
              </div>
              <div>
                <label className="block font-bold uppercase text-espresso-700 mb-1">Designation</label>
                <input
                  type="text"
                  value={editForm.designation}
                  onChange={(e) => setEditForm((p) => ({ ...p, designation: e.target.value }))}
                  className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block font-bold uppercase text-espresso-700 mb-1">Business Phone</label>
                <input
                  type="text"
                  value={editForm.businessPhone}
                  onChange={(e) => setEditForm((p) => ({ ...p, businessPhone: e.target.value }))}
                  className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl text-sm"
                />
                {editErrors.businessPhone && <p className="text-red-600 mt-1">{editErrors.businessPhone}</p>}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <label className="block font-bold uppercase text-espresso-700">Warehouse Access Mode</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditForm((p) => ({ ...p, warehouseAccessMode: 'ALL', warehouseIds: [] }))}
                  className={`p-2.5 rounded-xl border font-bold ${
                    editForm.warehouseAccessMode === 'ALL' ? 'bg-brand-50 border-brand-500 text-brand-800' : 'bg-white border-espresso-200'
                  }`}
                >
                  All Warehouses
                </button>
                <button
                  type="button"
                  onClick={() => setEditForm((p) => ({ ...p, warehouseAccessMode: 'SELECTED' }))}
                  className={`p-2.5 rounded-xl border font-bold ${
                    editForm.warehouseAccessMode === 'SELECTED' ? 'bg-brand-50 border-brand-500 text-brand-800' : 'bg-white border-espresso-200'
                  }`}
                >
                  Selected Warehouses
                </button>
              </div>
              {editForm.warehouseAccessMode === 'SELECTED' && (
                <div className="max-h-40 overflow-y-auto border border-espresso-200 rounded-xl divide-y divide-espresso-100 bg-white">
                  {warehouses.map((w) => {
                    const checked = editForm.warehouseIds.includes(w._id);
                    return (
                      <label key={w._id} className="flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-espresso-50">
                        <span>{w.name} <span className="font-mono text-espresso-400">({w.code})</span></span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setEditForm((p) => ({
                              ...p,
                              warehouseIds: checked ? p.warehouseIds.filter((x) => x !== w._id) : [...p.warehouseIds, w._id],
                            }))
                          }
                          className="accent-brand-600"
                        />
                      </label>
                    );
                  })}
                </div>
              )}
              {editErrors.warehouseIds && <p className="text-red-600 font-semibold">{editErrors.warehouseIds}</p>}
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-espresso-100">
              <button type="button" onClick={() => setEditMember(null)} className="px-4 py-2 rounded-xl border border-espresso-200 text-xs font-bold">
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs font-bold disabled:opacity-50"
              >
                {editSaving ? 'Saving...' : 'Save Changes Atomically'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* REMOVAL REQUEST REASON MODAL */}
      {removalModalMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-950/70 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitRemovalRequest}
            className="bg-[#FFFDF9] rounded-2xl border border-espresso-200 shadow-editorial-lg w-full max-w-md p-6 space-y-4"
          >
            <h3 className="text-base font-extrabold text-espresso-900">Request Member Removal</h3>
            <p className="text-xs text-espresso-600">
              Submitting a removal request for <strong>{removalModalMember.userId?.name}</strong> marks them as Removal Pending until approved by a Company Admin.
            </p>
            <div>
              <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Reason for Removal *</label>
              <textarea
                rows={3}
                required
                value={removalReason}
                onChange={(e) => setRemovalReason(e.target.value)}
                placeholder="e.g. Role transition or branch handover complete"
                className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRemovalModalMember(null)} className="px-4 py-2 rounded-xl border border-espresso-200 text-xs font-bold">
                Cancel
              </button>
              <button type="submit" disabled={removalSubmitting} className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold">
                {removalSubmitting ? 'Submitting...' : 'Submit Request'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel}
        variant={confirmState?.variant || 'danger'}
        onConfirm={confirmState?.onConfirm}
        onCancel={() => setConfirmState(null)}
      />
    </div>
  );
};

export default TeamManagement;
