import React, { useState, useEffect, useRef } from 'react';
import { X, Check, Loader2, AlertTriangle, ChevronDown, ChevronRight } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { parseApiError, focusFirstError } from '../lib/api';
import SupplierBasicInformation from './supplier/SupplierBasicInformation';
import SupplierAddressFields from './supplier/SupplierAddressFields';
import SupplierPaymentSettings from './supplier/SupplierPaymentSettings';
import {
  getCountryConfig,
  splitPhoneInput,
  combinePhoneInput,
  resolveTermOptionKey,
  parseTermOptionKey,
  validateSupplierForm,
  DIAL_CODES,
} from '../lib/supplierUtils';

const createEmptySupplierForm = () => ({
  name: '',
  code: '',
  contactPerson: '',
  dialCode: '+91',
  phoneBody: '',
  email: '',
  gstin: '',
  addressDetails: {
    country: 'India',
    state: '',
    city: '',
    postalCode: '',
    addressLine1: '',
    addressLine2: '',
  },
  legacyAddress: '',
  termOptionKey: 'NET_30',
  customDays: 30,
  leadTimeDays: '',
  preferredPaymentMethod: '',
  status: 'ACTIVE',
  notes: '',
});

const hydrateFormFromSupplier = (supplier) => {
  if (!supplier) return createEmptySupplierForm();
  const addr = {
    country: supplier.addressDetails?.country || 'India',
    state: supplier.addressDetails?.state || '',
    city: supplier.addressDetails?.city || '',
    postalCode: supplier.addressDetails?.postalCode || '',
    addressLine1: supplier.addressDetails?.addressLine1 || '',
    addressLine2: supplier.addressDetails?.addressLine2 || '',
  };
  const cfg = getCountryConfig(addr.country);
  const { dialCode, phoneBody } = splitPhoneInput(supplier.phone || '', cfg.dialCode);
  const termKey = resolveTermOptionKey(supplier.paymentTermsType, supplier.paymentTermsDays);
  return {
    name: supplier.name || '',
    code: supplier.code || '',
    contactPerson: supplier.contactPerson || '',
    dialCode,
    phoneBody,
    email: supplier.email || '',
    gstin: supplier.gstin || '',
    addressDetails: addr,
    legacyAddress: supplier.address || '',
    termOptionKey: termKey,
    customDays: supplier.paymentTermsDays ?? 30,
    leadTimeDays:
      supplier.leadTimeDays !== null && supplier.leadTimeDays !== undefined
        ? String(supplier.leadTimeDays)
        : '',
    preferredPaymentMethod: supplier.preferredPaymentMethod || '',
    status: supplier.status || 'ACTIVE',
    notes: supplier.notes || '',
  };
};

export default function SupplierFormModal({
  isOpen,
  mode = 'full', // 'full' | 'quick'
  supplier = null,
  initialName = '',
  returnFocusRef = null,
  onClose,
  onSaved,
}) {
  const isEdit = Boolean(supplier?._id);
  const isQuickCreate = !isEdit && mode === 'quick';
  const modalRef = useRef(null);
  const formRef = useRef(null);

  const [form, setForm] = useState(createEmptySupplierForm);
  const [initialSnapshot, setInitialSnapshot] = useState('');
  const [nextCodePreview, setNextCodePreview] = useState('');

  const [quickExtraExpanded, setQuickExtraExpanded] = useState(false);
  const [addressExpanded, setAddressExpanded] = useState(false);
  const [paymentExpanded, setPaymentExpanded] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  const isDirty = Boolean(initialSnapshot) && JSON.stringify(form) !== initialSnapshot;

  useEffect(() => {
    if (!isOpen) {
      setForm(createEmptySupplierForm());
      setInitialSnapshot('');
      setFieldErrors({});
      setFormError('');
      setConfirmDiscardOpen(false);
      setSubmitting(false);
      setQuickExtraExpanded(false);
      setAddressExpanded(false);
      setPaymentExpanded(false);
      return;
    }

    const hydrated = hydrateFormFromSupplier(supplier);
    if (!supplier?._id && initialName) {
      hydrated.name = initialName;
    }
    setForm(hydrated);
    setInitialSnapshot(JSON.stringify(hydrated));
    setFieldErrors({});
    setFormError('');
    setConfirmDiscardOpen(false);
    setQuickExtraExpanded(false);

    const hasAddr = Boolean(
      supplier?.addressDetails?.city ||
        supplier?.addressDetails?.state ||
        supplier?.addressDetails?.postalCode ||
        supplier?.addressDetails?.addressLine1 ||
        supplier?.address
    );
    const hasPaymentCustom = Boolean(
      supplier &&
        ((supplier.leadTimeDays !== null && supplier.leadTimeDays !== undefined) ||
          supplier.preferredPaymentMethod ||
          supplier.paymentTermsType !== 'NET' ||
          Number(supplier.paymentTermsDays ?? 30) !== 30 ||
          supplier.notes)
    );
    setAddressExpanded(hasAddr);
    setPaymentExpanded(hasPaymentCustom);

    if (!supplier?._id) {
      api
        .get('/suppliers/next-code')
        .then((res) => {
          if (res.data?.code) setNextCodePreview(res.data.code);
        })
        .catch(() => {});
    } else {
      setNextCodePreview('');
    }
  }, [isOpen, supplier, initialName]);

  const closeAndRestoreFocus = () => {
    onClose();
    if (returnFocusRef?.current) {
      setTimeout(() => returnFocusRef.current?.focus(), 40);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const focusTimer = setTimeout(() => {
      const nameInput = modalRef.current?.querySelector('#supplier-name');
      nameInput?.focus();
    }, 30);

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (confirmDiscardOpen) {
          setConfirmDiscardOpen(false);
          return;
        }
        if (!submitting) {
          if (isDirty) setConfirmDiscardOpen(true);
          else closeAndRestoreFocus();
        }
      } else if (e.key === 'Tab' && modalRef.current) {
        const focusable = modalRef.current.querySelectorAll(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, isDirty, submitting, confirmDiscardOpen]);

  if (!isOpen) return null;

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
    if (field === 'termOptionKey') clearFieldError('paymentTermsDays');
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleAddressChange = (addrField, value) => {
    clearFieldError(`addressDetails.${addrField}`);
    setForm((prev) => {
      const nextAddr = { ...prev.addressDetails, [addrField]: value };
      let nextDial = prev.dialCode;
      if (addrField === 'country') {
        nextAddr.state = '';
        nextDial = getCountryConfig(value).dialCode;
      }
      return { ...prev, dialCode: nextDial, addressDetails: nextAddr };
    });
  };

  const requestClose = () => {
    if (submitting) return;
    if (isDirty) setConfirmDiscardOpen(true);
    else closeAndRestoreFocus();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (submitting) return;

    const { errors, sections } = validateSupplierForm(form);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setFormError(Object.values(errors)[0]);
      if (isQuickCreate && (sections.address || sections.payment || errors.email)) {
        setQuickExtraExpanded(true);
      }
      if (sections.address) setAddressExpanded(true);
      if (sections.payment) setPaymentExpanded(true);
      setTimeout(() => focusFirstError(errors, formRef), 40);
      return;
    }

    const { paymentTermsType, paymentTermsDays } = parseTermOptionKey(
      form.termOptionKey,
      form.customDays
    );

    const payload = {
      name: form.name.trim().replace(/\s+/g, ' '),
      code: form.code.trim().toUpperCase(),
      contactPerson: form.contactPerson.trim(),
      phone: combinePhoneInput(form.dialCode, form.phoneBody),
      email: form.email.trim(),
      gstin: form.gstin.trim().toUpperCase(),
      addressDetails: {
        country: form.addressDetails.country || 'India',
        state: (form.addressDetails.state || '').trim(),
        city: (form.addressDetails.city || '').trim(),
        postalCode: (form.addressDetails.postalCode || '').trim(),
        addressLine1: (form.addressDetails.addressLine1 || '').trim(),
        addressLine2: (form.addressDetails.addressLine2 || '').trim(),
      },
      paymentTermsType,
      paymentTermsDays,
      leadTimeDays:
        form.leadTimeDays === '' || form.leadTimeDays === null
          ? null
          : Number(form.leadTimeDays),
      preferredPaymentMethod: form.preferredPaymentMethod || '',
      notes: form.notes.trim(),
    };

    if (supplier?.status !== 'ARCHIVED') {
      payload.status = form.status;
    }

    setSubmitting(true);
    setFormError('');
    setFieldErrors({});

    try {
      const res = isEdit
        ? await api.put(`/suppliers/${supplier._id}`, payload)
        : await api.post('/suppliers', payload);

      toast.success(
        isEdit
          ? `Supplier "${res.data.name}" updated.`
          : `Supplier "${res.data.name}" added (${res.data.code || 'Saved'}).`
      );
      setInitialSnapshot('');
      if (onSaved) onSaved(res.data, isEdit);
      closeAndRestoreFocus();
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Could not save supplier. Check your entries.' });
      const errs = parsed.fieldErrors || {};
      setFieldErrors(errs);
      setFormError(parsed.message);
      if (isQuickCreate && (errs.email || Object.keys(errs).some((k) => k.startsWith('addressDetails') || ['leadTimeDays', 'paymentTermsDays', 'notes'].includes(k)))) {
        setQuickExtraExpanded(true);
      }
      if (Object.keys(errs).some((k) => k.startsWith('addressDetails'))) setAddressExpanded(true);
      if (Object.keys(errs).some((k) => ['leadTimeDays', 'paymentTermsDays', 'notes'].includes(k))) {
        setPaymentExpanded(true);
      }
      setTimeout(() => focusFirstError(errs, formRef), 40);
    } finally {
      setSubmitting(false);
    }
  };

  const quickInputBase =
    'w-full h-11 px-3.5 bg-white border rounded-xl text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 transition-all disabled:bg-espresso-50';
  const ringNormal = 'border-espresso-200 focus:ring-brand-500/20 focus:border-brand-500';
  const ringError = 'border-red-400 focus:ring-red-500/20 focus:border-red-500';

  return (
    <div
      className="fixed inset-0 z-[60] bg-espresso-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="supplier-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestClose();
      }}
    >
      <div
        ref={modalRef}
        className="bg-cream rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-fade-in"
      >
        <div className="px-6 py-4 bg-espresso-950 text-white flex items-center justify-between gap-4 shrink-0 border-b border-espresso-800">
          <div>
            <h3 id="supplier-modal-title" className="text-base font-extrabold text-white tracking-tight">
              {isEdit ? 'Edit Supplier' : 'Add Supplier'}
            </h3>
            <p className="text-xs text-espresso-300 mt-0.5">
              {isEdit
                ? 'Update contact details, address, payment terms, and delivery lead time.'
                : isQuickCreate
                  ? 'Quick supplier registration — all entered purchase order details are preserved.'
                  : 'Register a supplier quickly with just a name, or configure full commercial terms.'}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={requestClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors shrink-0 disabled:opacity-50"
          >
            <X className="w-4 h-4 text-white" />
          </button>
        </div>

        <form
          ref={formRef}
          onSubmit={handleSubmit}
          noValidate
          className="flex-1 overflow-y-auto flex flex-col"
        >
          <div className="p-5 sm:p-6 space-y-4 flex-1">
            {formError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-red-800"
              >
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            {isQuickCreate ? (
              <>
                {/* Quick Supplier Creation Primary Fields */}
                <section className="rounded-2xl border border-espresso-200/80 bg-white p-5 space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="supplier-name" className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600">
                        Supplier Name <span className="text-brand-600">*</span>
                      </label>
                      <input
                        id="supplier-name"
                        name="name"
                        type="text"
                        required
                        maxLength={160}
                        disabled={submitting}
                        placeholder="ABC Paper Industries"
                        value={form.name}
                        onChange={(e) => handleFieldChange('name', e.target.value)}
                        className={`${quickInputBase} ${fieldErrors.name ? ringError : ringNormal}`}
                      />
                      {fieldErrors.name && <p className="text-xs font-semibold text-red-600">{fieldErrors.name}</p>}
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="supplier-code" className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600">
                        Supplier Code
                      </label>
                      <input
                        id="supplier-code"
                        name="code"
                        type="text"
                        maxLength={40}
                        disabled={submitting}
                        placeholder={nextCodePreview ? `Auto-generated on save (${nextCodePreview})` : 'Auto-generated on save'}
                        value={form.code}
                        onChange={(e) => handleFieldChange('code', e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                        className={`${quickInputBase} font-mono uppercase ${fieldErrors.code ? ringError : ringNormal}`}
                      />
                      {fieldErrors.code && <p className="text-xs font-semibold text-red-600">{fieldErrors.code}</p>}
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="supplier-contact-person" className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600">
                        Contact Person
                      </label>
                      <input
                        id="supplier-contact-person"
                        name="contactPerson"
                        type="text"
                        maxLength={120}
                        disabled={submitting}
                        placeholder="Rahul Sharma"
                        value={form.contactPerson}
                        onChange={(e) => handleFieldChange('contactPerson', e.target.value)}
                        className={`${quickInputBase} ${ringNormal}`}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="supplier-phone" className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600">
                        Phone Number
                      </label>
                      <div className="flex gap-2">
                        <select
                          aria-label="Country dial code"
                          disabled={submitting}
                          value={form.dialCode}
                          onChange={(e) => handleFieldChange('dialCode', e.target.value)}
                          className="h-11 px-2.5 bg-white border border-espresso-200 rounded-xl text-xs font-semibold text-espresso-800 shrink-0"
                        >
                          {DIAL_CODES.map((d) => (
                            <option key={d.code} value={d.code}>{d.code}</option>
                          ))}
                        </select>
                        <input
                          id="supplier-phone"
                          name="phone"
                          type="tel"
                          disabled={submitting}
                          placeholder="Enter contact number"
                          value={form.phoneBody}
                          onChange={(e) => handleFieldChange('phoneBody', e.target.value)}
                          className={`${quickInputBase} ${fieldErrors.phone ? ringError : ringNormal}`}
                        />
                      </div>
                      {fieldErrors.phone && <p className="text-xs font-semibold text-red-600">{fieldErrors.phone}</p>}
                    </div>

                    <div className="space-y-1.5 md:col-span-2">
                      <label htmlFor="supplier-gstin" className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600">
                        GSTIN
                      </label>
                      <input
                        id="supplier-gstin"
                        name="gstin"
                        type="text"
                        maxLength={15}
                        disabled={submitting}
                        placeholder="Enter GSTIN"
                        value={form.gstin}
                        onChange={(e) => handleFieldChange('gstin', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                        className={`${quickInputBase} font-mono uppercase ${fieldErrors.gstin ? ringError : ringNormal}`}
                      />
                      {fieldErrors.gstin && <p className="text-xs font-semibold text-red-600">{fieldErrors.gstin}</p>}
                    </div>
                  </div>
                </section>

                {/* Expandable Additional Details Section */}
                <div className="rounded-2xl border border-espresso-200/80 bg-white overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setQuickExtraExpanded((p) => !p)}
                    aria-expanded={quickExtraExpanded}
                    className="w-full px-5 py-3.5 flex items-center justify-between gap-2 text-xs font-bold text-espresso-800 hover:bg-espresso-50/70"
                  >
                    <span>Additional Details (Email, Address, Payment Terms, Lead Time &amp; Notes)</span>
                    {quickExtraExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  </button>

                  {quickExtraExpanded && (
                    <div className="p-5 pt-2 border-t border-espresso-100 space-y-4">
                      <div className="space-y-1.5">
                        <label htmlFor="supplier-email" className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600">
                          Email Address
                        </label>
                        <input
                          id="supplier-email"
                          name="email"
                          type="email"
                          maxLength={160}
                          disabled={submitting}
                          placeholder="supplier@example.com"
                          value={form.email}
                          onChange={(e) => handleFieldChange('email', e.target.value)}
                          className={`${quickInputBase} ${fieldErrors.email ? ringError : ringNormal}`}
                        />
                        {fieldErrors.email && <p className="text-xs font-semibold text-red-600">{fieldErrors.email}</p>}
                      </div>

                      <SupplierAddressFields
                        addressDetails={form.addressDetails}
                        expanded={addressExpanded}
                        onToggleExpand={() => setAddressExpanded((p) => !p)}
                        onChangeAddress={handleAddressChange}
                        errors={fieldErrors}
                        disabled={submitting}
                      />

                      <SupplierPaymentSettings
                        form={form}
                        expanded={paymentExpanded}
                        onToggleExpand={() => setPaymentExpanded((p) => !p)}
                        onChange={handleFieldChange}
                        isArchived={false}
                        errors={fieldErrors}
                        disabled={submitting}
                      />
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <SupplierBasicInformation
                  form={form}
                  onChange={handleFieldChange}
                  isEdit={isEdit}
                  nextCodePreview={nextCodePreview}
                  errors={fieldErrors}
                  disabled={submitting}
                />

                <SupplierAddressFields
                  addressDetails={form.addressDetails}
                  legacyAddress={isEdit ? form.legacyAddress : ''}
                  expanded={addressExpanded}
                  onToggleExpand={() => setAddressExpanded((p) => !p)}
                  onChangeAddress={handleAddressChange}
                  errors={fieldErrors}
                  disabled={submitting}
                />

                <SupplierPaymentSettings
                  form={form}
                  expanded={paymentExpanded}
                  onToggleExpand={() => setPaymentExpanded((p) => !p)}
                  onChange={handleFieldChange}
                  isArchived={supplier?.status === 'ARCHIVED'}
                  errors={fieldErrors}
                  disabled={submitting}
                />
              </>
            )}
          </div>

          <div className="sticky bottom-0 px-6 py-4 bg-white border-t border-espresso-200 flex items-center justify-between gap-3 shrink-0">
            <span className="text-[11px] text-espresso-500 hidden sm:inline">
              {isDirty ? 'Unsaved changes' : 'Company-isolated vendor record'}
            </span>
            <div className="flex items-center justify-end gap-2.5 w-full sm:w-auto">
              <button
                type="button"
                disabled={submitting}
                onClick={requestClose}
                className="h-10 px-4 rounded-xl border border-espresso-200 bg-white text-xs font-bold text-espresso-700 hover:bg-espresso-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-10 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-terracotta inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{isEdit ? 'Saving...' : 'Creating...'}</span>
                  </>
                ) : (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>{isEdit ? 'Save Changes' : 'Create Supplier'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>

      {confirmDiscardOpen && (
        <div
          className="fixed inset-0 z-[70] bg-espresso-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-espresso-200 shadow-editorial-lg max-w-sm w-full p-5 space-y-3">
            <h4 className="text-sm font-bold text-espresso-950">Discard unsaved changes?</h4>
            <p className="text-xs text-espresso-600">
              Your changes to this supplier have not been saved yet.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="h-9 px-3.5 rounded-xl border border-espresso-200 text-xs font-bold text-espresso-700 hover:bg-espresso-50"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmDiscardOpen(false);
                  closeAndRestoreFocus();
                }}
                className="h-9 px-3.5 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700"
              >
                Discard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
