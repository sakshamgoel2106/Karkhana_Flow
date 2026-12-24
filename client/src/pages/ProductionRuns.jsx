import React, { useState, useEffect } from 'react';
import {
  Factory, Plus, Play, XCircle, Layers,
  Trash2, Eye, ArrowRight, X
} from 'lucide-react';
import api from '../lib/api';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';

const STATUS_BADGE = {
  DRAFT: 'bg-amber-50 text-amber-700 border-amber-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CANCELLED: 'bg-rose-50 text-rose-700 border-rose-200',
};

const ProductionRuns = ({ defaultTab = 'runs' }) => {
  const { role, user } = useAuth();
  const isManager = ['COMPANY_ADMIN', 'ADMIN', 'MANAGER'].includes(role || user?.role);

  const [activeTab, setActiveTab] = useState(defaultTab);
  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);
  const [boms, setBoms] = useState([]);
  const [runs, setRuns] = useState([]);
  const [products, setProducts] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);

  const [showBomModal, setShowBomModal] = useState(false);
  const [bomForm, setBomForm] = useState({
    code: '',
    name: '',
    finishedProduct: '',
    outputQuantity: 1,
    notes: '',
    components: [{ product: '', quantityPerBatch: 1, expectedWastagePercent: 0 }],
  });

  const [showRunModal, setShowRunModal] = useState(false);
  const [runForm, setRunForm] = useState({
    bom: '',
    rawMaterialWarehouse: '',
    finishedGoodsWarehouse: '',
    plannedOutputQuantity: 1,
    actualOutputQuantity: 1,
    materials: [],
    fgSerialsText: '',
    fgLotNumber: '',
    fgExpiryDate: '',
    notes: '',
  });

  const [detailRun, setDetailRun] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [bomRes, runRes, prodRes, whRes] = await Promise.all([
        api.get('/production/boms'),
        api.get('/production/runs'),
        api.get('/products'),
        api.get('/warehouses'),
      ]);
      setBoms(bomRes.data || []);
      setRuns(runRes.data || []);
      setProducts(prodRes.data || []);
      setWarehouses(whRes.data || []);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load production workspace');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const getProductById = (id) => products.find((p) => String(p._id) === String(id));

  const recomputeRunMaterials = (bomId, plannedQty) => {
    const bom = boms.find((b) => b._id === bomId);
    if (!bom) return [];
    const scale = Math.max(0.0001, Number(plannedQty) || 1) / (bom.outputQuantity || 1);
    return (bom.components || []).map((c) => {
      const planned = Number((c.quantityPerBatch * scale).toFixed(4));
      const waste = Number(((planned * (c.expectedWastagePercent || 0)) / 100).toFixed(4));
      return {
        product: c.product?._id || c.product,
        name: c.product?.name || 'Component',
        sku: c.product?.sku || '',
        trackingMode: c.product?.trackingMode || 'QUANTITY',
        plannedQuantity: planned,
        consumedQuantity: planned,
        wastageQuantity: waste,
        serialsText: '',
        wastageSerialsText: '',
      };
    });
  };

  const handleBomSelectInRun = (bomId) => {
    const bom = boms.find((b) => b._id === bomId);
    const outQty = bom?.outputQuantity || 1;
    setRunForm((prev) => ({
      ...prev,
      bom: bomId,
      plannedOutputQuantity: outQty,
      actualOutputQuantity: outQty,
      materials: recomputeRunMaterials(bomId, outQty),
    }));
  };

  const handlePlannedQtyChange = (val) => {
    const qty = Number(val) || 1;
    setRunForm((prev) => ({
      ...prev,
      plannedOutputQuantity: val,
      actualOutputQuantity: val,
      materials: recomputeRunMaterials(prev.bom, qty),
    }));
  };

  const handleCreateBom = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/production/boms', {
        code: bomForm.code || undefined,
        name: bomForm.name,
        finishedProduct: bomForm.finishedProduct,
        outputQuantity: Number(bomForm.outputQuantity),
        notes: bomForm.notes,
        components: bomForm.components.map((c) => ({
          product: c.product,
          quantityPerBatch: Number(c.quantityPerBatch),
          expectedWastagePercent: Number(c.expectedWastagePercent || 0),
        })),
      });
      toast.success('Bill of Materials created');
      setShowBomModal(false);
      setBomForm({
        code: '',
        name: '',
        finishedProduct: '',
        outputQuantity: 1,
        notes: '',
        components: [{ product: '', quantityPerBatch: 1, expectedWastagePercent: 0 }],
      });
      fetchAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create BOM');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateRun = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const selectedBom = boms.find((b) => b._id === runForm.bom);
      const fgProd = getProductById(selectedBom?.finishedProduct?._id || selectedBom?.finishedProduct);
      const fgMode = fgProd?.trackingMode || 'QUANTITY';

      const payload = {
        bom: runForm.bom,
        rawMaterialWarehouse: runForm.rawMaterialWarehouse,
        finishedGoodsWarehouse: runForm.finishedGoodsWarehouse,
        plannedOutputQuantity: Number(runForm.plannedOutputQuantity),
        actualOutputQuantity: Number(runForm.actualOutputQuantity),
        materials: runForm.materials.map((m) => ({
          product: m.product,
          consumedQuantity: Number(m.consumedQuantity),
          wastageQuantity: Number(m.wastageQuantity || 0),
          serialNumbers: m.serialsText
            ? m.serialsText.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)
            : [],
          wastageSerialNumbers: m.wastageSerialsText
            ? m.wastageSerialsText.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)
            : [],
        })),
        finishedGoods: {
          serialNumbers: fgMode === 'SERIAL' && runForm.fgSerialsText
            ? runForm.fgSerialsText.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean)
            : [],
          lotNumber: fgMode === 'LOT_BATCH' ? runForm.fgLotNumber || null : null,
          expiryDate: fgMode === 'LOT_BATCH' ? runForm.fgExpiryDate || null : null,
        },
        notes: runForm.notes,
      };

      await api.post('/production/runs', payload);
      toast.success('Draft production run created');
      setShowRunModal(false);
      fetchAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create production run');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExecuteRun = async (runId) => {
    setSubmitting(true);
    try {
      const res = await api.post(`/production/runs/${runId}/execute`);
      toast.success(`Production run ${res.data.runNumber} committed atomically`);
      if (detailRun?._id === runId) {
        setDetailRun(res.data);
      }
      fetchAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Execution rolled back cleanly');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRun = async (runId) => {
    try {
      await api.put(`/production/runs/${runId}/cancel`);
      toast.success('Draft run cancelled');
      fetchAll();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to cancel run');
    }
  };

  const openRunDetail = async (runId) => {
    try {
      const res = await api.get(`/production/runs/${runId}`);
      setDetailRun(res.data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load run details');
    }
  };

  const selectedBomObj = boms.find((b) => b._id === runForm.bom);
  const selectedFgProduct = getProductById(selectedBomObj?.finishedProduct?._id || selectedBomObj?.finishedProduct);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-brand-50 text-brand-600 border border-brand-200 rounded-2xl">
            <Factory size={24} />
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
              Production &amp; Bills of Materials
            </h1>
            <p className="text-xs sm:text-sm text-espresso-500 font-medium">
              Consume raw materials, record production wastage, and receive finished goods in one atomic transaction.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {isManager && (
            <button
              onClick={() => setShowBomModal(true)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FFFDF9] border border-espresso-200 text-espresso-800 hover:bg-espresso-100 font-bold text-xs shadow-2xs transition-colors"
            >
              <Layers size={16} />
              <span>New BOM</span>
            </button>
          )}
          <button
            onClick={() => {
              const firstBom = boms.find((b) => b.status === 'ACTIVE');
              setRunForm({
                bom: firstBom?._id || '',
                rawMaterialWarehouse: warehouses[0]?._id || '',
                finishedGoodsWarehouse: warehouses[0]?._id || '',
                plannedOutputQuantity: firstBom?.outputQuantity || 1,
                actualOutputQuantity: firstBom?.outputQuantity || 1,
                materials: firstBom ? recomputeRunMaterials(firstBom._id, firstBom.outputQuantity) : [],
                fgSerialsText: '',
                fgLotNumber: '',
                fgExpiryDate: '',
                notes: '',
              });
              setShowRunModal(true);
            }}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream font-bold text-xs shadow-terracotta transition-all"
          >
            <Plus size={16} />
            <span>New Production Run</span>
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-espresso-200 pb-3">
        <button
          onClick={() => setActiveTab('runs')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold transition-colors ${
            activeTab === 'runs' ? 'bg-brand-600 text-cream shadow-2xs' : 'bg-espresso-100 text-espresso-700 hover:bg-espresso-200'
          }`}
        >
          Production Runs ({runs.length})
        </button>
        <button
          onClick={() => setActiveTab('boms')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold transition-colors ${
            activeTab === 'boms' ? 'bg-brand-600 text-cream shadow-2xs' : 'bg-espresso-100 text-espresso-700 hover:bg-espresso-200'
          }`}
        >
          Bills of Materials ({boms.length})
        </button>
      </div>

      {loading ? (
        <div className="bg-[#FFFDF9] rounded-3xl p-12 text-center text-espresso-400 border border-espresso-200 text-xs font-semibold">
          Loading production workspace...
        </div>
      ) : activeTab === 'runs' ? (
        <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
          {runs.length === 0 ? (
            <div className="p-14 text-center">
              <Factory size={40} className="mx-auto text-espresso-300 mb-3" />
              <p className="text-sm font-bold text-espresso-900">No production runs recorded yet</p>
              <p className="text-xs text-espresso-500 mt-1">Create a BOM and run a batch to convert raw materials into finished goods.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[960px]">
                <thead className="bg-espresso-50/80 border-b border-espresso-100 text-[11px] uppercase text-espresso-500 font-extrabold">
                  <tr>
                    <th className="px-5 py-3.5">Run #</th>
                    <th className="px-5 py-3.5">Finished Good</th>
                    <th className="px-5 py-3.5">Stores (Raw → FG)</th>
                    <th className="px-5 py-3.5 text-right">Output</th>
                    <th className="px-5 py-3.5 text-right">Material Cost</th>
                    <th className="px-5 py-3.5">Status</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-espresso-100 font-medium">
                  {runs.map((run) => (
                    <tr key={run._id} className="hover:bg-espresso-50/80">
                      <td className="px-5 py-3.5 font-mono font-extrabold text-brand-700">
                        {run.runNumber}
                        <div className="text-[10px] font-sans text-slate-400 font-semibold">{run.bom?.code || ''}</div>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="font-bold text-slate-900">{run.finishedProduct?.name}</div>
                        <div className="text-[11px] font-mono text-slate-400">{run.finishedProduct?.sku}</div>
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">
                        <span className="font-semibold">{run.rawMaterialWarehouse?.name}</span>
                        <ArrowRight size={12} className="inline mx-1.5 text-slate-400" />
                        <span className="font-semibold">{run.finishedGoodsWarehouse?.name}</span>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono font-bold text-slate-900">
                        {run.actualOutputQuantity}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono font-bold text-slate-700">
                        {run.totalMaterialCost ? `₹${Number(run.totalMaterialCost).toFixed(2)}` : '—'}
                      </td>
                      <td className="px-5 py-3.5">
                        <span className={`px-2.5 py-1 rounded-lg border text-[10px] font-extrabold ${STATUS_BADGE[run.status] || ''}`}>
                          {run.status}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right space-x-2 whitespace-nowrap">
                        {run.status === 'DRAFT' && (
                          <>
                            <button
                              disabled={submitting}
                              onClick={() => handleExecuteRun(run._id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px]"
                            >
                              <Play size={12} />
                              Execute
                            </button>
                            {isManager && (
                              <button
                                onClick={() => handleCancelRun(run._id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px]"
                              >
                                <XCircle size={12} />
                                Cancel
                              </button>
                            )}
                          </>
                        )}
                        <button
                          onClick={() => openRunDetail(run._id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px]"
                        >
                          <Eye size={12} />
                          Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {boms.length === 0 ? (
            <div className="col-span-full bg-[#FFFDF9] rounded-3xl p-12 text-center border border-espresso-200 shadow-editorial">
              <Layers size={36} className="mx-auto text-slate-300 mb-2" />
              <p className="text-sm font-bold text-slate-800">No Bills of Materials defined</p>
            </div>
          ) : (
            boms.map((bom) => (
              <div key={bom._id} className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-2xs space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-[11px] font-extrabold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-md">
                      {bom.code}
                    </span>
                    <h3 className="font-extrabold text-slate-900 mt-1.5">{bom.name}</h3>
                    <p className="text-xs text-slate-500">
                      Builds <span className="font-bold text-slate-800">{bom.outputQuantity}</span> × {bom.finishedProduct?.name} ({bom.finishedProduct?.sku})
                    </p>
                  </div>
                  <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {bom.status}
                  </span>
                </div>
                <div className="border-t border-slate-100 pt-2.5 space-y-1.5">
                  <p className="text-[10px] uppercase tracking-wider font-extrabold text-slate-400">Raw Material Recipe</p>
                  {(bom.components || []).map((c, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs text-slate-700 bg-slate-50 px-3 py-1.5 rounded-xl">
                      <span className="font-semibold">
                        {c.product?.name} <span className="font-mono text-[10px] text-slate-400">({c.product?.sku})</span>
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {c.quantityPerBatch} {c.expectedWastagePercent > 0 ? `(+${c.expectedWastagePercent}% waste)` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Create BOM Modal */}
      {showBomModal && (
        <div className="fixed inset-0 z-50 bg-espresso-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-editorial-lg">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900">Create Bill of Materials</h2>
              <button onClick={() => setShowBomModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateBom} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">BOM Name *</label>
                  <input
                    required
                    value={bomForm.name}
                    onChange={(e) => setBomForm({ ...bomForm, name: e.target.value })}
                    placeholder="e.g. Motor Controller Assembly"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Code (optional)</label>
                  <input
                    value={bomForm.code}
                    onChange={(e) => setBomForm({ ...bomForm, code: e.target.value })}
                    placeholder="Auto-generated if empty"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Finished Product *</label>
                  <select
                    required
                    value={bomForm.finishedProduct}
                    onChange={(e) => setBomForm({ ...bomForm, finishedProduct: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  >
                    <option value="">Select finished SKU...</option>
                    {products.map((p) => (
                      <option key={p._id} value={p._id}>{p.name} ({p.sku})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Batch Output Qty *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={bomForm.outputQuantity}
                    onChange={(e) => setBomForm({ ...bomForm, outputQuantity: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold text-slate-700">Raw Material Components</label>
                  <button
                    type="button"
                    onClick={() => setBomForm({
                      ...bomForm,
                      components: [...bomForm.components, { product: '', quantityPerBatch: 1, expectedWastagePercent: 0 }],
                    })}
                    className="text-xs font-bold text-indigo-600 hover:underline"
                  >
                    + Add Material
                  </button>
                </div>
                {bomForm.components.map((comp, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2.5 rounded-xl">
                    <select
                      required
                      value={comp.product}
                      onChange={(e) => {
                        const next = [...bomForm.components];
                        next[idx].product = e.target.value;
                        setBomForm({ ...bomForm, components: next });
                      }}
                      className="col-span-6 px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white"
                    >
                      <option value="">Select material...</option>
                      {products.map((p) => (
                        <option key={p._id} value={p._id}>{p.name} ({p.sku})</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0.001"
                      step="any"
                      required
                      placeholder="Qty"
                      value={comp.quantityPerBatch}
                      onChange={(e) => {
                        const next = [...bomForm.components];
                        next[idx].quantityPerBatch = e.target.value;
                        setBomForm({ ...bomForm, components: next });
                      }}
                      className="col-span-3 px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white"
                    />
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="any"
                      placeholder="Waste %"
                      value={comp.expectedWastagePercent}
                      onChange={(e) => {
                        const next = [...bomForm.components];
                        next[idx].expectedWastagePercent = e.target.value;
                        setBomForm({ ...bomForm, components: next });
                      }}
                      className="col-span-2 px-2.5 py-2 rounded-lg border border-slate-200 text-xs bg-white"
                    />
                    {bomForm.components.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setBomForm({
                          ...bomForm,
                          components: bomForm.components.filter((_, i) => i !== idx),
                        })}
                        className="col-span-1 text-rose-500 flex justify-center"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowBomModal(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs">
                  Cancel
                </button>
                <button disabled={submitting} type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs">
                  Save BOM
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Run Modal */}
      {showRunModal && (
        <div className="fixed inset-0 z-50 bg-espresso-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-editorial-lg">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900">New Production Run</h2>
              <button onClick={() => setShowRunModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCreateRun} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-600 mb-1">Bill of Materials *</label>
                  <select
                    required
                    value={runForm.bom}
                    onChange={(e) => handleBomSelectInRun(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  >
                    <option value="">Select active BOM...</option>
                    {boms.filter((b) => b.status === 'ACTIVE').map((b) => (
                      <option key={b._id} value={b._id}>{b.code} — {b.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Raw Material Store *</label>
                  <select
                    required
                    value={runForm.rawMaterialWarehouse}
                    onChange={(e) => setRunForm({ ...runForm, rawMaterialWarehouse: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  >
                    {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Finished Goods Store *</label>
                  <select
                    required
                    value={runForm.finishedGoodsWarehouse}
                    onChange={(e) => setRunForm({ ...runForm, finishedGoodsWarehouse: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  >
                    {warehouses.map((w) => <option key={w._id} value={w._id}>{w.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Planned Output Qty *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={runForm.plannedOutputQuantity}
                    onChange={(e) => handlePlannedQtyChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Actual Output Qty *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={runForm.actualOutputQuantity}
                    onChange={(e) => setRunForm({ ...runForm, actualOutputQuantity: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                  />
                </div>
              </div>

              {selectedFgProduct?.trackingMode === 'SERIAL' && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Finished Serial Numbers ({runForm.actualOutputQuantity} required, comma/newline separated)
                  </label>
                  <textarea
                    rows={2}
                    value={runForm.fgSerialsText}
                    onChange={(e) => setRunForm({ ...runForm, fgSerialsText: e.target.value })}
                    placeholder="CTRL-SN-101, CTRL-SN-102"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                  />
                </div>
              )}

              {selectedFgProduct?.trackingMode === 'LOT_BATCH' && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Finished Lot #</label>
                    <input
                      value={runForm.fgLotNumber}
                      onChange={(e) => setRunForm({ ...runForm, fgLotNumber: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Finished Expiry Date</label>
                    <input
                      type="date"
                      value={runForm.fgExpiryDate}
                      onChange={(e) => setRunForm({ ...runForm, fgExpiryDate: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
                    />
                  </div>
                </div>
              )}

              {runForm.materials.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-extrabold text-slate-700">Raw Material Consumption &amp; Wastage</p>
                  {runForm.materials.map((m, idx) => (
                    <div key={m.product} className="bg-slate-50 p-3 rounded-xl space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                        <span>{m.name} ({m.sku})</span>
                        <span className="text-[10px] font-mono text-slate-500">Tracking: {m.trackingMode}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Consumed Qty</label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={m.consumedQuantity}
                            onChange={(e) => {
                              const next = [...runForm.materials];
                              next[idx].consumedQuantity = e.target.value;
                              setRunForm({ ...runForm, materials: next });
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 mb-0.5">Wastage Qty</label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={m.wastageQuantity}
                            onChange={(e) => {
                              const next = [...runForm.materials];
                              next[idx].wastageQuantity = e.target.value;
                              setRunForm({ ...runForm, materials: next });
                            }}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs bg-white"
                          />
                        </div>
                      </div>
                      {m.trackingMode === 'SERIAL' && (
                        <input
                          placeholder="Consumed serial numbers (comma separated)"
                          value={m.serialsText}
                          onChange={(e) => {
                            const next = [...runForm.materials];
                            next[idx].serialsText = e.target.value;
                            setRunForm({ ...runForm, materials: next });
                          }}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-mono bg-white"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowRunModal(false)} className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold text-xs">
                  Cancel
                </button>
                <button disabled={submitting} type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold text-xs">
                  Create Draft Run
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Detail Modal */}
      {detailRun && (
        <div className="fixed inset-0 z-50 bg-espresso-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-editorial-lg">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">{detailRun.runNumber}</h2>
                <p className="text-xs text-slate-500">
                  {detailRun.finishedProduct?.name} · Output: {detailRun.actualOutputQuantity} · Unit Cost: ₹{Number(detailRun.finishedGoods?.unitCost || 0).toFixed(2)}
                </p>
              </div>
              <button onClick={() => setDetailRun(null)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-extrabold text-slate-700 uppercase">Consumed Materials &amp; Wastage</p>
              {(detailRun.materials || []).map((m) => (
                <div key={m._id} className="bg-slate-50 p-3 rounded-xl flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold text-slate-800">{m.product?.name}</div>
                    <div className="text-[11px] text-slate-500">
                      Consumed: {m.consumedQuantity} · Wastage: {m.wastageQuantity} · FIFO Cost: ₹{Number(m.fifoConsumedCost || 0).toFixed(2)}
                    </div>
                  </div>
                  <span className="font-mono font-bold text-slate-900">-{m.totalDeductedQuantity}</span>
                </div>
              ))}
            </div>

            {Array.isArray(detailRun.ledgerEntries) && detailRun.ledgerEntries.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-extrabold text-slate-700 uppercase">Linked Stock Ledger Entries</p>
                {detailRun.ledgerEntries.map((le) => (
                  <div key={le._id} className="bg-slate-50 p-2.5 rounded-xl flex items-center justify-between text-xs">
                    <div>
                      <span className="font-mono font-bold text-indigo-700 mr-2">{le.operationType}</span>
                      <span className="font-semibold text-slate-800">{le.product?.name}</span>
                      <span className="text-slate-400 ml-2">({le.warehouse?.name})</span>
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

export default ProductionRuns;
