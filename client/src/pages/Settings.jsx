import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Building2, MapPin, Receipt, Landmark, Boxes, Globe, Save, RotateCcw,
  Eye, X, ShieldAlert, CheckCircle2, AlertTriangle, Mail, Lock
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { usePermissions } from '../hooks/usePermissions';
import api, { parseApiError, resolveAssetUrl } from '../lib/api';
import { revokeObjectUrlSafe } from '../lib/imageUploadUtils';
import { INDUSTRY_PRESET_LIST, getPresetDefinition, getTrackingModeMeta } from '../config/industryPresets';
import {
  INDIAN_STATES_AND_UTS,
  resolveIndianState,
  validateGSTIN,
  validateIndianMobile,
  validateEmailAddress,
  validateIndianPincode,
  isValidPan,
  isValidIfsc,
  isValidUpiId,
} from '../lib/invoiceUtils';
import ImageUploader from '../components/common/ImageUploader';
import ConfirmDialog from '../components/ConfirmDialog';
import InvoicePrintDocument from '../components/sales/InvoicePrintDocument';

const SETTINGS_TABS = [
  { id: 'company', label: 'Company Information', icon: Building2 },
  { id: 'address', label: 'Address & Tax', icon: MapPin },
  { id: 'billing', label: 'Billing & Invoices', icon: Receipt },
  { id: 'bank', label: 'Bank & Payment Details', icon: Landmark },
  { id: 'inventory', label: 'Inventory Settings', icon: Boxes },
  { id: 'regional', label: 'Regional Preferences', icon: Globe },
];

const PAYMENT_METHOD_OPTIONS = [
  { code: 'UPI', label: 'UPI / QR' },
  { code: 'BANK_TRANSFER', label: 'Bank Transfer (NEFT/RTGS/IMPS)' },
  { code: 'CASH', label: 'Cash' },
  { code: 'CHEQUE', label: 'Cheque / DD' },
  { code: 'CARD', label: 'Debit / Credit Card' },
];

function buildFormStateFromCompany(c) {
  if (!c) return null;
  const s = c.settings || {};
  const bs = c.billingSettings || {};
  const reg = c.registeredAddress || {};
  const bill = c.billingAddress || {};
  const bank = bs.bankDetails || {};
  const paySet = bs.paymentSettings || {};
  const brand = bs.branding || {};

  return {
    name: c.name || '',
    code: c.code || '',
    legalName: bs.legalName || '',
    tradeName: bs.tradeName || '',
    businessCategory: c.businessCategory || '',
    businessConstitution: c.businessConstitution || '',
    contactPerson: c.contactPerson || '',
    email: c.email || '',
    phone: c.phone || '',
    alternatePhone: c.alternatePhone || '',
    website: bs.website || '',

    // Tax
    gstRegistrationStatus: bs.gstRegistrationStatus || (c.gstin ? 'REGISTERED' : 'UNREGISTERED'),
    gstin: c.gstin || '',
    pan: bs.pan || '',
    cin: bs.cin || '',

    // Registered address
    regAddressLine1: reg.addressLine1 || c.address || '',
    regAddressLine2: reg.addressLine2 || '',
    regLandmark: reg.landmark || '',
    regCity: reg.city || c.city || '',
    regDistrict: reg.district || '',
    regState: reg.state || c.state || '',
    regStateCode: reg.stateCode || resolveIndianState(reg.state || c.state)?.code || '',
    regPincode: reg.pincode || c.pincode || '',
    regCountry: reg.country || 'India',

    // Billing address
    sameAsRegisteredAddress: c.sameAsRegisteredAddress !== false,
    billAddressLine1: bill.addressLine1 || '',
    billAddressLine2: bill.addressLine2 || '',
    billLandmark: bill.landmark || '',
    billCity: bill.city || '',
    billDistrict: bill.district || '',
    billState: bill.state || '',
    billStateCode: bill.stateCode || '',
    billPincode: bill.pincode || '',
    billCountry: bill.country || 'India',

    // Billing & Invoice
    invoicePrefix: bs.invoicePrefix || 'KF',
    purchaseOrderPrefix: bs.purchaseOrderPrefix || 'PO',
    receiptPrefix: bs.receiptPrefix || 'RC',
    deliveryPrefix: bs.deliveryPrefix || 'DO',
    useFinancialYear: bs.useFinancialYear !== false,
    defaultPaymentTermsDays: bs.defaultPaymentTermsDays ?? 15,
    defaultPaymentTermsText: bs.defaultPaymentTermsText || 'Net 15 Days',
    defaultNotes: bs.defaultNotes || 'Thank you for your business.',
    defaultTerms:
      bs.defaultTerms ||
      'Payment due within 15 days from the date of invoice. Goods once sold will be governed by agreed quality & return terms.',
    returnPolicy: bs.returnPolicy || '',
    additionalInstructions: bs.additionalInstructions || '',
    footerMessage: brand.footerMessage || 'Thank you for doing business with us.',
    showSignature: bs.showSignature !== false,
    signatureName: bs.signatureName || '',
    signatureDesignation: bs.signatureDesignation || 'Authorized Signatory',
    accentColor: brand.accentColor || '#173B47',
    showLogoOnInvoice: brand.showLogoOnInvoice !== false,
    logoUrl: c.logo?.url || brand.logoUrl || '',
    signatureUrl: brand.signatureUrl || '',
    stampUrl: brand.stampUrl || '',

    // Bank & Payment
    accountHolder: bank.accountHolder || '',
    bankName: bank.bankName || '',
    accountNumber: bank.accountNumber || '',
    confirmAccountNumber: bank.accountNumber || '',
    accountType: bank.accountType || 'Current',
    ifsc: bank.ifsc || '',
    branch: bank.branch || '',
    upiId: bank.upiId || '',
    bankInstructions: bank.instructions || '',
    showBankDetailsOnInvoice: paySet.showBankDetailsOnInvoice !== false,
    showUpiOnInvoice: paySet.showUpiOnInvoice !== false,
    showPaymentQrOnInvoice: paySet.showPaymentQrOnInvoice !== false,
    acceptedPaymentMethods: paySet.acceptedPaymentMethods || ['UPI', 'BANK_TRANSFER', 'CASH', 'CHEQUE', 'CARD'],

    // Inventory Settings
    industryPreset: s.industryPreset || 'CUSTOM',
    defaultWarehouseId: s.defaultWarehouseId || '',
    lowStockThreshold: s.lowStockThreshold ?? 10,
    defaultProductTrackingMode: s.defaultProductTrackingMode || 'QUANTITY',
    valuationMethod: 'FIFO',
    requireTransferApproval: s.requireTransferApproval ?? true,
    requireAdjustmentApproval: s.requireAdjustmentApproval ?? false,
    requireStockCountApproval: s.requireStockCountApproval ?? true,
    quantityPrecision: s.quantityPrecision ?? 2,
    preventNegativeStock: s.preventNegativeStock !== false,
    barcodePreference: s.barcodePreference || 'SKU_OR_BARCODE',

    // Regional Preferences
    currency: s.currency || 'INR',
    timezone: s.timezone || 'Asia/Kolkata',
    dateFormat: s.dateFormat || 'DD/MM/YYYY',
    financialYearStartMonth: s.financialYearStartMonth ?? 4,
    numberFormat: s.numberFormat || 'INDIAN',
    currencyPrecision: s.currencyPrecision ?? 2,
  };
}

const Settings = () => {
  const { company, refreshUser } = useAuth();
  const { can } = usePermissions();
  const isCompanyAdmin = can('company.updateSettings');

  const [activeTab, setActiveTab] = useState('company');
  const [form, setForm] = useState(() => buildFormStateFromCompany(company) || {});
  const [savedSnapshot, setSavedSnapshot] = useState(() => JSON.stringify(buildFormStateFromCompany(company) || {}));
  const [warehouses, setWarehouses] = useState([]);
  const [stateSearch, setStateSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingKind, setUploadingKind] = useState(null);
  const [stagedAssets, setStagedAssets] = useState({});
  const stagedAssetsRef = useRef({});
  const [errors, setErrors] = useState({});
  const [showMobilePreview, setShowMobilePreview] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  useEffect(() => {
    stagedAssetsRef.current = stagedAssets;
  }, [stagedAssets]);

  useEffect(() => () => {
    Object.values(stagedAssetsRef.current || {}).forEach((entry) => revokeObjectUrlSafe(entry?.previewUrl));
  }, []);

  const hasStagedAssets = useMemo(
    () => Object.values(stagedAssets).some((s) => Boolean(s?.file || s?.remove)),
    [stagedAssets]
  );

  const isDirty = useMemo(
    () => JSON.stringify(form) !== savedSnapshot || hasStagedAssets,
    [form, savedSnapshot, hasStagedAssets]
  );

  // Browser tab-close / refresh guard when unsaved changes exist
  useEffect(() => {
    if (!isDirty) return undefined;
    const beforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [isDirty]);

  const loadSettings = async () => {
    try {
      setLoading(true);
      const [compRes, whRes] = await Promise.all([
        api.get('/companies/current'),
        api.get('/warehouses?activeOnly=true').catch(() => ({ data: [] })),
      ]);
      if (compRes.data?.company) {
        const nextState = buildFormStateFromCompany(compRes.data.company);
        setForm(nextState);
        setSavedSnapshot(JSON.stringify(nextState));
      }
      setWarehouses(Array.isArray(whRes.data) ? whRes.data : whRes.data?.warehouses || []);
    } catch (err) {
      toast.error(parseApiError(err, { fallback: 'Could not load company settings.' }).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, [company?._id]);

  const updateField = (key, value) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  const filteredStates = useMemo(() => {
    const q = stateSearch.trim().toLowerCase();
    if (!q) return INDIAN_STATES_AND_UTS;
    return INDIAN_STATES_AND_UTS.filter(
      (s) => s.name.toLowerCase().includes(q) || s.code.includes(q)
    );
  }, [stateSearch]);

  const validateAll = () => {
    const next = {};
    if (!form.name?.trim() || form.name.trim().length < 2) {
      next.name = 'Company display name must be at least 2 characters.';
    }
    if (form.email?.trim()) {
      const c = validateEmailAddress(form.email);
      if (!c.valid) next.email = c.error;
    }
    if (form.phone?.trim()) {
      const c = validateIndianMobile(form.phone);
      if (!c.valid) next.phone = c.error;
    }
    if (form.alternatePhone?.trim()) {
      const c = validateIndianMobile(form.alternatePhone);
      if (!c.valid) next.alternatePhone = c.error;
    }
    if (form.website?.trim() && !/^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(form.website.trim())) {
      next.website = 'Website URL must start with http:// or https://.';
    }
    if (form.gstRegistrationStatus === 'REGISTERED' && !form.gstin?.trim()) {
      next.gstin = 'Enter GSTIN when GST status is Registered.';
    }
    if (form.gstin?.trim()) {
      const c = validateGSTIN(form.gstin, { billingState: form.regState });
      if (!c.valid) next.gstin = c.error;
    }
    if (form.pan?.trim() && !isValidPan(form.pan)) {
      next.pan = 'Enter a valid 10-character PAN (e.g., ABCDE1234F).';
    }
    if (form.cin?.trim() && !/^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/i.test(form.cin.trim())) {
      next.cin = 'Enter a valid 21-character CIN (e.g., U12345MH2020PTC123456).';
    }
    if (form.regPincode?.trim()) {
      const c = validateIndianPincode(form.regPincode);
      if (!c.valid) next.regPincode = c.error;
    }
    if (!form.sameAsRegisteredAddress && form.billPincode?.trim()) {
      const c = validateIndianPincode(form.billPincode);
      if (!c.valid) next.billPincode = c.error;
    }
    if (form.ifsc?.trim() && !isValidIfsc(form.ifsc)) {
      next.ifsc = 'Enter a valid 11-character IFSC code (e.g., HDFC0001234).';
    }
    if (form.upiId?.trim() && !isValidUpiId(form.upiId)) {
      next.upiId = 'Enter a valid UPI ID (e.g., business@bank).';
    }
    if (form.accountNumber && form.accountNumber.trim() !== (form.confirmAccountNumber || '').trim()) {
      next.confirmAccountNumber = 'Bank account number and confirmation must match.';
    }
    setErrors(next);
    return Object.keys(next);
  };

  const handleStageAssetSelect = (kind, { file, previewUrl }) => {
    setStagedAssets((prev) => {
      if (prev[kind]?.previewUrl) revokeObjectUrlSafe(prev[kind].previewUrl);
      return {
        ...prev,
        [kind]: { file, previewUrl, remove: false, progress: 0, error: '' },
      };
    });
  };

  const handleStageAssetRemove = (kind) => {
    const fieldName =
      kind === 'COMPANY_LOGO' ? 'logoUrl' : kind === 'COMPANY_SIGNATURE' ? 'signatureUrl' : 'stampUrl';
    const hasSavedUrl = Boolean(JSON.parse(savedSnapshot || '{}')?.[fieldName]);
    setStagedAssets((prev) => {
      if (prev[kind]?.previewUrl) revokeObjectUrlSafe(prev[kind].previewUrl);
      if (!hasSavedUrl) {
        const copy = { ...prev };
        delete copy[kind];
        return copy;
      }
      return {
        ...prev,
        [kind]: { file: null, previewUrl: '', remove: true, progress: 0, error: '' },
      };
    });
  };

  const handleCancelStagedAsset = (kind) => {
    setStagedAssets((prev) => {
      if (prev[kind]?.previewUrl) revokeObjectUrlSafe(prev[kind].previewUrl);
      const copy = { ...prev };
      delete copy[kind];
      return copy;
    });
  };

  const commitSingleStagedAsset = async (kind) => {
    const entry = stagedAssets[kind];
    if (!entry || (!entry.file && !entry.remove)) return null;

    const fieldName =
      kind === 'COMPANY_LOGO' ? 'logoUrl' : kind === 'COMPANY_SIGNATURE' ? 'signatureUrl' : 'stampUrl';

    try {
      setUploadingKind(kind);
      setStagedAssets((prev) => ({
        ...prev,
        [kind]: { ...prev[kind], error: '', progress: entry.file ? 10 : 0 },
      }));

      let updatedUrl = '';
      if (entry.file) {
        const fd = new FormData();
        if (kind === 'COMPANY_LOGO') {
          fd.append('logo', entry.file);
          const res = await api.post('/companies/current/logo', fd, {
            onUploadProgress: (evt) => {
              if (!evt.total) return;
              const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
              setStagedAssets((prev) => (
                prev[kind] ? { ...prev, [kind]: { ...prev[kind], progress: pct } } : prev
              ));
            },
          });
          updatedUrl = res.data?.logo?.url || res.data?.asset?.url || '';
        } else {
          fd.append('kind', kind);
          fd.append('file', entry.file);
          const res = await api.post('/companies/current/assets', fd, {
            onUploadProgress: (evt) => {
              if (!evt.total) return;
              const pct = Math.min(99, Math.round((evt.loaded / evt.total) * 100));
              setStagedAssets((prev) => (
                prev[kind] ? { ...prev, [kind]: { ...prev[kind], progress: pct } } : prev
              ));
            },
          });
          updatedUrl = res.data?.asset?.url || '';
        }
      } else if (entry.remove) {
        if (kind === 'COMPANY_LOGO') {
          await api.delete('/companies/current/logo');
        } else {
          await api.delete(`/companies/current/assets/${kind}`);
        }
        updatedUrl = '';
      }

      setForm((prev) => ({ ...prev, [fieldName]: updatedUrl }));
      setSavedSnapshot((prevSnap) => {
        const parsedSnap = JSON.parse(prevSnap || '{}');
        parsedSnap[fieldName] = updatedUrl;
        return JSON.stringify(parsedSnap);
      });

      revokeObjectUrlSafe(entry.previewUrl);
      setStagedAssets((prev) => {
        const copy = { ...prev };
        delete copy[kind];
        return copy;
      });
      return updatedUrl;
    } catch (err) {
      const msg = parseApiError(err, { fallback: 'Image upload failed. Please try again.' }).message;
      setStagedAssets((prev) => (
        prev[kind] ? { ...prev, [kind]: { ...prev[kind], error: msg, progress: 0 } } : prev
      ));
      throw new Error(msg);
    } finally {
      setUploadingKind(null);
    }
  };

  const handleQuickSaveAsset = async (kind) => {
    try {
      await commitSingleStagedAsset(kind);
      await refreshUser();
      toast.success('Brand image saved.');
    } catch (err) {
      toast.error(err.message || 'Image upload failed. Please try again.');
    }
  };

  const handleSave = async (e) => {
    e?.preventDefault();
    if (!isCompanyAdmin) return;
    const errKeys = validateAll();
    if (errKeys.length > 0) {
      toast.error(errors[errKeys[0]] || 'Please fix highlighted validation errors before saving.');
      return;
    }

    try {
      setSaving(true);
      const pendingKinds = Object.keys(stagedAssets).filter(
        (k) => stagedAssets[k]?.file || stagedAssets[k]?.remove
      );
      const committedAssetOverrides = {};
      for (const kind of pendingKinds) {
        const updatedUrl = await commitSingleStagedAsset(kind);
        if (updatedUrl !== null) {
          if (kind === 'COMPANY_LOGO') committedAssetOverrides.logoUrl = updatedUrl;
          if (kind === 'COMPANY_SIGNATURE') committedAssetOverrides.signatureUrl = updatedUrl;
          if (kind === 'COMPANY_STAMP') committedAssetOverrides.stampUrl = updatedUrl;
        }
      }
      const res = await api.put('/companies/current', {
        name: form.name.trim(),
        gstin: form.gstin.trim().toUpperCase(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        alternatePhone: form.alternatePhone.trim(),
        businessCategory: form.businessCategory.trim(),
        businessConstitution: form.businessConstitution.trim(),
        contactPerson: form.contactPerson.trim(),
        registeredAddress: {
          addressLine1: form.regAddressLine1.trim(),
          addressLine2: form.regAddressLine2.trim(),
          landmark: form.regLandmark.trim(),
          city: form.regCity.trim(),
          district: form.regDistrict.trim(),
          state: form.regState.trim(),
          stateCode: form.regStateCode.trim(),
          pincode: form.regPincode.trim(),
          country: form.regCountry.trim() || 'India',
        },
        sameAsRegisteredAddress: Boolean(form.sameAsRegisteredAddress),
        billingAddress: form.sameAsRegisteredAddress
          ? {
              addressLine1: form.regAddressLine1.trim(),
              addressLine2: form.regAddressLine2.trim(),
              landmark: form.regLandmark.trim(),
              city: form.regCity.trim(),
              district: form.regDistrict.trim(),
              state: form.regState.trim(),
              stateCode: form.regStateCode.trim(),
              pincode: form.regPincode.trim(),
              country: form.regCountry.trim() || 'India',
            }
          : {
              addressLine1: form.billAddressLine1.trim(),
              addressLine2: form.billAddressLine2.trim(),
              landmark: form.billLandmark.trim(),
              city: form.billCity.trim(),
              district: form.billDistrict.trim(),
              state: form.billState.trim(),
              stateCode: form.billStateCode.trim(),
              pincode: form.billPincode.trim(),
              country: form.billCountry.trim() || 'India',
            },
        settings: {
          currency: form.currency,
          timezone: form.timezone,
          dateFormat: form.dateFormat,
          financialYearStartMonth: Number(form.financialYearStartMonth),
          numberFormat: form.numberFormat,
          quantityPrecision: Number(form.quantityPrecision),
          currencyPrecision: Number(form.currencyPrecision),
          defaultWarehouseId: form.defaultWarehouseId || null,
          requireTransferApproval: Boolean(form.requireTransferApproval),
          requireAdjustmentApproval: Boolean(form.requireAdjustmentApproval),
          requireStockCountApproval: Boolean(form.requireStockCountApproval),
          preventNegativeStock: Boolean(form.preventNegativeStock),
          barcodePreference: form.barcodePreference,
          lowStockThreshold: Number(form.lowStockThreshold || 0),
          valuationMethod: 'FIFO',
          industryPreset: form.industryPreset,
          defaultProductTrackingMode: form.defaultProductTrackingMode,
        },
        billingSettings: {
          legalName: form.legalName.trim(),
          tradeName: form.tradeName.trim(),
          pan: form.pan.trim().toUpperCase(),
          cin: form.cin.trim().toUpperCase(),
          gstRegistrationStatus: form.gstRegistrationStatus,
          gstRegistered: form.gstRegistrationStatus === 'REGISTERED' || Boolean(form.gstin.trim()),
          website: form.website.trim(),
          invoicePrefix: form.invoicePrefix.trim().toUpperCase() || 'KF',
          purchaseOrderPrefix: form.purchaseOrderPrefix.trim().toUpperCase() || 'PO',
          receiptPrefix: form.receiptPrefix.trim().toUpperCase() || 'RC',
          deliveryPrefix: form.deliveryPrefix.trim().toUpperCase() || 'DO',
          useFinancialYear: Boolean(form.useFinancialYear),
          defaultPaymentTermsDays: Number(form.defaultPaymentTermsDays || 0),
          defaultPaymentTermsText: form.defaultPaymentTermsText.trim(),
          defaultNotes: form.defaultNotes.trim(),
          defaultTerms: form.defaultTerms.trim(),
          returnPolicy: form.returnPolicy.trim(),
          additionalInstructions: form.additionalInstructions.trim(),
          showSignature: Boolean(form.showSignature),
          signatureName: form.signatureName.trim(),
          signatureDesignation: form.signatureDesignation.trim(),
          bankDetails: {
            accountHolder: form.accountHolder.trim(),
            bankName: form.bankName.trim(),
            accountNumber: form.accountNumber.trim(),
            confirmAccountNumber: (form.confirmAccountNumber || '').trim(),
            ifsc: form.ifsc.trim().toUpperCase(),
            branch: form.branch.trim(),
            accountType: form.accountType,
            upiId: form.upiId.trim(),
            instructions: form.bankInstructions.trim(),
          },
          paymentSettings: {
            showBankDetailsOnInvoice: Boolean(form.showBankDetailsOnInvoice),
            showUpiOnInvoice: Boolean(form.showUpiOnInvoice),
            showPaymentQrOnInvoice: Boolean(form.showPaymentQrOnInvoice),
            acceptedPaymentMethods: form.acceptedPaymentMethods,
          },
          branding: {
            accentColor: form.accentColor || '#173B47',
            showLogoOnInvoice: Boolean(form.showLogoOnInvoice),
            footerMessage: form.footerMessage.trim(),
          },
        },
      });

      const updatedState = {
        ...buildFormStateFromCompany(res.data.company),
        ...committedAssetOverrides,
      };
      setForm(updatedState);
      setSavedSnapshot(JSON.stringify(updatedState));
      await refreshUser();
      toast.success('Company settings saved.');
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Failed to save company settings.' });
      if (parsed.fieldErrors && Object.keys(parsed.fieldErrors).length > 0) {
        setErrors((prev) => ({ ...prev, ...parsed.fieldErrors }));
      }
      toast.error(parsed.message);
    } finally {
      setSaving(false);
    }
  };

  const effectiveLogoUrl = stagedAssets.COMPANY_LOGO?.remove
    ? ''
    : stagedAssets.COMPANY_LOGO?.previewUrl || form.logoUrl;
  const effectiveSignatureUrl = stagedAssets.COMPANY_SIGNATURE?.remove
    ? ''
    : stagedAssets.COMPANY_SIGNATURE?.previewUrl || form.signatureUrl;
  const effectiveStampUrl = stagedAssets.COMPANY_STAMP?.remove
    ? ''
    : stagedAssets.COMPANY_STAMP?.previewUrl || form.stampUrl;

  // Sample preview invoice built strictly in memory from live form & staged preview state
  const previewInvoice = useMemo(() => {
    const prefix = form.invoicePrefix || 'KF';
    const sampleNo = form.useFinancialYear ? `${prefix}/26-27/0001` : `${prefix}-0001`;
    return {
      invoiceNumber: sampleNo,
      documentType: form.gstin || form.gstRegistrationStatus === 'REGISTERED' ? 'TAX_INVOICE' : 'COMMERCIAL_INVOICE',
      invoiceDate: new Date().toISOString(),
      dueDate: new Date(Date.now() + (Number(form.defaultPaymentTermsDays || 15) * 86400000)).toISOString(),
      status: 'SENT',
      sellerSnapshot: {
        legalName: form.legalName || form.name || 'Sample Enterprise Pvt Ltd',
        tradeName: form.tradeName || form.name,
        name: form.name,
        gstin: form.gstin,
        pan: form.pan,
        cin: form.cin,
        address: form.regAddressLine1,
        addressLine2: form.regAddressLine2,
        city: form.regCity,
        state: form.regState || 'Maharashtra',
        stateCode: form.regStateCode || '27',
        pincode: form.regPincode,
        phone: form.phone,
        email: form.email,
        website: form.website,
        bankDetails: {
          accountHolder: form.accountHolder,
          bankName: form.bankName,
          accountNumber: form.accountNumber,
          ifsc: form.ifsc,
          branch: form.branch,
          upiId: form.upiId,
          instructions: form.bankInstructions,
        },
        paymentSettings: {
          showBankDetailsOnInvoice: form.showBankDetailsOnInvoice,
          showUpiOnInvoice: form.showUpiOnInvoice,
          showPaymentQrOnInvoice: form.showPaymentQrOnInvoice,
        },
        showLogoOnInvoice: form.showLogoOnInvoice,
        logoUrl: effectiveLogoUrl,
        showSignature: form.showSignature,
        signatureName: form.signatureName,
        signatureDesignation: form.signatureDesignation,
        signatureUrl: effectiveSignatureUrl,
        stampUrl: effectiveStampUrl,
        accentColor: form.accentColor || '#173B47',
        footerMessage: form.footerMessage,
        returnPolicy: form.returnPolicy,
        additionalInstructions: form.additionalInstructions,
      },
      customer: {
        name: 'Sample Buyer Traders (Demo)',
        companyName: 'Sample Buyer Traders (Demo)',
        gstin: '',
        address: { street: '42 Commercial Street', city: form.regCity || 'Pune', state: form.regState || 'Maharashtra', pincode: '411001' },
      },
      items: [
        { name: 'Sample Item A (Demo)', sku: 'DEMO-001', hsnCode: '8481', quantity: 2, unitOfMeasure: 'pcs', unitPrice: 1000, taxRate: 18, taxableAmount: 2000, taxAmount: 360, lineTotal: 2360 },
      ],
      subtotal: 2000,
      taxBreakdown: { cgst: 180, sgst: 180, utgst: 0, igst: 0, totalTax: 360 },
      totalAmount: 2360,
      paidAmount: 0,
      notes: form.defaultNotes,
      terms: form.defaultTerms,
    };
  }, [form, effectiveLogoUrl, effectiveSignatureUrl, effectiveStampUrl]);

  if (!isCompanyAdmin) {
    return (
      <div className="max-w-2xl mx-auto mt-10 bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-8 text-center shadow-editorial space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-red-600 flex items-center justify-center mx-auto">
          <Lock size={22} />
        </div>
        <h1 className="text-xl font-extrabold text-espresso-900">Restricted to Company Administrators</h1>
        <p className="text-xs sm:text-sm text-espresso-600 max-w-md mx-auto">
          Company identity, tax compliance, invoice customization, bank settlement details, and operational policies can only be viewed and edited by a Company Admin.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto space-y-4 animate-pulse">
        <div className="h-28 rounded-3xl bg-espresso-200/60" />
        <div className="h-96 rounded-3xl bg-espresso-200/50" />
      </div>
    );
  }

  const presetDef = getPresetDefinition(form.industryPreset);
  const logoSrc = resolveAssetUrl(effectiveLogoUrl);

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-20">
      {/* Top Company Identity Preview Banner */}
      <div className="bg-gradient-to-br from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream rounded-3xl p-5 sm:p-7 shadow-editorial-lg border border-white/10">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="h-16 w-20 rounded-2xl bg-white p-1.5 flex items-center justify-center shrink-0 overflow-hidden border border-white/20">
              {logoSrc ? (
                <img src={logoSrc} alt={form.name} className="max-h-full max-w-full object-contain" />
              ) : (
                <span className="text-lg font-black text-espresso-900">
                  {(form.name || 'KF').slice(0, 2).toUpperCase()}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-extrabold truncate">
                  {form.legalName || form.name || 'Company Settings'}
                </h1>
                <span className="font-mono text-[11px] bg-white/15 px-2 py-0.5 rounded-md font-bold">
                  {form.code}
                </span>
                <span
                  className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                    form.gstRegistrationStatus === 'REGISTERED' || form.gstin
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                      : 'bg-white/10 text-cream/80'
                  }`}
                >
                  GST {form.gstRegistrationStatus || (form.gstin ? 'REGISTERED' : 'UNREGISTERED')}
                </span>
              </div>
              {form.tradeName && form.tradeName !== form.legalName && (
                <p className="text-xs text-cream/75 mt-0.5">Trade Name: {form.tradeName}</p>
              )}
              <div className="flex flex-wrap items-center gap-4 text-xs text-cream/70 mt-1.5">
                {form.businessCategory && <span>{form.businessCategory}</span>}
                {form.email && (
                  <span className="inline-flex items-center gap-1">
                    <Mail size={12} className="text-brand-300" /> {form.email}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isDirty && (
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30">
                Unsaved changes
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Horizontal Settings Navigation Tabs */}
      <div className="bg-[#FFFDF9] border border-espresso-200 rounded-2xl p-1.5 flex items-center gap-1 overflow-x-auto shadow-2xs">
        {SETTINGS_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                active
                  ? 'bg-brand-600 text-cream shadow-terracotta'
                  : 'text-espresso-700 hover:bg-espresso-100/80'
              }`}
            >
              <Icon size={14} /> {tab.label}
            </button>
          );
        })}
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* TAB 1: COMPANY INFORMATION */}
        {activeTab === 'company' && (
          <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-6 sm:p-8 shadow-editorial space-y-6">
            <div>
              <h2 className="text-lg font-extrabold text-espresso-900">Company Identity &amp; Brand Logo</h2>
              <p className="text-xs text-espresso-500">
                Configure your organization details and upload the logo displayed on customer invoices, receipts, and purchase orders.
              </p>
            </div>

            <ImageUploader
              variant="logo"
              label="Company Logo"
              description="Upload your company logo to personalize invoices, payment receipts and business documents."
              helperText="PNG, JPG or WEBP. Maximum 2 MB."
              imageUrl={form.logoUrl}
              localPreviewUrl={stagedAssets.COMPANY_LOGO?.previewUrl || ''}
              pendingRemoval={Boolean(stagedAssets.COMPANY_LOGO?.remove)}
              fallbackInitials={(form.name || 'KF').slice(0, 2).toUpperCase()}
              uploading={uploadingKind === 'COMPANY_LOGO'}
              uploadProgress={stagedAssets.COMPANY_LOGO?.progress || 0}
              uploadError={stagedAssets.COMPANY_LOGO?.error || ''}
              onSelectFile={(result) => handleStageAssetSelect('COMPANY_LOGO', result)}
              onInvalidFile={() => handleCancelStagedAsset('COMPANY_LOGO')}
              onRemove={() => handleStageAssetRemove('COMPANY_LOGO')}
              onSaveStaged={() => handleQuickSaveAsset('COMPANY_LOGO')}
              onCancelStaged={() => handleCancelStagedAsset('COMPANY_LOGO')}
              saveLabel="Save Logo"
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                  Legal Business Name *
                </label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-semibold text-espresso-900"
                />
                {errors.name && <p className="text-xs text-red-600 mt-1">{errors.name}</p>}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                  Registered Entity Name (on Tax Docs)
                </label>
                <input
                  type="text"
                  value={form.legalName}
                  onChange={(e) => updateField('legalName', e.target.value)}
                  placeholder={form.name}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm text-espresso-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                  Trade / Brand Name
                </label>
                <input
                  type="text"
                  value={form.tradeName}
                  onChange={(e) => updateField('tradeName', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm text-espresso-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                  Company Code (Permanent)
                </label>
                <input
                  type="text"
                  value={form.code}
                  readOnly
                  disabled
                  className="w-full px-3.5 py-2.5 bg-espresso-100 border border-espresso-200 rounded-xl text-sm font-mono font-bold text-espresso-600 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                  Business Category
                </label>
                <input
                  type="text"
                  value={form.businessCategory}
                  onChange={(e) => updateField('businessCategory', e.target.value)}
                  placeholder="e.g. Wholesale Distributor, Retail Hardware"
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm text-espresso-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                  Business Constitution
                </label>
                <select
                  value={form.businessConstitution}
                  onChange={(e) => updateField('businessConstitution', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm text-espresso-900"
                >
                  <option value="">Select constitution</option>
                  <option value="Sole Proprietorship">Sole Proprietorship</option>
                  <option value="Partnership">Partnership</option>
                  <option value="LLP">Limited Liability Partnership (LLP)</option>
                  <option value="Private Limited">Private Limited Company</option>
                  <option value="Public Limited">Public Limited Company</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                  Authorized Contact Person
                </label>
                <input
                  type="text"
                  value={form.contactPerson}
                  onChange={(e) => updateField('contactPerson', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm text-espresso-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                  Business Email
                </label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  placeholder="billing@yourbusiness.in"
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm text-espresso-900"
                />
                {errors.email && <p className="text-xs text-red-600 mt-1">{errors.email}</p>}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                  Primary Phone Number
                </label>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => updateField('phone', e.target.value)}
                  placeholder="9876543210"
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm text-espresso-900"
                />
                {errors.phone && <p className="text-xs text-red-600 mt-1">{errors.phone}</p>}
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                  Alternate Phone Number
                </label>
                <input
                  type="text"
                  value={form.alternatePhone}
                  onChange={(e) => updateField('alternatePhone', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm text-espresso-900"
                />
                {errors.alternatePhone && <p className="text-xs text-red-600 mt-1">{errors.alternatePhone}</p>}
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                  Website URL
                </label>
                <input
                  type="url"
                  value={form.website}
                  onChange={(e) => updateField('website', e.target.value)}
                  placeholder="https://www.yourcompany.in"
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm text-espresso-900"
                />
                {errors.website && <p className="text-xs text-red-600 mt-1">{errors.website}</p>}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: ADDRESS & TAX */}
        {activeTab === 'address' && (
          <div className="space-y-6">
            <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-6 sm:p-8 shadow-editorial space-y-5">
              <div>
                <h2 className="text-lg font-extrabold text-espresso-900">Tax &amp; Statutory Identifiers</h2>
                <p className="text-xs text-espresso-500">
                  GSTIN, PAN, and CIN validated by structure &amp; checksum. Leave optional identifiers blank if not applicable.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                    GST Registration Status
                  </label>
                  <select
                    value={form.gstRegistrationStatus}
                    onChange={(e) => updateField('gstRegistrationStatus', e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm text-espresso-900"
                  >
                    <option value="UNREGISTERED">Unregistered</option>
                    <option value="REGISTERED">Regular GST Registered</option>
                    <option value="COMPOSITION">Composition Scheme</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                    GSTIN {form.gstRegistrationStatus === 'REGISTERED' ? '*' : '(Optional)'}
                  </label>
                  <input
                    type="text"
                    maxLength={15}
                    value={form.gstin}
                    onChange={(e) => updateField('gstin', e.target.value.toUpperCase())}
                    placeholder="27AABCA1234F1Z5"
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-mono uppercase text-espresso-900"
                  />
                  {errors.gstin && <p className="text-xs text-red-600 mt-1">{errors.gstin}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                    PAN (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={10}
                    value={form.pan}
                    onChange={(e) => updateField('pan', e.target.value.toUpperCase())}
                    placeholder="ABCDE1234F"
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-mono uppercase text-espresso-900"
                  />
                  {errors.pan && <p className="text-xs text-red-600 mt-1">{errors.pan}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                    CIN (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={21}
                    value={form.cin}
                    onChange={(e) => updateField('cin', e.target.value.toUpperCase())}
                    placeholder="U12345MH2020PTC123456"
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-mono uppercase text-espresso-900"
                  />
                  {errors.cin && <p className="text-xs text-red-600 mt-1">{errors.cin}</p>}
                </div>
              </div>
            </div>

            <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-6 sm:p-8 shadow-editorial space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-extrabold text-espresso-900">Registered Business Address</h2>
                  <p className="text-xs text-espresso-500">Official place of business used for GST state code determination</p>
                </div>
                <input
                  type="text"
                  value={stateSearch}
                  onChange={(e) => setStateSearch(e.target.value)}
                  placeholder="Quick filter states..."
                  className="px-3 py-1.5 text-xs bg-white border border-espresso-200 rounded-xl w-full sm:w-48"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">Address Line 1</label>
                  <input
                    type="text"
                    value={form.regAddressLine1}
                    onChange={(e) => updateField('regAddressLine1', e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">Address Line 2</label>
                  <input
                    type="text"
                    value={form.regAddressLine2}
                    onChange={(e) => updateField('regAddressLine2', e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">Landmark</label>
                  <input
                    type="text"
                    value={form.regLandmark}
                    onChange={(e) => updateField('regLandmark', e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">City</label>
                  <input
                    type="text"
                    value={form.regCity}
                    onChange={(e) => updateField('regCity', e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">District</label>
                  <input
                    type="text"
                    value={form.regDistrict}
                    onChange={(e) => updateField('regDistrict', e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">
                    State / Union Territory {form.regStateCode ? `(Code ${form.regStateCode})` : ''}
                  </label>
                  <select
                    value={form.regState}
                    onChange={(e) => {
                      const val = e.target.value;
                      const st = resolveIndianState(val);
                      setForm((prev) => ({
                        ...prev,
                        regState: val,
                        regStateCode: st?.code || '',
                      }));
                    }}
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                  >
                    <option value="">Select state / UT</option>
                    {filteredStates.map((st) => (
                      <option key={st.code} value={st.name}>
                        {st.name} ({st.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">PIN Code</label>
                  <input
                    type="text"
                    maxLength={6}
                    value={form.regPincode}
                    onChange={(e) => updateField('regPincode', e.target.value)}
                    placeholder="400001"
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-mono"
                  />
                  {errors.regPincode && <p className="text-xs text-red-600 mt-1">{errors.regPincode}</p>}
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">Country</label>
                  <input
                    type="text"
                    value={form.regCountry}
                    onChange={(e) => updateField('regCountry', e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-espresso-100 space-y-4">
                <label className="inline-flex items-center gap-2.5 text-xs sm:text-sm font-bold text-espresso-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.sameAsRegisteredAddress)}
                    onChange={(e) => updateField('sameAsRegisteredAddress', e.target.checked)}
                    className="w-4 h-4 accent-brand-600 rounded"
                  />
                  Billing address same as registered business address
                </label>

                {!form.sameAsRegisteredAddress && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">Billing Address Line 1</label>
                      <input
                        type="text"
                        value={form.billAddressLine1}
                        onChange={(e) => updateField('billAddressLine1', e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">Billing City</label>
                      <input
                        type="text"
                        value={form.billCity}
                        onChange={(e) => updateField('billCity', e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">Billing State</label>
                      <select
                        value={form.billState}
                        onChange={(e) => {
                          const val = e.target.value;
                          const st = resolveIndianState(val);
                          setForm((prev) => ({
                            ...prev,
                            billState: val,
                            billStateCode: st?.code || '',
                          }));
                        }}
                        className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                      >
                        <option value="">Select state / UT</option>
                        {INDIAN_STATES_AND_UTS.map((st) => (
                          <option key={st.code} value={st.name}>{st.name} ({st.code})</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-espresso-700 mb-1.5">Billing PIN Code</label>
                      <input
                        type="text"
                        maxLength={6}
                        value={form.billPincode}
                        onChange={(e) => updateField('billPincode', e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-mono"
                      />
                      {errors.billPincode && <p className="text-xs text-red-600 mt-1">{errors.billPincode}</p>}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: BILLING & INVOICES + LIVE PREVIEW */}
        {activeTab === 'billing' && (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <div className="xl:col-span-6 bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-6 shadow-editorial space-y-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-extrabold text-espresso-900">Document Prefixes &amp; Customization</h2>
                  <p className="text-xs text-espresso-500">
                    Controls new document sequences, terms, and branding. Existing issued invoices remain untouched.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMobilePreview(true)}
                  className="xl:hidden inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-brand-50 text-brand-700 border border-brand-200 text-xs font-bold"
                >
                  <Eye size={13} /> Preview Invoice
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-espresso-700 mb-1">Invoice Prefix</label>
                  <input
                    type="text"
                    maxLength={10}
                    value={form.invoicePrefix}
                    onChange={(e) => updateField('invoicePrefix', e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl text-xs font-mono font-bold uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-espresso-700 mb-1">PO Prefix</label>
                  <input
                    type="text"
                    maxLength={10}
                    value={form.purchaseOrderPrefix}
                    onChange={(e) => updateField('purchaseOrderPrefix', e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl text-xs font-mono font-bold uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-espresso-700 mb-1">Receipt Prefix</label>
                  <input
                    type="text"
                    maxLength={10}
                    value={form.receiptPrefix}
                    onChange={(e) => updateField('receiptPrefix', e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl text-xs font-mono font-bold uppercase"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-espresso-700 mb-1">Delivery Prefix</label>
                  <input
                    type="text"
                    maxLength={10}
                    value={form.deliveryPrefix}
                    onChange={(e) => updateField('deliveryPrefix', e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl text-xs font-mono font-bold uppercase"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Default Payment Terms</label>
                  <input
                    type="text"
                    value={form.defaultPaymentTermsText}
                    onChange={(e) => updateField('defaultPaymentTermsText', e.target.value)}
                    className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Default Due Days</label>
                  <input
                    type="number"
                    min={0}
                    max={365}
                    value={form.defaultPaymentTermsDays}
                    onChange={(e) => updateField('defaultPaymentTermsDays', e.target.value)}
                    className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-sm font-mono"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Default Invoice Notes</label>
                  <textarea
                    rows={2}
                    value={form.defaultNotes}
                    onChange={(e) => updateField('defaultNotes', e.target.value)}
                    className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Terms &amp; Conditions</label>
                  <textarea
                    rows={2}
                    value={form.defaultTerms}
                    onChange={(e) => updateField('defaultTerms', e.target.value)}
                    className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Return Policy</label>
                  <textarea
                    rows={2}
                    value={form.returnPolicy}
                    onChange={(e) => updateField('returnPolicy', e.target.value)}
                    placeholder="e.g. Damaged or defective items eligible for return within 7 days with original invoice."
                    className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-espresso-700 mb-1">Additional Instructions &amp; Footer</label>
                  <input
                    type="text"
                    value={form.additionalInstructions}
                    onChange={(e) => updateField('additionalInstructions', e.target.value)}
                    placeholder="Customer-facing instructions..."
                    className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-xs mb-2"
                  />
                  <input
                    type="text"
                    value={form.footerMessage}
                    onChange={(e) => updateField('footerMessage', e.target.value)}
                    placeholder="Invoice footer tagline..."
                    className="w-full px-3.5 py-2 bg-white border border-espresso-200 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-espresso-100">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-espresso-700 mb-1">Accent Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={form.accentColor}
                      onChange={(e) => updateField('accentColor', e.target.value)}
                      className="h-9 w-12 rounded-lg border border-espresso-200 cursor-pointer"
                    />
                    <span className="text-xs font-mono">{form.accentColor}</span>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-espresso-700 mb-1">Signatory Name</label>
                  <input
                    type="text"
                    value={form.signatureName}
                    onChange={(e) => updateField('signatureName', e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-espresso-700 mb-1">Designation</label>
                  <input
                    type="text"
                    value={form.signatureDesignation}
                    onChange={(e) => updateField('signatureDesignation', e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-espresso-200 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-espresso-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.useFinancialYear)}
                    onChange={(e) => updateField('useFinancialYear', e.target.checked)}
                    className="accent-brand-600"
                  />
                  Include FY in invoice numbers (e.g. KF/26-27/0001)
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-espresso-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.showLogoOnInvoice)}
                    onChange={(e) => updateField('showLogoOnInvoice', e.target.checked)}
                    className="accent-brand-600"
                  />
                  Show company logo on invoices
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-espresso-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.showSignature)}
                    onChange={(e) => updateField('showSignature', e.target.checked)}
                    className="accent-brand-600"
                  />
                  Show signatory block on invoices
                </label>
              </div>

              <div className="space-y-3 pt-2">
                <ImageUploader
                  variant="logo"
                  label="Authorized Signature Image"
                  description="Upload genuine scanned signature (transparent PNG recommended). Never auto-generated."
                  helperText="PNG, JPG or WEBP. Maximum 2 MB."
                  imageUrl={form.signatureUrl}
                  localPreviewUrl={stagedAssets.COMPANY_SIGNATURE?.previewUrl || ''}
                  pendingRemoval={Boolean(stagedAssets.COMPANY_SIGNATURE?.remove)}
                  fallbackInitials=""
                  uploading={uploadingKind === 'COMPANY_SIGNATURE'}
                  uploadProgress={stagedAssets.COMPANY_SIGNATURE?.progress || 0}
                  uploadError={stagedAssets.COMPANY_SIGNATURE?.error || ''}
                  onSelectFile={(result) => handleStageAssetSelect('COMPANY_SIGNATURE', result)}
                  onInvalidFile={() => handleCancelStagedAsset('COMPANY_SIGNATURE')}
                  onRemove={() => handleStageAssetRemove('COMPANY_SIGNATURE')}
                  onSaveStaged={() => handleQuickSaveAsset('COMPANY_SIGNATURE')}
                  onCancelStaged={() => handleCancelStagedAsset('COMPANY_SIGNATURE')}
                  saveLabel="Save Signature"
                />
                <ImageUploader
                  variant="logo"
                  label="Company Rubber Stamp / Seal"
                  description="Optional company stamp rendered alongside authorized signatory on documents."
                  helperText="PNG, JPG or WEBP. Maximum 2 MB."
                  imageUrl={form.stampUrl}
                  localPreviewUrl={stagedAssets.COMPANY_STAMP?.previewUrl || ''}
                  pendingRemoval={Boolean(stagedAssets.COMPANY_STAMP?.remove)}
                  fallbackInitials=""
                  uploading={uploadingKind === 'COMPANY_STAMP'}
                  uploadProgress={stagedAssets.COMPANY_STAMP?.progress || 0}
                  uploadError={stagedAssets.COMPANY_STAMP?.error || ''}
                  onSelectFile={(result) => handleStageAssetSelect('COMPANY_STAMP', result)}
                  onInvalidFile={() => handleCancelStagedAsset('COMPANY_STAMP')}
                  onRemove={() => handleStageAssetRemove('COMPANY_STAMP')}
                  onSaveStaged={() => handleQuickSaveAsset('COMPANY_STAMP')}
                  onCancelStaged={() => handleCancelStagedAsset('COMPANY_STAMP')}
                  saveLabel="Save Stamp"
                />
              </div>
            </div>

            {/* Live Desktop Sample Preview */}
            <div className="hidden xl:block xl:col-span-6 sticky top-20 space-y-2">
              <div className="flex items-center justify-between px-2">
                <span className="text-xs font-extrabold uppercase tracking-wider text-espresso-500">
                  Live Sample Invoice Preview (Demo Data Only — Not Saved)
                </span>
              </div>
              <div className="border border-espresso-200 rounded-2xl overflow-hidden shadow-editorial bg-white max-h-[78vh] overflow-y-auto p-3">
                <div className="scale-[0.88] origin-top">
                  <InvoicePrintDocument invoice={previewInvoice} copyType="ORIGINAL" />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: BANK & PAYMENT DETAILS */}
        {activeTab === 'bank' && (
          <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-6 sm:p-8 shadow-editorial space-y-6">
            <div>
              <h2 className="text-lg font-extrabold text-espresso-900">Bank Account &amp; Payment Collection</h2>
              <p className="text-xs text-espresso-500">
                Full bank account credentials are visible only to Company Admins here and included on customer invoices only when enabled below.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Account Holder Name</label>
                <input
                  type="text"
                  value={form.accountHolder}
                  onChange={(e) => updateField('accountHolder', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Bank Name</label>
                <input
                  type="text"
                  value={form.bankName}
                  onChange={(e) => updateField('bankName', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Bank Account Number</label>
                <input
                  type="text"
                  value={form.accountNumber}
                  onChange={(e) => updateField('accountNumber', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Confirm Account Number</label>
                <input
                  type="text"
                  value={form.confirmAccountNumber}
                  onChange={(e) => updateField('confirmAccountNumber', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-mono"
                />
                {errors.confirmAccountNumber && <p className="text-xs text-red-600 mt-1">{errors.confirmAccountNumber}</p>}
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Account Type</label>
                <select
                  value={form.accountType}
                  onChange={(e) => updateField('accountType', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                >
                  <option value="Current">Current Account</option>
                  <option value="Savings">Savings Account</option>
                  <option value="OD / CC">Overdraft / Cash Credit</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">IFSC Code</label>
                <input
                  type="text"
                  maxLength={11}
                  value={form.ifsc}
                  onChange={(e) => updateField('ifsc', e.target.value.toUpperCase())}
                  placeholder="HDFC0001234"
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-mono uppercase"
                />
                {errors.ifsc && <p className="text-xs text-red-600 mt-1">{errors.ifsc}</p>}
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Branch Name</label>
                <input
                  type="text"
                  value={form.branch}
                  onChange={(e) => updateField('branch', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Business UPI ID (for Payment QR)</label>
                <input
                  type="text"
                  value={form.upiId}
                  onChange={(e) => updateField('upiId', e.target.value)}
                  placeholder="business@okaxis"
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-mono"
                />
                {errors.upiId && <p className="text-xs text-red-600 mt-1">{errors.upiId}</p>}
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Payment Instructions</label>
                <input
                  type="text"
                  value={form.bankInstructions}
                  onChange={(e) => updateField('bankInstructions', e.target.value)}
                  placeholder="e.g. Share UTR reference number after NEFT/IMPS transfer."
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                />
              </div>
            </div>

            <div className="pt-4 border-t border-espresso-100 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex items-center gap-2 text-xs font-bold text-espresso-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.showBankDetailsOnInvoice)}
                    onChange={(e) => updateField('showBankDetailsOnInvoice', e.target.checked)}
                    className="accent-brand-600"
                  />
                  Show bank details on invoices
                </label>
                <label className="flex items-center gap-2 text-xs font-bold text-espresso-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.showUpiOnInvoice)}
                    onChange={(e) => updateField('showUpiOnInvoice', e.target.checked)}
                    className="accent-brand-600"
                  />
                  Show UPI payment option
                </label>
                <label className="flex items-center gap-2 text-xs font-bold text-espresso-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(form.showPaymentQrOnInvoice)}
                    onChange={(e) => updateField('showPaymentQrOnInvoice', e.target.checked)}
                    className="accent-brand-600"
                  />
                  Enable UPI QR on unpaid invoices
                </label>
              </div>

              <div>
                <span className="block text-xs font-bold uppercase text-espresso-700 mb-2">Accepted Payment Methods</span>
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_METHOD_OPTIONS.map((pm) => {
                    const checked = (form.acceptedPaymentMethods || []).includes(pm.code);
                    return (
                      <label
                        key={pm.code}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                          checked
                            ? 'bg-brand-50 border-brand-300 text-brand-700'
                            : 'bg-white border-espresso-200 text-espresso-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const cur = form.acceptedPaymentMethods || [];
                            updateField(
                              'acceptedPaymentMethods',
                              checked ? cur.filter((x) => x !== pm.code) : [...cur, pm.code]
                            );
                          }}
                          className="accent-brand-600"
                        />
                        {pm.label}
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 5: INVENTORY SETTINGS */}
        {activeTab === 'inventory' && (
          <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-6 sm:p-8 shadow-editorial space-y-6">
            <div>
              <h2 className="text-lg font-extrabold text-espresso-900">Operational Policies &amp; Guardrails</h2>
              <p className="text-xs text-espresso-500">
                Preset updates and guardrails apply only to new operations and never alter existing balances or historical ledger entries.
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-espresso-50/80 border border-espresso-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-extrabold uppercase text-espresso-800 block">Industry Preset Profile</span>
                  <span className="text-[11px] text-espresso-500">{presetDef.notes}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const d = presetDef.defaults;
                    setForm((prev) => ({
                      ...prev,
                      lowStockThreshold: d.lowStockThreshold,
                      requireTransferApproval: d.requireTransferApproval,
                      defaultProductTrackingMode: d.defaultProductTrackingMode,
                    }));
                    toast.success(`Loaded recommended ${presetDef.label} defaults. Click Save Changes to persist.`);
                  }}
                  className="px-3 py-1.5 rounded-xl bg-white border border-espresso-200 hover:border-brand-400 text-xs font-bold text-espresso-800 shrink-0"
                >
                  Load {presetDef.label} Defaults
                </button>
              </div>
              <select
                value={form.industryPreset}
                onChange={(e) => updateField('industryPreset', e.target.value)}
                className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-semibold"
              >
                {INDUSTRY_PRESET_LIST.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.label} — {p.tagline}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Default Warehouse</label>
                <select
                  value={form.defaultWarehouseId}
                  onChange={(e) => updateField('defaultWarehouseId', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                >
                  <option value="">No default warehouse</option>
                  {warehouses.map((w) => (
                    <option key={w._id} value={w._id}>
                      {w.name} ({w.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Default Low-Stock Threshold</label>
                <input
                  type="number"
                  min={0}
                  value={form.lowStockThreshold}
                  onChange={(e) => updateField('lowStockThreshold', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Default Product Tracking Mode</label>
                <select
                  value={form.defaultProductTrackingMode}
                  onChange={(e) => updateField('defaultProductTrackingMode', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                >
                  <option value="QUANTITY">{getTrackingModeMeta('QUANTITY').label}</option>
                  <option value="LOT_BATCH">{getTrackingModeMeta('LOT_BATCH').label}</option>
                  <option value="SERIAL">{getTrackingModeMeta('SERIAL').label}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Inventory Valuation Method (Read-Only)</label>
                <input
                  type="text"
                  value="FIFO — First-In, First-Out"
                  readOnly
                  disabled
                  className="w-full px-3.5 py-2.5 bg-espresso-100 border border-espresso-200 rounded-xl text-sm font-bold text-espresso-600 cursor-not-allowed"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Quantity Decimal Precision</label>
                <select
                  value={form.quantityPrecision}
                  onChange={(e) => updateField('quantityPrecision', Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                >
                  <option value={0}>Whole numbers (0 decimals)</option>
                  <option value={2}>Up to 2 decimal places</option>
                  <option value={3}>Up to 3 decimal places</option>
                  <option value={4}>Up to 4 decimal places</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Barcode Preference</label>
                <select
                  value={form.barcodePreference}
                  onChange={(e) => updateField('barcodePreference', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                >
                  <option value="SKU_OR_BARCODE">Lookup by SKU or Barcode</option>
                  <option value="BARCODE_ONLY">Prefer Barcode Scanning</option>
                </select>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-espresso-100">
              <label className="flex items-center justify-between p-3.5 rounded-2xl border border-espresso-200 bg-white cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-espresso-900 block">Require Transfer Approval</span>
                  <span className="text-[11px] text-espresso-500">Inter-warehouse transfers require Manager or Admin sign-off before stock moves.</span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.requireTransferApproval)}
                  onChange={(e) => updateField('requireTransferApproval', e.target.checked)}
                  className="w-4 h-4 accent-brand-600"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-2xl border border-espresso-200 bg-white cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-espresso-900 block">Require Stock Count Approval</span>
                  <span className="text-[11px] text-espresso-500">Physical stock count variances must be approved before ledger adjustments post.</span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.requireStockCountApproval)}
                  onChange={(e) => updateField('requireStockCountApproval', e.target.checked)}
                  className="w-4 h-4 accent-brand-600"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-2xl border border-espresso-200 bg-white cursor-pointer">
                <div>
                  <span className="text-xs font-bold text-espresso-900 block">Prevent Negative Stock</span>
                  <span className="text-[11px] text-espresso-500">Block deliveries, transfers, and adjustments that would push warehouse stock below zero.</span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.preventNegativeStock)}
                  onChange={(e) => updateField('preventNegativeStock', e.target.checked)}
                  className="w-4 h-4 accent-brand-600"
                />
              </label>
            </div>
          </div>
        )}

        {/* TAB 6: REGIONAL PREFERENCES */}
        {activeTab === 'regional' && (
          <div className="bg-[#FFFDF9] border border-espresso-200 rounded-3xl p-6 sm:p-8 shadow-editorial space-y-6">
            <div>
              <h2 className="text-lg font-extrabold text-espresso-900">Regional &amp; Formatting Defaults</h2>
              <p className="text-xs text-espresso-500">
                Configures display formatting without reinterpreting or converting historical monetary figures.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Base Currency</label>
                <input
                  type="text"
                  value={`${form.currency || 'INR'} (₹)`}
                  readOnly
                  disabled
                  className="w-full px-3.5 py-2.5 bg-espresso-100 border border-espresso-200 rounded-xl text-sm font-bold text-espresso-600 cursor-not-allowed"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Timezone</label>
                <select
                  value={form.timezone}
                  onChange={(e) => updateField('timezone', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                >
                  <option value="Asia/Kolkata">Asia/Kolkata (IST UTC+05:30)</option>
                  <option value="UTC">UTC</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Date Format</label>
                <select
                  value={form.dateFormat}
                  onChange={(e) => updateField('dateFormat', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                >
                  <option value="DD/MM/YYYY">DD/MM/YYYY (Indian Standard)</option>
                  <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                  <option value="YYYY-MM-DD">YYYY-MM-DD (ISO)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Financial Year</label>
                <select
                  value={form.financialYearStartMonth}
                  onChange={(e) => updateField('financialYearStartMonth', Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                >
                  <option value={4}>April to March (Indian FY)</option>
                  <option value={1}>January to December</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Number Formatting</label>
                <select
                  value={form.numberFormat}
                  onChange={(e) => updateField('numberFormat', e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                >
                  <option value="INDIAN">Indian (1,00,000.00)</option>
                  <option value="INTERNATIONAL">International (100,000.00)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase text-espresso-700 mb-1.5">Currency Precision</label>
                <select
                  value={form.currencyPrecision}
                  onChange={(e) => updateField('currencyPrecision', Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-white border border-espresso-200 rounded-xl text-sm"
                >
                  <option value={2}>2 decimal places (Paise)</option>
                  <option value={0}>Whole Rupees (0 decimals)</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {/* Consistent Action Bar */}
        <div className="sticky bottom-3 z-20 bg-[#FFFDF9]/95 backdrop-blur-md border border-espresso-200 rounded-2xl px-4 py-3 shadow-editorial-lg flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-espresso-600">
            {isDirty ? (
              <span className="inline-flex items-center gap-1.5 font-bold text-amber-800">
                <AlertTriangle size={14} className="text-amber-600" /> You have unsaved changes.
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
                <CheckCircle2 size={14} /> All changes saved.
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={!isDirty || saving}
              onClick={() => setShowDiscardConfirm(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-espresso-200 bg-white hover:bg-espresso-50 text-xs font-bold text-espresso-700 disabled:opacity-40"
            >
              <RotateCcw size={13} /> Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !isDirty}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs font-bold shadow-terracotta disabled:opacity-50"
            >
              <Save size={14} /> {saving ? 'Saving Changes...' : 'Save Changes'}
            </button>
          </div>
        </div>
      </form>

      {/* Mobile Invoice Preview Modal */}
      {showMobilePreview && (
        <div className="fixed inset-0 z-50 bg-espresso-950/80 backdrop-blur-xs flex flex-col p-3 overflow-y-auto xl:hidden">
          <div className="bg-white rounded-2xl overflow-hidden shadow-editorial-lg">
            <div className="px-4 py-3 bg-espresso-900 text-cream flex items-center justify-between">
              <span className="text-xs font-bold">Sample Invoice Preview (Not Saved)</span>
              <button type="button" onClick={() => setShowMobilePreview(false)} className="p-1">
                <X size={18} />
              </button>
            </div>
            <div className="p-2 overflow-x-auto">
              <InvoicePrintDocument invoice={previewInvoice} copyType="ORIGINAL" />
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={showDiscardConfirm}
        title="Discard Unsaved Changes?"
        message="Reverting will discard all edits made across the settings tabs since your last save."
        confirmLabel="Discard Changes"
        cancelLabel="Keep Editing"
        variant="warning"
        onConfirm={() => {
          Object.values(stagedAssetsRef.current || {}).forEach((entry) => revokeObjectUrlSafe(entry?.previewUrl));
          setStagedAssets({});
          setForm(JSON.parse(savedSnapshot));
          setErrors({});
          setShowDiscardConfirm(false);
          toast.success('Reverted to last saved settings.');
        }}
        onCancel={() => setShowDiscardConfirm(false)}
      />
    </div>
  );
};

export default Settings;
