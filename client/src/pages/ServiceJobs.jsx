import React, { useState, useEffect } from 'react';
import {
  Wrench, Plus, ArrowUpRight, CheckCircle2, RotateCcw,
  Eye, X, Check, XCircle
} from 'lucide-react';
import api from '../lib/api';
import toast from 'react-hot-toast';

const JOB_BADGES = {
  OPEN: 'bg-slate-100 text-slate-700 border-slate-200',
  PARTS_ISSUED: 'bg-amber-50 text-amber-700 border-amber-200',
  IN_PROGRESS: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200',
};

const ServiceJobs = () => {
  const [jobs, setJobs] = useState([]);
  const [products, setProducts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState({
    title: '',
    customerName: '',
    customerPhone: '',
    assetInfo: '',
    warehouse: '',
    technicianName: '',
    technicianPhone: '',
    notes: '',
  });

  const [actionModal, setActionModal] = useState(null); // { mode: 'issue' | 'usage' | 'return', job }
  const [actionRows, setActionRows] = useState([]);
  const [actionNote, setActionNote] = useState('');
  const [markCompleted, setMarkCompleted] = useState(false);
  const [detailJob, setDetailJob] = useState(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [jobsRes, prodRes, whRes] = await Promise.all([
        api.get('/service-jobs'),
        api.get('/products'),
        api.get('/warehouses'),
      ]);
      setJobs(jobsRes.data || []);
      setProducts(prodRes.data || []);
      setWarehouses(whRes.data || []);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load service jobs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreateJob = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/service-jobs', createForm);
      toast.success('Service job created');
      setShowCreateModal(false);
      setCreateForm({
        title: '',
        customerName: '',
        customerPhone: '',
        assetInfo: '',
        warehouse: warehouses[0]?._id || '',
        technicianName: '',
        technicianPhone: '',
        notes: '',
      });
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create service job');
    } finally {
      setSubmitting(false);
    }
  };

  const openActionModal = (mode, job) => {
    setActionModal({ mode, job });
    setActionNote('');
    setMarkCompleted(false);
    if (mode === 'issue') {
      setActionRows([{ product: '', quantity: 1, serialsText: '' }]);
    } else {
      const heldLines = (job.parts || []).filter((p) => p.unreconciledQuantity > 0);
      setActionRows(
        heldLines.map((line) => ({
          partLineId: line._id,
          product: line.product?._id || line.product,
          name: line.product?.name || 'Part',
          sku: line.product?.sku || '',
          trackingMode: line.product?.trackingMode || 'QUANTITY',
          maxQty: line.unreconciledQuantity,
          quantity: mode === 'return' ? line.unreconciledQuantity : Math.min(1, line.unreconciledQuantity),
          serialsText: '',
        }))
      );
    }
  };

  const handleActionSubmit = async (e) => {
    e.preventDefault();
    if (!actionModal) return;
    const { mode, job } = actionModal;
    setSubmitting(true);
    try {
      const activeRows = actionRows.filter((r) => r.product && Number(r.quantity) > 0);
      if (activeRows.length === 0) {
        toast.error('Enter at least one part with positive quantity');
        setSubmitting(false);
        return;
      }

      const items = activeRows.map((r) => ({
        ...(r.partLineId ? { partLineId: r.partLineId } : {}),
        product: r.product,
        quantity: Number(r.quantity),
        serialNumbers: r.serialsText
          ? r.serialsText.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)
          : [],
      }));

      const endpoint =
        mode === 'issue'
          ? `/service-jobs/${job._id}/issue`
          : mode === 'usage'
          ? `/service-jobs/${job._id}/record-usage`
          : `/service-jobs/${job._id}/return`;

      await api.post(endpoint, {
        items,
        note: actionNote,
        ...(mode !== 'issue' ? { markCompleted } : {}),
      });

      toast.success(
        mode === 'issue'
          ? 'Parts issued to technician'
          : mode === 'usage'
          ? 'Parts used recorded'
          : 'Unused parts returned to warehouse'
      );
      setActionModal(null);
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Operation failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteJob = async (jobId) => {
    try {
      await api.put(`/service-jobs/${jobId}/complete`);
      toast.success('Service job completed');
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Cannot complete job while parts remain unreconciled');
    }
  };

  const handleCancelJob = async (jobId) => {
    try {
      await api.put(`/service-jobs/${jobId}/cancel`);
      toast.success('Service job cancelled');
      loadData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to cancel job');
    }
  };

  const openDetail = async (jobId) => {
    try {
      const res = await api.get(`/service-jobs/${jobId}`);
      setDetailJob(res.data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load service job details');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-brand-50 text-brand-600 border border-brand-200 rounded-2xl">
            <Wrench size={24} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
              Service &amp; Repair Jobs
            </h1>
            <p className="text-xs sm:text-sm text-espresso-500 font-medium">
              Issue parts to technicians, track consumed spares, and return unused parts back to warehouse stock.
            </p>
          </div>
        </div>

        <button
          onClick={() => {
            setCreateForm((prev) => ({ ...prev, warehouse: warehouses[0]?._id || '' }));
            setShowCreateModal(true);
          }}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream font-bold text-xs shadow-terracotta"
        >
          <Plus size={16} />
          <span>New Service Job</span>
        </button>
      </div>

      <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-espresso-400 text-xs font-semibold">Loading service jobs...</div>
        ) : jobs.length === 0 ? (
          <div className="p-14 text-center">
            <Wrench size={40} className="mx-auto text-espresso-300 mb-3" />
            <p className="text-sm font-bold text-espresso-900">No service jobs yet</p>
            <p className="text-xs text-espresso-500 mt-1">Open a service job to issue repair spares to a technician.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[1000px]">
              <thead className="bg-espresso-50/80 border-b border-espresso-100 text-[11px] uppercase text-espresso-500 font-extrabold">
                <tr>
                  <th className="px-5 py-3.5">Job #</th>
                  <th className="px-5 py-3.5">Repair Job / Asset</th>
                  <th className="px-5 py-3.5">Technician</th>
                  <th className="px-5 py-3.5">Bay / Store</th>
                  <th className="px-5 py-3.5">Parts Held</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-espresso-100 font-medium">
                {jobs.map((job) => {
                  const heldCount = (job.parts || []).reduce((s, p) => s + (p.unreconciledQuantity || 0), 0);
                  const isClosed = ['COMPLETED', 'CANCELLED'].includes(job.status);

                  return (
                    <tr key={job._id} className="hover:bg-espresso-50/70">
                      <td className="px-5 py-3.5 font-mono font-extrabold text-brand-700">{job.jobNumber}</td>
                      <td className="px-5 py-3.5">
                        <div className="font-bold text-espresso-900">{job.title}</div>
                        <div className="text-[11px] text-espresso-400">
                          {job.customerName || 'Walk-in'}{job.assetInfo ? ` · ${job.assetInfo}` : ''}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-semibold text-espresso-700">{job.technician?.name}</td>
                      <td className="px-5 py-3.5 text-espresso-600">{job.warehouse?.name}</td>
                      <td className="px-5 py-3.5 font-mono font-bold text-espresso-900 tabular-nums">{heldCount}</td>
                      <td className="px-5 py-3.5">
                        <span className={`px-2.5 py-1 rounded-lg border text-[10px] font-extrabold ${JOB_BADGES[job.status] || ''}`}>
                          {job.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                        {!isClosed && (
                          <>
                            <button
                              onClick={() => openActionModal('issue', job)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-brand-50 hover:bg-brand-100 text-brand-700 border border-brand-200 font-bold text-[11px]"
                            >
                              <ArrowUpRight size={12} />
                              Issue
                            </button>
                            {heldCount > 0 && (
                              <>
                                <button
                                  onClick={() => openActionModal('usage', job)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[11px]"
                                >
                                  <CheckCircle2 size={12} />
                                  Used
                                </button>
                                <button
                                  onClick={() => openActionModal('return', job)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-[11px]"
                                >
                                  <RotateCcw size={12} />
                                  Return
                                </button>
                              </>
                            )}
                            {heldCount === 0 && job.parts?.length > 0 && (
                              <button
                                onClick={() => handleCompleteJob(job._id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-bold text-[11px]"
                              >
                                <Check size={12} />
                                Complete
                              </button>
                            )}
                            {job.status === 'OPEN' && (
                              <button
                                onClick={() => handleCancelJob(job._id)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-rose-50 text-rose-700 font-bold text-[11px]"
                              >
                                <XCircle size={12} />
                              </button>
                            )}
                          </>
                        )}
                        <button
                          onClick={() => openDetail(job._id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px]"
                        >
                          <Eye size={12} />
                          Details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Service Job Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-espresso-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 max-w-lg w-full p-6 space-y-4 shadow-editorial-lg">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900">New Repair / Service Job</h2>
              <button onClick={() => setShowCreateModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateJob} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1">Job Title *</label>
                <input
                  required
                  value={createForm.title}
                  onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                  placeholder="e.g. CNC Spindle Bearing Replacement"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Technician Name *</label>
                  <input
                    required
                    value={createForm.technicianName}
                    onChange={(e) => setCreateForm({ ...createForm, technicianName: e.target.value })}
                    placeholder="e.g. Raju Verma"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Parts Warehouse *</label>
                  <select
                    required
                    value={createForm.warehouse}
                    onChange={(e) => setCreateForm({ ...createForm, warehouse: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  >
                    {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Customer</label>
                  <input
                    value={createForm.customerName}
                    onChange={(e) => setCreateForm({ ...createForm, customerName: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Machine / Asset Info</label>
                  <input
                    value={createForm.assetInfo}
                    onChange={(e) => setCreateForm({ ...createForm, assetInfo: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowCreateModal(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs">
                  Cancel
                </button>
                <button disabled={submitting} type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs">
                  Open Job
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Issue / Usage / Return Modal */}
      {actionModal && (
        <div className="fixed inset-0 z-50 bg-espresso-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-editorial-lg">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900">
                {actionModal.mode === 'issue'
                  ? `Issue Parts · ${actionModal.job.jobNumber}`
                  : actionModal.mode === 'usage'
                  ? `Record Parts Used · ${actionModal.job.jobNumber}`
                  : `Return Unused Parts · ${actionModal.job.jobNumber}`}
              </h2>
              <button onClick={() => setActionModal(null)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleActionSubmit} className="space-y-3">
              {actionRows.map((row, idx) => (
                <div key={idx} className="bg-slate-50 p-3 rounded-xl space-y-2">
                  <div className="flex items-center gap-2">
                    {actionModal.mode === 'issue' ? (
                      <select
                        required
                        value={row.product}
                        onChange={(e) => {
                          const prod = products.find((p) => p._id === e.target.value);
                          const next = [...actionRows];
                          next[idx].product = e.target.value;
                          next[idx].trackingMode = prod?.trackingMode || 'QUANTITY';
                          setActionRows(next);
                        }}
                        className="flex-1 px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white"
                      >
                        <option value="">Select spare part...</option>
                        {products.map((p) => <option key={p._id} value={p._id}>{p.name} ({p.sku})</option>)}
                      </select>
                    ) : (
                      <div className="flex-1 text-xs font-bold text-slate-800">
                        {row.name} ({row.sku}) <span className="text-slate-400">· Held: {row.maxQty}</span>
                      </div>
                    )}
                    <input
                      type="number"
                      min="0"
                      max={row.maxQty}
                      step="any"
                      value={row.quantity}
                      onChange={(e) => {
                        const next = [...actionRows];
                        next[idx].quantity = e.target.value;
                        setActionRows(next);
                      }}
                      className="w-24 px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white"
                    />
                  </div>
                  {row.trackingMode === 'SERIAL' && (
                    <input
                      placeholder="Serial numbers (comma separated)"
                      value={row.serialsText}
                      onChange={(e) => {
                        const next = [...actionRows];
                        next[idx].serialsText = e.target.value;
                        setActionRows(next);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                    />
                  )}
                </div>
              ))}

              {actionModal.mode === 'issue' && (
                <button
                  type="button"
                  onClick={() => setActionRows([...actionRows, { product: '', quantity: 1, serialsText: '' }])}
                  className="text-xs font-bold text-indigo-600 hover:underline"
                >
                  + Add Another Part
                </button>
              )}

              {actionModal.mode !== 'issue' && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={markCompleted}
                    onChange={(e) => setMarkCompleted(e.target.checked)}
                    className="rounded border-slate-300 text-indigo-600"
                  />
                  Mark service job COMPLETED if no parts remain with technician
                </label>
              )}

              <input
                placeholder="Notes (optional)"
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setActionModal(null)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs">
                  Cancel
                </button>
                <button disabled={submitting} type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs">
                  Confirm
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {detailJob && (
        <div className="fixed inset-0 z-50 bg-espresso-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-editorial-lg">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">{detailJob.jobNumber} · {detailJob.title}</h2>
                <p className="text-xs text-slate-500">Technician: {detailJob.technician?.name} · Store: {detailJob.warehouse?.name}</p>
              </div>
              <button onClick={() => setDetailJob(null)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-extrabold text-slate-700 uppercase">Parts Reconciliation</p>
              {(detailJob.parts || []).map((p) => (
                <div key={p._id} className="bg-slate-50 p-3 rounded-xl flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-slate-800">{p.product?.name}</div>
                    <div className="text-[11px] text-slate-500">
                      Issued: {p.issuedQuantity} · Used: {p.usedQuantity} · Returned: {p.returnedQuantity}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-indigo-700">Held: {p.unreconciledQuantity}</span>
                </div>
              ))}
            </div>

            {Array.isArray(detailJob.ledgerEntries) && detailJob.ledgerEntries.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-extrabold text-slate-700 uppercase">Linked Stock Ledger Entries</p>
                {detailJob.ledgerEntries.map((le) => (
                  <div key={le._id} className="bg-slate-50 p-2.5 rounded-xl flex items-center justify-between text-xs">
                    <div>
                      <span className="font-mono font-bold text-indigo-700 mr-2">{le.operationType}</span>
                      <span className="font-semibold text-slate-800">{le.product?.name}</span>
                    </div>
                    <span className={`font-mono font-extrabold ${le.quantityChange >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {le.quantityChange > 0 ? `+${le.quantityChange}` : le.quantityChange}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ServiceJobs;
