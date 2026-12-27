import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Upload, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import api, { parseApiError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import LoadErrorState from '../components/LoadErrorState';
import BulkImportModal from '../components/BulkImportModal';
import WarehouseSummaryCards from '../components/warehouse/WarehouseSummaryCards';
import WarehouseFilters from '../components/warehouse/WarehouseFilters';
import WarehouseTable from '../components/warehouse/WarehouseTable';
import WarehouseArchiveDialog from '../components/warehouse/WarehouseArchiveDialog';
import { getWarehouseTypeLabel, formatWarehouseAddress } from '../lib/warehouseUtils';

export default function Warehouses() {
  const navigate = useNavigate();
  const { user, role } = useAuth();
  const isCompanyAdmin =
    role === 'COMPANY_ADMIN' ||
    role === 'ADMIN' ||
    user?.role === 'COMPANY_ADMIN' ||
    user?.role === 'ADMIN';

  const [warehouses, setWarehouses] = useState([]);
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
    warehouseType: '',
    status: 'ALL',
    stateFilter: '',
    sortBy: 'createdAt',
    sortOrder: 'desc',
    page: 1,
  });

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [isImportOpen, setIsImportOpen] = useState(false);

  const [dialogState, setDialogState] = useState(null);
  const [dialogSubmitting, setDialogSubmitting] = useState(false);
  const [dependencyError, setDependencyError] = useState(null);

  const fetchWarehouses = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const params = {
        paginated: 'true',
        page: filters.page,
        limit: 12,
        sortBy: filters.sortBy,
        sortOrder: filters.sortOrder,
      };
      if (filters.search.trim()) params.search = filters.search.trim();
      if (filters.warehouseType) params.warehouseType = filters.warehouseType;
      if (filters.stateFilter) params.state = filters.stateFilter;
      if (filters.status === 'ACTIVE') params.status = 'ACTIVE';
      else if (filters.status === 'INACTIVE') params.status = 'INACTIVE';
      else if (filters.status === 'ARCHIVED') params.archived = 'only';

      const res = await api.get('/warehouses', { params });
      setWarehouses(res.data?.warehouses || []);
      if (res.data?.pagination) setPagination(res.data.pagination);
      if (res.data?.summary) setSummary(res.data.summary);
    } catch (err) {
      setLoadError(parseApiError(err, { fallback: 'Could not load warehouses.' }));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    const timer = setTimeout(fetchWarehouses, filters.search ? 220 : 0);
    return () => clearTimeout(timer);
  }, [fetchWarehouses, filters.search]);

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
      warehouseType: '',
      status: 'ALL',
      stateFilter: '',
      sortBy: 'createdAt',
      sortOrder: 'desc',
      page: 1,
    });
  };

  const hasActiveFilters = Boolean(
    filters.search || filters.warehouseType || filters.stateFilter || filters.status !== 'ALL'
  );

  const handleExportExcel = async () => {
    try {
      const res = await api.get('/warehouses', {
        params: {
          archived: filters.status === 'ARCHIVED' ? 'only' : 'all',
          search: filters.search || undefined,
          warehouseType: filters.warehouseType || undefined,
          state: filters.stateFilter || undefined,
        },
      });
      const list = Array.isArray(res.data) ? res.data : res.data?.warehouses || [];
      if (list.length === 0) {
        toast.error('No warehouses match the current filter to export.');
        return;
      }
      const rows = list.map((w) => ({
        Code: w.code,
        Name: w.name,
        WarehouseType: getWarehouseTypeLabel(w.warehouseType),
        Status: w.isArchived ? 'Archived' : w.isActive ? 'Active' : 'Inactive',
        Manager: w.manager?.name || 'Unassigned',
        ContactNumber: w.contactNumber || '',
        Country: w.address?.country || 'India',
        State: w.address?.state || '',
        City: w.address?.city || '',
        PostalCode: w.address?.postalCode || '',
        AddressLine1: w.address?.addressLine1 || '',
        AddressLine2: w.address?.addressLine2 || '',
        FormattedLocation: formatWarehouseAddress(w),
        TransitLeadTimeDays: w.transitLeadTimeDays ?? 1,
        TransferCostPerUnit: w.transferCostPerUnit ?? 2,
      }));
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Warehouses');
      XLSX.writeFile(wb, `KarkhanaFlow_Warehouses_${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success(`Exported ${rows.length} warehouse(s).`);
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Export failed.' }).message);
    }
  };

  const handleDialogConfirm = async () => {
    if (!dialogState || dialogSubmitting) return;
    const { action, warehouse } = dialogState;
    setDialogSubmitting(true);
    setDependencyError(null);

    try {
      if (action === 'activate' || action === 'deactivate') {
        await api.patch(`/warehouses/${warehouse._id}/status`, {
          isActive: action === 'activate',
        });
        toast.success(
          action === 'activate'
            ? `Warehouse "${warehouse.name}" activated.`
            : `Warehouse "${warehouse.name}" deactivated.`
        );
      } else if (action === 'archive') {
        const res = await api.patch(`/warehouses/${warehouse._id}/archive`);
        toast.success(res.data?.message || `Warehouse "${warehouse.name}" archived.`);
      } else if (action === 'restore') {
        const res = await api.patch(`/warehouses/${warehouse._id}/restore`);
        toast.success(res.data?.message || `Warehouse "${warehouse.name}" restored as Inactive.`);
      }
      setDialogState(null);
      fetchWarehouses();
    } catch (err) {
      const data = err?.response?.data;
      if (err?.response?.status === 409 && data?.code === 'WAREHOUSE_HAS_DEPENDENCIES') {
        setDependencyError({
          message: data.message,
          resolutionLinks: data.resolutionLinks || [],
        });
      } else {
        toast.error(parseApiError(err, { fallback: 'Action failed.' }).message);
        setDialogState(null);
      }
    } finally {
      setDialogSubmitting(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-espresso-950 tracking-tight">
            Warehouses &amp; Storage Hubs
          </h1>
          <p className="text-xs text-espresso-500 mt-1">
            Manage warehouses, stores, manufacturing hubs, and transfer defaults across your company.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleExportExcel}
            className="h-10 px-3.5 rounded-xl bg-white border border-espresso-200 text-xs font-bold text-espresso-700 hover:bg-espresso-50 inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel
          </button>

          {isCompanyAdmin && (
            <>
              <button
                type="button"
                onClick={() => setIsImportOpen(true)}
                className="h-10 px-3.5 rounded-xl bg-white border border-espresso-200 text-xs font-bold text-espresso-700 hover:bg-espresso-50 inline-flex items-center gap-1.5"
              >
                <Upload className="w-3.5 h-3.5" />
                Bulk Import
              </button>
              <button
                type="button"
                onClick={() => navigate('/warehouses/new')}
                className="h-10 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-terracotta inline-flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Add Warehouse
              </button>
            </>
          )}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <WarehouseSummaryCards
        summary={summary}
        activeFilter={filters.status}
        onQuickFilter={(st) => handleFilterChange('status', st)}
      />

      {/* Search & Filters */}
      <WarehouseFilters
        search={filters.search}
        warehouseType={filters.warehouseType}
        status={filters.status}
        stateFilter={filters.stateFilter}
        sortBy={filters.sortBy}
        sortOrder={filters.sortOrder}
        onChangeFilter={handleFilterChange}
        onClearFilters={handleClearFilters}
        hasActiveFilters={hasActiveFilters}
      />

      {/* Main Listing */}
      {loadError ? (
        <LoadErrorState
          title="Could Not Load Warehouses"
          message={loadError.message}
          requestId={loadError.requestId}
          onRetry={fetchWarehouses}
        />
      ) : (
        <WarehouseTable
          warehouses={warehouses}
          loading={loading}
          isCompanyAdmin={isCompanyAdmin}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={handleClearFilters}
          onCreateNew={() => navigate('/warehouses/new')}
          onActionRequest={(action, warehouse) => {
            setDependencyError(null);
            setDialogState({ action, warehouse });
          }}
        />
      )}

      {/* Server-side Pagination */}
      {!loading && !loadError && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between bg-white rounded-2xl border border-espresso-200/80 px-4 py-3 text-xs text-espresso-600">
          <span>
            Showing page <strong className="text-espresso-900">{pagination.page}</strong> of{' '}
            <strong className="text-espresso-900">{pagination.totalPages}</strong> ({pagination.total}{' '}
            warehouses)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.page <= 1}
              onClick={() => setFilters((prev) => ({ ...prev, page: Math.max(1, prev.page - 1) }))}
              className="h-8 px-3 rounded-lg border border-espresso-200 font-bold hover:bg-espresso-50 disabled:opacity-40 inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages}
              onClick={() =>
                setFilters((prev) => ({
                  ...prev,
                  page: Math.min(pagination.totalPages, prev.page + 1),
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

      <WarehouseArchiveDialog
        dialogState={dialogState}
        submitting={dialogSubmitting}
        dependencyError={dependencyError}
        onConfirm={handleDialogConfirm}
        onClose={() => {
          setDialogState(null);
          setDependencyError(null);
        }}
      />

      <BulkImportModal
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        entityType="warehouses"
        onSuccess={fetchWarehouses}
      />
    </div>
  );
}
