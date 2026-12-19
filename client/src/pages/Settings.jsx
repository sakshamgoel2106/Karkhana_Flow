import React, { useState, useEffect } from 'react';
import { 
  Building2, Settings as SettingsIcon, Shield, MapPin, 
  CheckCircle, Save, AlertTriangle, Globe, Landmark, 
  HelpCircle, Sliders, FileText, Phone, Mail
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import api from '../lib/api';
import toast from 'react-hot-toast';
import { INDUSTRY_PRESET_LIST, getPresetDefinition, getTrackingModeMeta } from '../config/industryPresets';

const Settings = () => {
  const { user, company, role, refreshUser } = useAuth();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // Form states
  const [name, setName] = useState(company?.name || '');
  const [code, setCode] = useState(company?.code || '');
  const [gstin, setGstin] = useState(company?.gstin || '');
  const [address, setAddress] = useState(company?.address || '');
  const [city, setCity] = useState(company?.city || '');
  const [state, setState] = useState(company?.state || '');
  const [pincode, setPincode] = useState(company?.pincode || '');
  const [phone, setPhone] = useState(company?.phone || '');
  const [email, setEmail] = useState(company?.email || '');

  // Policy Settings
  const [currency, setCurrency] = useState(company?.settings?.currency || 'INR');
  const [timezone, setTimezone] = useState(company?.settings?.timezone || 'Asia/Kolkata');
  const [requireTransferApproval, setRequireTransferApproval] = useState(
    company?.settings?.requireTransferApproval ?? true
  );
  const [lowStockThreshold, setLowStockThreshold] = useState(
    company?.settings?.lowStockThreshold ?? 15
  );
  const [valuationMethod, setValuationMethod] = useState(
    company?.settings?.valuationMethod || 'FIFO'
  );
  const [industryPreset, setIndustryPreset] = useState(
    company?.settings?.industryPreset || 'CUSTOM'
  );

  const selectedPreset = getPresetDefinition(industryPreset);

  const isCompanyAdmin = role === 'COMPANY_ADMIN' || role === 'ADMIN' || user?.role === 'COMPANY_ADMIN' || user?.role === 'ADMIN';

  // Fetch latest company settings on mount
  useEffect(() => {
    const fetchCompanyData = async () => {
      try {
        setLoading(true);
        const res = await api.get('/companies/current');
        if (res.data?.company) {
          const c = res.data.company;
          setName(c.name || '');
          setCode(c.code || '');
          setGstin(c.gstin || '');
          setAddress(c.address || '');
          setCity(c.city || '');
          setState(c.state || '');
          setPincode(c.pincode || '');
          setPhone(c.phone || '');
          setEmail(c.email || '');
          if (c.settings) {
            setCurrency(c.settings.currency || 'INR');
            setTimezone(c.settings.timezone || 'Asia/Kolkata');
            setRequireTransferApproval(c.settings.requireTransferApproval ?? true);
            setLowStockThreshold(c.settings.lowStockThreshold ?? 15);
            setValuationMethod(c.settings.valuationMethod || 'FIFO');
            setIndustryPreset(c.settings.industryPreset || 'CUSTOM');
          }
        }
      } catch (err) {
        console.error('Failed to load company details', err);
      } finally {
        setLoading(false);
      }
    };
    fetchCompanyData();
  }, []);

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    if (!isCompanyAdmin) {
      toast.error('Only Company Admins are authorized to update enterprise settings');
      return;
    }

    try {
      setSaving(true);
      await api.put('/companies/current', {
        name,
        gstin,
        address,
        city,
        state,
        pincode,
        phone,
        email,
        settings: {
          currency,
          timezone,
          requireTransferApproval,
          lowStockThreshold: Number(lowStockThreshold),
          valuationMethod,
          industryPreset,
        }
      });
      await refreshUser?.();
      toast.success('Company settings & enterprise policies saved!');
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-16">
      {/* Header Banner */}
      <div className="bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3D1D14] rounded-3xl p-6 sm:p-8 text-cream shadow-editorial-lg border border-white/10 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-cream">
              Company & Enterprise Settings
            </h1>
            <span className="bg-brand-500/20 text-brand-300 border border-brand-400/30 text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wider font-mono">
              {code}
            </span>
          </div>
          <p className="text-cream/70 text-sm mt-1">
            Configure Indian tax compliance, facility network governance, and automated stock thresholds.
          </p>
        </div>

        {!isCompanyAdmin && (
          <div className="px-3.5 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-300 text-xs font-semibold flex items-center gap-2">
            <AlertTriangle size={15} /> Read-Only Mode (Company Admin Privilege Required)
          </div>
        )}
      </div>

      <form onSubmit={handleSaveSettings} className="space-y-8">
        {/* Section 1: Indian Business Registration & Headquarters */}
        <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-espresso-100">
            <div className="p-2.5 rounded-xl bg-brand-50 text-brand-600 border border-brand-200">
              <Landmark size={22} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-espresso-900">Legal Entity & Tax Information</h2>
              <p className="text-xs text-espresso-500">Official Indian registration details for invoicing & stock transfer e-way bills</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="sm:col-span-2 p-4 rounded-2xl bg-espresso-50/80 border border-espresso-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700">
                    Industry Preset
                  </label>
                  <p className="text-[11px] text-espresso-500 mt-0.5">
                    Sets recommended policy defaults while allowing each product to choose its own tracking method.
                  </p>
                </div>
                {isCompanyAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setLowStockThreshold(selectedPreset.defaults.lowStockThreshold);
                      setRequireTransferApproval(selectedPreset.defaults.requireTransferApproval);
                      toast.success(`Loaded ${selectedPreset.label} recommended defaults below. Click Save to persist.`);
                    }}
                    className="text-xs font-bold bg-brand-50 hover:bg-brand-100 text-brand-700 border border-brand-200 px-3 py-1.5 rounded-xl transition-colors"
                  >
                    Load Preset Defaults into Form
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                <select
                  value={industryPreset}
                  onChange={(e) => setIndustryPreset(e.target.value)}
                  disabled={!isCompanyAdmin}
                  className="w-full px-4 py-2.5 bg-[#FFFDF9] border border-espresso-200 rounded-xl text-sm font-semibold text-espresso-900 disabled:opacity-60"
                >
                  {INDUSTRY_PRESET_LIST.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.label} — {p.tagline}
                    </option>
                  ))}
                </select>

                <div className="bg-[#FFFDF9] rounded-xl border border-espresso-200 p-3 text-xs space-y-1.5">
                  <div className="font-bold text-espresso-900">{selectedPreset.label} Recommended Baseline:</div>
                  <div className="text-[11px] text-espresso-600">{selectedPreset.notes}</div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <span className="px-2 py-0.5 rounded bg-espresso-100 text-espresso-700 font-semibold text-[10px]">
                      Threshold: {selectedPreset.defaults.lowStockThreshold}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-espresso-100 text-espresso-700 font-semibold text-[10px]">
                      Transfer Approval: {selectedPreset.defaults.requireTransferApproval ? 'Required' : 'Optional'}
                    </span>
                    {selectedPreset.recommendedTrackingModes.map((m) => {
                      const meta = getTrackingModeMeta(m);
                      return (
                        <span
                          key={m}
                          className={`px-2 py-0.5 rounded font-semibold text-[10px] ${
                            meta.readyForDailyUse ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {meta.shortLabel}: {meta.readyForDailyUse ? 'Ready' : 'Planned'}
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Changing your industry preset never modifies existing products, balances, FIFO layers, or historical ledger entries.
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-2">
                Registered Company Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!isCompanyAdmin}
                className="w-full px-4 py-2.5 bg-espresso-50 border border-espresso-200 rounded-xl focus:bg-[#FFFDF9] focus:outline-none focus:ring-2 focus:ring-brand-500 text-espresso-900 font-medium text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-2">
                Company Identifier Code
              </label>
              <input
                type="text"
                value={code}
                disabled
                className="w-full px-4 py-2.5 bg-espresso-100 border border-espresso-200 rounded-xl font-mono text-espresso-600 text-sm font-semibold cursor-not-allowed"
              />
              <span className="text-[11px] text-espresso-400 mt-1 block">Assigned during tenant organization setup.</span>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-2">
                GSTIN (Goods and Services Tax ID)
              </label>
              <input
                type="text"
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                disabled={!isCompanyAdmin}
                placeholder="e.g. 27ABCDE1234F1Z5"
                maxLength={15}
                className="w-full px-4 py-2.5 bg-espresso-50 border border-espresso-200 rounded-xl focus:bg-[#FFFDF9] focus:outline-none focus:ring-2 focus:ring-brand-500 text-espresso-900 font-mono font-semibold text-sm disabled:opacity-60"
              />
              <span className="text-[11px] text-espresso-400 mt-1 block">15-digit PAN-based Indian GST identifier.</span>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
                Headquarters Address
              </label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                disabled={!isCompanyAdmin}
                placeholder="Street address, building, or industrial area"
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 text-gray-900 text-sm disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-3 gap-3 sm:col-span-2">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">City</label>
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  disabled={!isCompanyAdmin}
                  className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">State</label>
                <input
                  type="text"
                  value={state}
                  onChange={(e) => setState(e.target.value)}
                  disabled={!isCompanyAdmin}
                  className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">PIN Code</label>
                <input
                  type="text"
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value)}
                  disabled={!isCompanyAdmin}
                  className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
                Operations Contact Phone
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  disabled={!isCompanyAdmin}
                  className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm"
                />
                <Phone size={15} className="absolute left-3 top-3 text-gray-400" />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
                Operations Email
              </label>
              <div className="relative">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={!isCompanyAdmin}
                  className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm"
                />
                <Mail size={15} className="absolute left-3 top-3 text-gray-400" />
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Supply Chain Policies & Inventory Governance */}
        <div className="bg-[#FFFDF9] rounded-2xl shadow-editorial border border-espresso-200/80 p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-3 pb-4 border-b border-espresso-200/70">
            <div className="p-2.5 rounded-xl bg-brand-50 text-brand-600 border border-brand-200/60">
              <Sliders size={22} />
            </div>
            <div>
              <h2 className="text-lg font-bold text-espresso-900">Operational Policies & Guardrails</h2>
              <p className="text-xs text-espresso-500">Governance policies for multi-warehouse transfers and valuation models</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="sm:col-span-2 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-gray-700">
                    Industry Preset
                  </label>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    Sets recommended policy defaults while allowing each product to choose its own tracking method.
                  </p>
                </div>
                {isCompanyAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setLowStockThreshold(selectedPreset.defaults.lowStockThreshold);
                      setRequireTransferApproval(selectedPreset.defaults.requireTransferApproval);
                      toast.success(`Loaded ${selectedPreset.label} recommended defaults below. Click Save to persist.`);
                    }}
                    className="text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 px-3 py-1.5 rounded-lg transition-colors"
                  >
                    Load Preset Defaults into Form
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                <select
                  value={industryPreset}
                  onChange={(e) => setIndustryPreset(e.target.value)}
                  disabled={!isCompanyAdmin}
                  className="w-full px-4 py-2.5 bg-[#FFFDF9] border border-espresso-200 rounded-xl text-sm font-semibold text-espresso-900 disabled:opacity-60"
                >
                  {INDUSTRY_PRESET_LIST.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.label} — {p.tagline}
                    </option>
                  ))}
                </select>

                <div className="bg-[#FFFDF9] rounded-xl border border-espresso-200 p-3 text-xs space-y-1.5">
                  <div className="font-bold text-espresso-900">{selectedPreset.label} Recommended Baseline:</div>
                  <div className="text-[11px] text-espresso-600">{selectedPreset.notes}</div>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <span className="px-2 py-0.5 rounded bg-espresso-100 text-espresso-700 font-semibold text-[10px]">
                      Threshold: {selectedPreset.defaults.lowStockThreshold}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-espresso-100 text-espresso-700 font-semibold text-[10px]">
                      Transfer Approval: {selectedPreset.defaults.requireTransferApproval ? 'Required' : 'Optional'}
                    </span>
                    {selectedPreset.recommendedTrackingModes.map((m) => {
                      const meta = getTrackingModeMeta(m);
                      return (
                        <span
                          key={m}
                          className={`px-2 py-0.5 rounded font-semibold text-[10px] ${
                            meta.readyForDailyUse ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {meta.shortLabel}: {meta.readyForDailyUse ? 'Ready' : 'Planned'}
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Changing your industry preset never modifies existing products, balances, FIFO layers, or historical ledger entries.
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
                Default Currency
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                disabled={!isCompanyAdmin}
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-800"
              >
                <option value="INR">INR (₹) - Indian Rupee</option>
                <option value="USD">USD ($) - US Dollar</option>
                <option value="EUR">EUR (€) - Euro</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
                Operating Timezone
              </label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                disabled={!isCompanyAdmin}
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-800"
              >
                <option value="Asia/Kolkata">Asia/Kolkata (IST - UTC+05:30)</option>
                <option value="UTC">UTC (Coordinated Universal Time)</option>
                <option value="America/New_York">America/New_York (EST)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
                Inventory Valuation Methodology
              </label>
              <select
                value={valuationMethod}
                onChange={(e) => setValuationMethod(e.target.value)}
                disabled={!isCompanyAdmin}
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-semibold text-gray-800"
              >
                <option value="FIFO">FIFO (First-In-First-Out Perpetual Cost Layers)</option>
              </select>
              <span className="text-[11px] text-gray-400 mt-1 block">
                KarkhanaFlow consumes oldest batches first with full batch layer lineage.
              </span>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
                Network Low-Stock Alert Threshold
              </label>
              <input
                type="number"
                min="1"
                value={lowStockThreshold}
                onChange={(e) => setLowStockThreshold(e.target.value)}
                disabled={!isCompanyAdmin}
                className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-medium"
              />
              <span className="text-[11px] text-gray-400 mt-1 block">
                Minimum units before SKU is flagged in AI Reorder alerts.
              </span>
            </div>

            {/* Toggle: Require Transfer Approval */}
            <div className="sm:col-span-2 p-4 rounded-xl bg-gray-50 border border-gray-200 flex items-center justify-between">
              <div>
                <p className="font-bold text-sm text-gray-900">
                  Mandatory Inter-Warehouse Transfer Approval
                </p>
                <p className="text-xs text-gray-500 mt-0.5">
                  When enabled, all stock transfers between hubs must be reviewed and approved by a Manager or Company Admin before stock moves out.
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireTransferApproval}
                  onChange={(e) => setRequireTransferApproval(e.target.checked)}
                  disabled={!isCompanyAdmin}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-espresso-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-espresso-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-brand-600"></div>
              </label>
            </div>
          </div>
        </div>

        {/* Save Bar */}
        {isCompanyAdmin && (
          <div className="flex justify-end gap-4 items-center pt-2">
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-2 px-8 py-3 bg-gradient-to-r from-brand-600 to-brand-700 hover:from-brand-500 hover:to-brand-600 text-cream-50 font-bold rounded-xl shadow-terracotta transition-all disabled:opacity-50"
            >
              <Save size={18} />
              {saving ? 'Saving Changes...' : 'Save Enterprise Settings'}
            </button>
          </div>
        )}
      </form>
    </div>
  );
};

export default Settings;
