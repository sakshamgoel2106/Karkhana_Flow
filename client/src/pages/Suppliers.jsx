import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, Plus, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import api, { parseApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import LoadErrorState from '../components/LoadErrorState';
import SupplierFormModal from '../components/SupplierFormModal';
import SupplierSummaryCards from '../components/supplier/SupplierSummaryCards';
import SupplierFilters from '../components/supplier/SupplierFilters';
import SupplierTable from '../components/supplier/SupplierTable';
import SupplierArchiveDialog from '../components/supplier/SupplierArchiveDialog';
import SupplierDetailsDrawer from '../components/supplier/SupplierDetailsDrawer';
import { formatSupplierAddress, formatPaymentTermsLabel } from '../lib/supplierUtils';

export default function Suppliers() {
  const navigate = useNavigate();
  const { user, role } = useAuth();
  const isCompanyAdmin =
    role === 'COMPANY_ADMIN' ||
    role === 'ADMIN' ||
    user?.role === 'COMPANY_ADMIN' ||
    user?.role === 'ADMIN';
  const isManager = role === 'MANAGER' || user?.role === 'MANAGER' || isCompanyAdmin;

  const [suppliers, setSuppliers] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    nonArchivedTotal: 0,
    active: 0,
    inactive: 0,
    archived: 0,
  });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 12,
    total: 0,
    totalPages: 1,
  });
  const [filters, setFilters] = useState({
    search: '',
    status: 'ALL',
    state: '',
    city: '',
    sortBy: 'createdAt',
    sortOrder: 'desc',
    page: 1,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [modalState, setModalState] = useState({ open: false, supplier: null });
  const [drawerSupplier, setDrawerSupplier] = useState(null);
  const [archiveDialogState, setArchiveDialogState] = useState(null);
  const [archiveSubmitting, setArchiveSubmitting] = useState(false);
  const [archiveDependencyError, setArchiveDependencyError] = useState(null);

  const loadSuppliers = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const params = {
        paginated: 'true',
        page: filters.page,
        limit: 12,
        sortBy: filters.sortBy,
        sortOrder: filters.sortOrder,
      };
      if (filters.search.trim()) params.search = filters.search.trim();
      if (filters.status && filters.status !== 'ALL') params.status = filters.status;
      if (filters.state) params.state = filters.state;
      if (filters.city.trim()) params.city = filters.city.trim();

      const res = await api.get('/suppliers', { params });
      setSuppliers(res.data?.suppliers || []);
      if (res.data?.pagination) setPagination(res.data.pagination);
      if (res.data?.summary) setSummary(res.data.summary);
    } catch (err) {
      setLoadError(parseApiError(err, { fallback: 'Could not load suppliers.' }));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    const timer = setTimeout(loadSuppliers, filters.search ? 220 : 0);
    return () => clearTimeout(timer);
  }, [loadSuppliers, filters.search]);

  const handleFilterChange = (key, value) => {
    setFilters((prev) => {
      if (key === 'sort') {
        return { ...prev, sortBy: value.sortBy, sortOrder: value.sortOrder, page: 1 };
      }
      return { ...prev, [key]: value, page: 1 };
    });
  };

  const handleClearFilters = () => {
    setFilters({
      search: '',
      status: 'ALL',
      state: '',
      city: '',
      sortBy: 'createdAt',
      sortOrder: 'desc',
      page: 1,
    });
  };

  const hasActiveFilters = Boolean(
    filters.search || filters.status !== 'ALL' || filters.state || filters.city
  );

  const handleExportExcel = async () => {
    try {
      const res = await api.get('/suppliers', {
        params: {
          includeArchived: filters.status === 'ARCHIVED' ? 'true' : undefined,
          status: filters.status !== 'ALL' ? filters.status : undefined,
          search: filters.search || undefined,
          state: filters.state || undefined,
          city: filters.city || undefined,
        },
      });
      const list = Array.isArray(res.data) ? res.data : res.data?.suppliers || [];
      if (list.length === 0) {
        toast.error('No suppliers match the current filter to export.');
        return;
      }
      const rows = list.map((s) => ({
        Code: s.code || '',
        Name: s.name,
        ContactPerson: s.contactPerson || '',
        Phone: s.phone || '',
        Email: s.email || '',
        GSTIN: s.gstin || '',
        Address: formatSupplierAddress(s),
        PaymentTerms: formatPaymentTermsLabel(s),
        LeadTimeDays: s.leadTimeDays ?? '',
        Status: s.status,
        Notes: s.notes || '',
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Suppliers');
      XLSX.writeFile(wb, `KarkhanaFlow_Suppliers_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success(`Exported ${rows.length} supplier(s).`);
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Export failed.' }).message);
    }
  };

  const handleLifecycleConfirm = async () => {
    if (!archiveDialogState || archiveSubmitting) return;
    const { action, supplier } = archiveDialogState;
    setArchiveSubmitting(true);
    setArchiveDependencyError(null);
    try {
      if (action === 'activate' || action === 'deactivate') {
        await api.patch(`/suppliers/${supplier._id}/status`, {
          status: action === 'activate' ? 'ACTIVE' : 'INACTIVE',
        });
        toast.success(
          action === 'activate'
            ? `Supplier "${supplier.name}" activated.`
            : `Supplier "${supplier.name}" deactivated.`
        );
      } else if (action === 'archive') {
        const res = await api.patch(`/suppliers/${supplier._id}/archive`);
        toast.success(res.data?.message || `Supplier "${supplier.name}" archived.`);
      } else if (action === 'restore') {
        const res = await api.patch(`/suppliers/${supplier._id}/restore`);
        toast.success(res.data?.message || `Supplier "${supplier.name}" restored as Inactive.`);
      }
      setArchiveDialogState(null);
      loadSuppliers();
    } catch (err) {
      const data = err?.response?.data;
      if (err?.response?.status === 409 && data?.code === 'SUPPLIER_HAS_DEPENDENCIES') {
        setArchiveDependencyError({ message: data.message });
      } else {
        toast.error(parseApiError(err, { fallback: 'Status update failed.' }).message);
        setArchiveDialogState(null);
      }
    } finally {
      setArchiveSubmitting(false);
    }
  };

  const handleNavigateCreatePo = (supplier) => {
    navigate(`/purchase-orders?createForSupplier=${supplier._id}`);
  };

  const handleNavigateHistory = (supplier) => {
    navigate(`/purchase-orders?supplier=${supplier._id}`);
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-brand-50 text-brand-600 border border-brand-200 rounded-2xl">
            <Building2 size={24} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-950 tracking-tight">
              Suppliers
            </h1>
            <p className="text-xs sm:text-sm text-espresso-500 mt-0.5">
              Manage your suppliers, contact information, payment terms and purchase history.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadSuppliers}
            className="h-10 px-3.5 bg-[#FFFDF9] hover:bg-espresso-100 border border-espresso-200 text-espresso-700 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
          {isManager && (
            <button
              type="button"
              onClick={() => setModalState({ open: true, supplier: null })}
              className="h-10 px-4 bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-terracotta transition-colors"
            >
              <Plus size={15} /> Add Supplier
            </button>
          )}
        </div>
      </div>

      {/* Real Summary KPI Cards */}
      <SupplierSummaryCards
        summary={summary}
        activeStatusFilter={filters.status}
        onQuickFilter={(st) => handleFilterChange('status', st)}
      />

      {/* Search, Filters & Export */}
      <SupplierFilters
        filters={filters}
        onChangeFilter={handleFilterChange}
        onClearFilters={handleClearFilters}
        onExportExcel={handleExportExcel}
        hasActiveFilters={hasActiveFilters}
      />

      {/* Main Table / Error State */}
      {loadError ? (
        <LoadErrorState
          title="Could Not Load Suppliers"
          message={loadError.message}
          requestId={loadError.requestId}
          onRetry={loadSuppliers}
        />
      ) : (
        <SupplierTable
          suppliers={suppliers}
          loading={loading}
          isManager={isManager}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={handleClearFilters}
          onAddSupplier={() => setModalState({ open: true, supplier: null })}
          onViewDetails={(sup) => setDrawerSupplier(sup)}
          onEditSupplier={(sup) => setModalState({ open: true, supplier: sup })}
          onCreatePoForSupplier={handleNavigateCreatePo}
          onViewHistory={handleNavigateHistory}
          onLifecycleAction={(action, sup) => {
            setArchiveDependencyError(null);
            setArchiveDialogState({ action, supplier: sup });
          }}
        />
      )}

      {/* Server-Side Pagination */}
      {!loading && !loadError && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between bg-white rounded-2xl border border-espresso-200 px-4 py-3 text-xs text-espresso-600">
          <span>
            Page <strong className="text-espresso-900">{pagination.page}</strong> of{' '}
            <strong className="text-espresso-900">{pagination.totalPages}</strong> (
            {pagination.total} suppliers)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setFilters((p) => ({ ...p, page: Math.max(1, p.page - 1) }))}
              className="h-8 px-3 rounded-lg border border-espresso-200 font-bold hover:bg-espresso-50 disabled:opacity-40 inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() =>
                setFilters((p) => ({
                  ...p,
                  page: Math.min(pagination.totalPages, p.page + 1),
                }))
              }
              className="h-8 px-3 rounded-lg border border-espresso-200 font-bold hover:bg-espresso-50 disabled:opacity-40 inline-flex items-center gap-1"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <SupplierFormModal
        isOpen={modalState.open}
        mode="full"
        supplier={modalState.supplier}
        onClose={() => setModalState({ open: false, supplier: null })}
        onSaved={() => loadSuppliers()}
      />

      <SupplierArchiveDialog
        dialogState={archiveDialogState}
        submitting={archiveSubmitting}
        dependencyError={archiveDependencyError}
        onConfirm={handleLifecycleConfirm}
        onViewBlockedOrders={handleNavigateHistory}
        onClose={() => {
          setArchiveDialogState(null);
          setArchiveDependencyError(null);
        }}
      />

      <SupplierDetailsDrawer
        supplier={drawerSupplier}
        isManager={isManager}
        onClose={() => setDrawerSupplier(null)}
        onEdit={(sup) => setModalState({ open: true, supplier: sup })}
        onCreatePo={handleNavigateCreatePo}
        onViewPurchaseOrder={(po) => navigate(`/purchase-orders?highlight=${po._id}`)}
      />
    </div>
  );
}
