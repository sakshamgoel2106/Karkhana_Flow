import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Edit3,
  Archive,
  RotateCcw,
  PauseCircle,
  CheckCircle2,
  MapPin,
  Phone,
  UserCheck,
  Package,
  AlertTriangle,
  ArrowRightLeft,
  Clock,
  IndianRupee,
  FileText,
  Layers,
  ExternalLink,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError } from '../lib/api';
import { usePermissions } from '../hooks/usePermissions';
import LoadErrorState from '../components/LoadErrorState';
import WarehouseArchiveDialog from '../components/warehouse/WarehouseArchiveDialog';
import { getWarehouseTypeLabel, formatWarehouseAddress } from '../lib/warehouseUtils';

export default function WarehouseDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { can } = usePermissions();
  const canEditWarehouse = can('warehouses.update');
  const canArchiveWarehouse = can('warehouses.archive');

  const [warehouse, setWarehouse] = useState(null);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [dialogState, setDialogState] = useState(null);
  const [dialogSubmitting, setDialogSubmitting] = useState(false);
  const [dependencyError, setDependencyError] = useState(null);

  const fetchDetails = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [whRes, sumRes] = await Promise.all([
        api.get(`/warehouses/${id}`),
        api.get(`/warehouses/${id}/summary`),
      ]);
      setWarehouse(whRes.data);
      setSummary(sumRes.data);
    } catch (err) {
      setLoadError(parseApiError(err, { fallback: 'Could not load warehouse details.' }));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchDetails();
  }, [fetchDetails]);

  const handleLifecycleConfirm = async () => {
    if (!dialogState || dialogSubmitting) return;
    const { action, warehouse: target } = dialogState;
    setDialogSubmitting(true);
    setDependencyError(null);
    try {
      if (action === 'activate' || action === 'deactivate') {
        await api.patch(`/warehouses/${target._id}/status`, { isActive: action === 'activate' });
        toast.success(`Warehouse "${target.name}" updated.`);
      } else if (action === 'archive') {
        const res = await api.patch(`/warehouses/${target._id}/archive`);
        toast.success(res.data?.message || `Warehouse "${target.name}" archived.`);
      } else if (action === 'restore') {
        const res = await api.patch(`/warehouses/${target._id}/restore`);
        toast.success(res.data?.message || `Warehouse "${target.name}" restored.`);
      }
      setDialogState(null);
      fetchDetails();
    } catch (err) {
      const data = err?.response?.data;
      if (err?.response?.status === 409 && data?.code === 'WAREHOUSE_HAS_DEPENDENCIES') {
        setDependencyError({
          message: data.message,
          resolutionLinks: data.resolutionLinks || [],
        });
      } else {
        toast.error(parseApiError(err, { fallback: 'Operation failed.' }).message);
        setDialogState(null);
      }
    } finally {
      setDialogSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto space-y-6 animate-pulse">
        <div className="h-10 w-64 bg-espresso-200/70 rounded-xl" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white rounded-2xl border border-espresso-200" />
          ))}
        </div>
        <div className="h-72 bg-white rounded-2xl border border-espresso-200" />
      </div>
    );
  }

  if (loadError) {
    return (
      <LoadErrorState
        title="Could Not Load Warehouse"
        message={loadError.message}
        requestId={loadError.requestId}
        onRetry={fetchDetails}
        secondaryAction={
          <button
            type="button"
            onClick={() => navigate('/warehouses')}
            className="px-4 py-2.5 rounded-xl bg-espresso-900 text-white text-xs font-bold"
          >
            Back to Warehouses
          </button>
        }
      />
    );
  }

  if (!warehouse) return null;

  const isOperational = warehouse.isActive && !warehouse.isArchived;
  const openDeps = summary?.openDependencies || {};

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-fade-in pb-10">
      {/* Top Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => navigate('/warehouses')}
            aria-label="Back to warehouses"
            className="w-10 h-10 rounded-xl bg-white border border-espresso-200 flex items-center justify-center text-espresso-700 hover:bg-espresso-50 shrink-0 mt-0.5"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold px-2.5 py-0.5 rounded-lg bg-espresso-100 text-espresso-900">
                {warehouse.code}
              </span>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-lg bg-brand-50 text-brand-700 border border-brand-200/70">
                {getWarehouseTypeLabel(warehouse.warehouseType)}
              </span>
              {warehouse.isArchived ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-espresso-100 text-espresso-700 border border-espresso-200">
                  <Archive className="w-3 h-3" /> Archived
                </span>
              ) : warehouse.isActive ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="w-3 h-3" /> Active
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                  <PauseCircle className="w-3 h-3" /> Inactive
                </span>
              )}
            </div>
            <h1 className="text-2xl font-extrabold text-espresso-950 tracking-tight mt-1.5">
              {warehouse.name}
            </h1>
          </div>
        </div>

        {/* Admin Lifecycle & Quick Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/stock-overview?warehouse=${warehouse._id}`}
            className="h-9 px-3 rounded-xl bg-white border border-espresso-200 text-xs font-bold text-espresso-700 hover:bg-espresso-50 inline-flex items-center gap-1.5"
          >
            <Package className="w-3.5 h-3.5" />
            View Stock
          </Link>
          {can('ledger.view') && (
            <Link
              to={`/ledger?warehouse=${warehouse._id}`}
              className="h-9 px-3 rounded-xl bg-white border border-espresso-200 text-xs font-bold text-espresso-700 hover:bg-espresso-50 inline-flex items-center gap-1.5"
            >
              <FileText className="w-3.5 h-3.5" />
              View Ledger
            </Link>
          )}
          {isOperational && (can('receipts.create') || can('transfers.create')) && (
            <>
              {can('receipts.create') && (
                <Link
                  to={`/receipts/new?warehouse=${warehouse._id}`}
                  className="h-9 px-3 rounded-xl bg-white border border-espresso-200 text-xs font-bold text-espresso-700 hover:bg-espresso-50 inline-flex items-center gap-1.5"
                >
                  Create Receipt
                  <ExternalLink className="w-3 h-3" />
                </Link>
              )}
              {can('transfers.create') && (
                <Link
                  to={`/transfers/new?warehouse=${warehouse._id}`}
                  className="h-9 px-3 rounded-xl bg-white border border-espresso-200 text-xs font-bold text-espresso-700 hover:bg-espresso-50 inline-flex items-center gap-1.5"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  Create Transfer
                </Link>
              )}
            </>
          )}
          {!warehouse.isArchived && (canEditWarehouse || canArchiveWarehouse) && (
            <>
              {canEditWarehouse && (
                <>
                  <Link
                    to={`/warehouses/${warehouse._id}/edit`}
                    className="h-9 px-3.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-terracotta"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit Warehouse
                  </Link>
                  <button
                    type="button"
                    onClick={() =>
                      setDialogState({
                        action: warehouse.isActive ? 'deactivate' : 'activate',
                        warehouse,
                      })
                    }
                    className="h-9 px-3 rounded-xl border border-espresso-200 bg-white text-xs font-bold text-espresso-700 hover:bg-espresso-50"
                  >
                    {warehouse.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </>
              )}
              {canArchiveWarehouse && (
                <button
                  type="button"
                  onClick={() => setDialogState({ action: 'archive', warehouse })}
                  className="h-9 px-3 rounded-xl border border-red-200 bg-red-50 text-xs font-bold text-red-700 hover:bg-red-100"
                >
                  Archive
                </button>
              )}
            </>
          )}
          {canArchiveWarehouse && warehouse.isArchived && (
            <button
              type="button"
              onClick={() => setDialogState({ action: 'restore', warehouse })}
              className="h-9 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Warehouse
            </button>
          )}
        </div>
      </div>

      {/* Inventory Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Unique SKUs Stored
          </span>
          <p className="text-2xl font-extrabold text-espresso-950 mt-1">{summary?.uniqueSkus ?? 0}</p>
          <p className="text-[11px] text-espresso-500 mt-0.5">Distinct items with live balance</p>
        </div>

        <div className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Stock Alerts
          </span>
          <p className="text-2xl font-extrabold text-espresso-950 mt-1">
            {summary?.lowStockProducts ?? 0}{' '}
            <span className="text-sm font-bold text-amber-700">Low</span> ·{' '}
            {summary?.outOfStockProducts ?? 0}{' '}
            <span className="text-sm font-bold text-red-600">Out</span>
          </p>
          <p className="text-[11px] text-espresso-500 mt-0.5">Based on SKU reorder thresholds</p>
        </div>

        <div className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            Pending Transfers
          </span>
          <p className="text-2xl font-extrabold text-espresso-950 mt-1">
            {summary?.pendingTransfers?.total ?? 0}
          </p>
          <p className="text-[11px] text-espresso-500 mt-0.5">
            {summary?.pendingTransfers?.incoming ?? 0} incoming ·{' '}
            {summary?.pendingTransfers?.outgoing ?? 0} outgoing
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
            FIFO Inventory Value
          </span>
          <p className="text-2xl font-extrabold text-espresso-950 mt-1">
            {summary?.inventoryValuation !== null && summary?.inventoryValuation !== undefined
              ? `₹${Number(summary.inventoryValuation).toLocaleString('en-IN', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}`
              : 'Restricted'}
          </p>
          <p className="text-[11px] text-espresso-500 mt-0.5">
            {summary?.valuationLayerCount !== null
              ? `Across ${summary.valuationLayerCount} active FIFO layer(s)`
              : 'Visible to Managers and Admins'}
          </p>
        </div>
      </div>

      {/* Overview + Operational Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-espresso-200/80 shadow-editorial p-6 space-y-4">
          <h2 className="text-base font-bold text-espresso-950 border-b border-espresso-100 pb-3">
            Facility Overview
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-brand-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
                  Address &amp; Location
                </p>
                <p className="text-espresso-900 font-medium mt-0.5">
                  {formatWarehouseAddress(warehouse)}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <UserCheck className="w-4 h-4 text-brand-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
                  Warehouse Manager
                </p>
                <p className="text-espresso-900 font-semibold mt-0.5">
                  {warehouse.manager?.name || 'Unassigned'}
                </p>
                {warehouse.manager?.email && (
                  <p className="text-xs text-espresso-500">{warehouse.manager.email}</p>
                )}
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <Phone className="w-4 h-4 text-brand-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
                  Contact Number
                </p>
                <p className="text-espresso-900 font-medium mt-0.5">
                  {warehouse.contactNumber || 'Not provided'}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-brand-600 mt-0.5 shrink-0" />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-espresso-500">
                  Open Workflows
                </p>
                <p className="text-xs text-espresso-700 mt-0.5 leading-relaxed">
                  {openDeps.openPurchaseOrders || 0} open POs · {openDeps.pendingAudits || 0} pending stock counts
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial p-6 space-y-4">
          <h2 className="text-base font-bold text-espresso-950 border-b border-espresso-100 pb-3">
            Operational Settings
          </h2>
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-espresso-600 inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-espresso-400" />
                Transfer Lead Time
              </span>
              <span className="font-bold text-espresso-950">
                {warehouse.transitLeadTimeDays ?? 1} day(s)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-espresso-600 inline-flex items-center gap-1.5">
                <IndianRupee className="w-3.5 h-3.5 text-espresso-400" />
                Transfer Cost / Unit
              </span>
              <span className="font-bold text-espresso-950">
                ₹{warehouse.transferCostPerUnit ?? 2}
              </span>
            </div>
            <div className="pt-2 border-t border-espresso-100 text-xs text-espresso-500 space-y-1">
              <div className="flex justify-between">
                <span>Created</span>
                <span className="font-medium text-espresso-800">
                  {new Date(warehouse.createdAt).toLocaleDateString('en-IN')}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Last Updated</span>
                <span className="font-medium text-espresso-800">
                  {new Date(warehouse.updatedAt).toLocaleDateString('en-IN')}
                </span>
              </div>
              {warehouse.archivedAt && (
                <div className="flex justify-between text-red-700">
                  <span>Archived</span>
                  <span className="font-medium">
                    {new Date(warehouse.archivedAt).toLocaleDateString('en-IN')}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Quantities Grouped Strictly by Unit of Measure */}
      <div className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial overflow-hidden">
        <div className="px-6 py-4 border-b border-espresso-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-brand-600" />
            <h2 className="text-base font-bold text-espresso-950">Stock Breakdown by Unit of Measure</h2>
          </div>
          <span className="text-[11px] text-espresso-500">
            Units are grouped separately to preserve measurement accuracy
          </span>
        </div>

        {(summary?.quantityByUnit || []).length === 0 ? (
          <div className="p-8 text-center text-xs text-espresso-500">
            No live stock recorded in this warehouse yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-espresso-100 bg-espresso-50/70 text-[11px] font-bold uppercase tracking-wider text-espresso-500">
                  <th className="py-3 px-4">Unit</th>
                  <th className="py-3 px-4">SKUs</th>
                  <th className="py-3 px-4 text-right">Available</th>
                  <th className="py-3 px-4 text-right">Reserved</th>
                  <th className="py-3 px-4 text-right">Inspection Hold</th>
                  <th className="py-3 px-4 text-right">On-Hand Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-espresso-100">
                {summary.quantityByUnit.map((row) => (
                  <tr key={row.unitOfMeasure}>
                    <td className="py-3 px-4 font-bold text-espresso-900">{row.unitOfMeasure}</td>
                    <td className="py-3 px-4 text-espresso-600">{row.skuCount}</td>
                    <td className="py-3 px-4 text-right font-semibold text-emerald-700">
                      {row.available}
                    </td>
                    <td className="py-3 px-4 text-right text-amber-700">{row.reserved}</td>
                    <td className="py-3 px-4 text-right text-espresso-600">{row.inspection}</td>
                    <td className="py-3 px-4 text-right font-bold text-espresso-950">{row.onHand}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Stock Ledger Activity */}
      <div className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial overflow-hidden">
        <div className="px-6 py-4 border-b border-espresso-100 flex items-center justify-between">
          <h2 className="text-base font-bold text-espresso-950">Recent Stock Activity</h2>
          <Link
            to={`/ledger?warehouse=${warehouse._id}`}
            className="text-xs font-bold text-brand-600 hover:text-brand-700"
          >
            Full Ledger →
          </Link>
        </div>

        {(summary?.recentActivity || []).length === 0 ? (
          <div className="p-8 text-center text-xs text-espresso-500">
            No stock movements recorded at this warehouse yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-espresso-100 bg-espresso-50/70 text-[11px] font-bold uppercase tracking-wider text-espresso-500">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Movement</th>
                  <th className="py-3 px-4">Product</th>
                  <th className="py-3 px-4 text-right">Change</th>
                  <th className="py-3 px-4 text-right">Balance</th>
                  <th className="py-3 px-4">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-espresso-100">
                {summary.recentActivity.map((entry) => (
                  <tr key={entry._id} className="hover:bg-cream/30">
                    <td className="py-3 px-4 text-espresso-600 whitespace-nowrap">
                      {new Date(entry.createdAt).toLocaleString('en-IN', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </td>
                    <td className="py-3 px-4 font-bold text-espresso-900">
                      {entry.operationType || entry.operation?.type || 'MOVEMENT'}
                    </td>
                    <td className="py-3 px-4 text-espresso-800">
                      {entry.product?.name || 'Product'}{' '}
                      <span className="font-mono text-[11px] text-espresso-500">
                        ({entry.product?.sku})
                      </span>
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-bold ${
                        entry.quantityChange >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {entry.quantityChange > 0 ? `+${entry.quantityChange}` : entry.quantityChange}
                    </td>
                    <td className="py-3 px-4 text-right font-semibold text-espresso-900">
                      {entry.newQuantity} {entry.product?.unitOfMeasure || ''}
                    </td>
                    <td className="py-3 px-4 text-espresso-600">{entry.user?.name || 'System'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <WarehouseArchiveDialog
        dialogState={dialogState}
        submitting={dialogSubmitting}
        dependencyError={dependencyError}
        onConfirm={handleLifecycleConfirm}
        onClose={() => {
          setDialogState(null);
          setDependencyError(null);
        }}
      />
    </div>
  );
}
