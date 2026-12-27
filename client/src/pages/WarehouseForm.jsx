import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { ArrowLeft, AlertTriangle, Check, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError, focusFirstError } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import LoadErrorState from '../components/LoadErrorState';
import WarehouseBasicInformation from '../components/warehouse/WarehouseBasicInformation';
import WarehouseAddressFields from '../components/warehouse/WarehouseAddressFields';
import WarehouseOperationalSettings from '../components/warehouse/WarehouseOperationalSettings';
import {
  splitPhoneInput,
  combinePhoneInput,
  validateWarehouseForm,
  getCountryConfig,
} from '../lib/warehouseUtils';

const createInitialForm = () => ({
  name: '',
  code: '',
  warehouseType: 'OTHER',
  manager: '',
  dialCode: '+91',
  phoneBody: '',
  address: {
    country: 'India',
    state: '',
    city: '',
    postalCode: '',
    addressLine1: '',
    addressLine2: '',
  },
  location: '',
  transitLeadTimeDays: 1,
  transferCostPerUnit: 2,
  isActive: true,
});

export default function WarehouseForm() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const formRef = useRef(null);
  const { user, role } = useAuth();
  const isCompanyAdmin =
    role === 'COMPANY_ADMIN' ||
    role === 'ADMIN' ||
    user?.role === 'COMPANY_ADMIN' ||
    user?.role === 'ADMIN';

  const [form, setForm] = useState(createInitialForm);
  const [initialSnapshot, setInitialSnapshot] = useState('');
  const [autoGenerateCode, setAutoGenerateCode] = useState(!isEdit);
  const [nextCodePreview, setNextCodePreview] = useState('WH-GEN-001');
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState(null);
  const [isArchived, setIsArchived] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);

  const isDirty = Boolean(initialSnapshot) && JSON.stringify({ form, autoGenerateCode }) !== initialSnapshot;

  const fetchMembers = useCallback(async () => {
    try {
      const res = await api.get('/companies/members');
      setMembers(Array.isArray(res.data) ? res.data : []);
    } catch {
      setMembers([]);
    }
  }, []);

  const fetchWarehouse = useCallback(async () => {
    if (!id) {
      setInitialSnapshot(JSON.stringify({ form: createInitialForm(), autoGenerateCode: true }));
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.get(`/warehouses/${id}`);
      const wh = res.data;
      const addr = {
        country: wh.address?.country || 'India',
        state: wh.address?.state || '',
        city: wh.address?.city || '',
        postalCode: wh.address?.postalCode || '',
        addressLine1: wh.address?.addressLine1 || '',
        addressLine2: wh.address?.addressLine2 || '',
      };
      const countryCfg = getCountryConfig(addr.country);
      const { dialCode, phoneBody } = splitPhoneInput(wh.contactNumber || '', countryCfg.dialCode);

      const loaded = {
        name: wh.name || '',
        code: wh.code || '',
        warehouseType: wh.warehouseType || 'OTHER',
        manager: wh.manager?._id || wh.manager || '',
        dialCode,
        phoneBody,
        address: addr,
        location: wh.location || '',
        transitLeadTimeDays: wh.transitLeadTimeDays ?? 1,
        transferCostPerUnit: wh.transferCostPerUnit ?? 2,
        isActive: wh.isActive !== undefined ? Boolean(wh.isActive) : true,
      };
      setForm(loaded);
      setIsArchived(Boolean(wh.isArchived));
      setAutoGenerateCode(false);
      setInitialSnapshot(JSON.stringify({ form: loaded, autoGenerateCode: false }));
    } catch (err) {
      setLoadError(parseApiError(err, { fallback: 'Could not load warehouse details.' }));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchMembers();
    fetchWarehouse();
  }, [fetchMembers, fetchWarehouse]);

  // Live preview of automatic warehouse code on create
  useEffect(() => {
    if (isEdit || !autoGenerateCode) return;
    let cancelled = false;
    setLoadingPreview(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.get('/warehouses/next-code', {
          params: {
            country: form.address.country || 'India',
            state: form.address.state || '',
          },
        });
        if (!cancelled && res.data?.code) {
          setNextCodePreview(res.data.code);
        }
      } catch {
        // Keep previous preview on transient error
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isEdit, autoGenerateCode, form.address.country, form.address.state]);

  // Warn on tab close/reload if unsaved changes exist
  useEffect(() => {
    const handleBeforeUnload = (e) => {
      if (!isDirty || submitting) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty, submitting]);

  const clearFieldError = (key) => {
    setFormError('');
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleFieldChange = (field, value) => {
    clearFieldError(field);
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleAddressChange = (addrField, value) => {
    clearFieldError(`address.${addrField}`);
    setForm((prev) => {
      const nextAddr = { ...prev.address, [addrField]: value };
      let nextDial = prev.dialCode;
      if (addrField === 'country') {
        nextAddr.state = '';
        nextDial = getCountryConfig(value).dialCode;
      }
      return {
        ...prev,
        dialCode: nextDial,
        address: nextAddr,
      };
    });
  };

  const handleCancel = () => {
    if (isDirty) {
      setConfirmLeaveOpen(true);
      return;
    }
    navigate('/warehouses');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || isArchived) return;

    const clientErrors = validateWarehouseForm(form, { isEdit, autoGenerateCode });
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setFormError(Object.values(clientErrors)[0]);
      focusFirstError(clientErrors, formRef);
      return;
    }

    const payload = {
      name: form.name.trim().replace(/\s+/g, ' '),
      warehouseType: form.warehouseType,
      manager: form.manager || null,
      contactNumber: combinePhoneInput(form.dialCode, form.phoneBody),
      address: {
        country: form.address.country || 'India',
        state: (form.address.state || '').trim(),
        city: (form.address.city || '').trim(),
        postalCode: (form.address.postalCode || '').trim(),
        addressLine1: (form.address.addressLine1 || '').trim(),
        addressLine2: (form.address.addressLine2 || '').trim(),
      },
      transitLeadTimeDays: Number(form.transitLeadTimeDays),
      transferCostPerUnit: Number(form.transferCostPerUnit),
      isActive: Boolean(form.isActive),
    };

    if (isEdit || !autoGenerateCode) {
      payload.code = form.code.trim().toUpperCase();
    } else {
      payload.autoGenerateCode = true;
    }

    setSubmitting(true);
    setFormError('');
    setFieldErrors({});

    try {
      const response = isEdit
        ? await api.put(`/warehouses/${id}`, payload)
        : await api.post('/warehouses', payload);

      const saved = response.data;
      if (Array.isArray(saved?.warnings) && saved.warnings.length > 0) {
        toast(saved.warnings[0], { icon: 'ℹ️' });
      }
      toast.success(
        isEdit
          ? `Warehouse "${saved.name}" updated.`
          : `Warehouse "${saved.name}" (${saved.code}) created.`
      );
      setInitialSnapshot('');
      navigate(isEdit ? `/warehouses/${id}` : '/warehouses');
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Could not save warehouse. Please review fields.' });
      setFieldErrors(parsed.fieldErrors || {});
      setFormError(parsed.message);
      focusFirstError(parsed.fieldErrors, formRef);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isCompanyAdmin && !loading) {
    return (
      <div className="max-w-3xl mx-auto py-8">
        <LoadErrorState
          title="Administrator Access Required"
          message="Only Company Administrators can create or edit warehouses."
          secondaryAction={
            <Link
              to="/warehouses"
              className="px-4 py-2.5 rounded-xl bg-espresso-900 text-white text-xs font-bold"
            >
              Back to Warehouses
            </Link>
          }
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto space-y-6 animate-pulse">
        <div className="h-10 w-64 bg-espresso-200/70 rounded-xl" />
        <div className="h-64 bg-white rounded-2xl border border-espresso-200" />
        <div className="h-64 bg-white rounded-2xl border border-espresso-200" />
      </div>
    );
  }

  if (loadError) {
    return (
      <LoadErrorState
        title="Unable to Load Warehouse"
        message={loadError.message}
        requestId={loadError.requestId}
        onRetry={fetchWarehouse}
      />
    );
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-fade-in pb-10">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Back to warehouses"
            className="w-10 h-10 rounded-xl bg-white border border-espresso-200 flex items-center justify-center text-espresso-700 hover:bg-espresso-50 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-2xl font-extrabold text-espresso-950 tracking-tight">
              {isEdit ? 'Edit Warehouse' : 'Create Warehouse'}
            </h1>
            <p className="text-xs text-espresso-500">
              {isEdit
                ? 'Update location details, assigned manager, and transfer defaults.'
                : 'Configure a new storage hub, store, or workshop facility.'}
            </p>
          </div>
        </div>
      </div>

      {isArchived && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          <div className="text-xs text-amber-900 space-y-1">
            <p className="font-bold">This warehouse is currently archived.</p>
            <p>Restore it from the Warehouses directory before editing its configuration.</p>
          </div>
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 flex items-center gap-3 text-sm font-semibold text-red-800"
        >
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      <form ref={formRef} onSubmit={handleSubmit} noValidate className="space-y-6">
        <WarehouseBasicInformation
          form={form}
          onChange={handleFieldChange}
          isEdit={isEdit}
          autoGenerateCode={autoGenerateCode}
          onToggleAutoCode={(val) => {
            clearFieldError('code');
            setAutoGenerateCode(val);
          }}
          nextCodePreview={nextCodePreview}
          loadingPreview={loadingPreview}
          members={members}
          errors={fieldErrors}
          disabled={submitting || isArchived}
        />

        <WarehouseAddressFields
          address={form.address}
          legacyLocation={isEdit ? form.location : ''}
          onChangeAddress={handleAddressChange}
          errors={fieldErrors}
          disabled={submitting || isArchived}
        />

        <WarehouseOperationalSettings
          transitLeadTimeDays={form.transitLeadTimeDays}
          transferCostPerUnit={form.transferCostPerUnit}
          onChange={handleFieldChange}
          isEdit={isEdit}
          errors={fieldErrors}
          disabled={submitting || isArchived}
        />

        {/* Single Clean Action Bar */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-2">
          <p className="text-xs text-espresso-500">
            {isDirty ? 'You have unsaved changes.' : 'All fields validated on save.'}
          </p>
          <div className="flex items-center justify-end gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={handleCancel}
              className="h-11 px-5 rounded-xl border border-espresso-200 bg-white text-sm font-bold text-espresso-700 hover:bg-espresso-50 disabled:opacity-50"
            >
              Cancel
            </button>
            {!isArchived && (
              <button
                type="submit"
                disabled={submitting}
                className="h-11 px-6 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold shadow-terracotta inline-flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{isEdit ? 'Saving...' : 'Creating...'}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{isEdit ? 'Save Changes' : 'Create Warehouse'}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </form>

      {/* Unsaved Changes Confirmation Dialog */}
      {confirmLeaveOpen && (
        <div
          className="fixed inset-0 z-50 bg-espresso-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-espresso-200 shadow-editorial-lg max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-espresso-950">Discard unsaved changes?</h3>
            <p className="text-xs text-espresso-600 leading-relaxed">
              You have unsaved changes on this warehouse form. Leaving now will discard them.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmLeaveOpen(false)}
                className="h-9 px-4 rounded-xl border border-espresso-200 text-xs font-bold text-espresso-700 hover:bg-espresso-50"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => navigate('/warehouses')}
                className="h-9 px-4 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700"
              >
                Discard Changes
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
