const { resolveIndianState } = require('./indianTaxAndValidation');

function maskBankAccountNumber(rawAccount) {
  const clean = String(rawAccount || '').trim();
  if (!clean) return '';
  if (clean.length <= 4) return 'XXXX';
  return `${'X'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

/**
 * Prevents exposing unmasked bank account details in generic auth or non-admin company responses.
 */
function sanitizeCompanyForViewer(companyDoc, role = 'WORKER') {
  if (!companyDoc) return null;
  const plain = companyDoc.toObject ? companyDoc.toObject() : JSON.parse(JSON.stringify(companyDoc));
  const normalizedRole = role === 'ADMIN' ? 'COMPANY_ADMIN' : role;
  const isAdmin = normalizedRole === 'COMPANY_ADMIN';

  const bs = plain.billingSettings || {};
  const bank = bs.bankDetails || {};
  const maskedAccount = maskBankAccountNumber(bank.accountNumber);

  // Sync canonical company logo across plain.logo and billingSettings.branding.logoUrl
  const effectiveLogoUrl = plain.logo?.url || bs.branding?.logoUrl || '';
  plain.logo = {
    url: effectiveLogoUrl,
    fileId: plain.logo?.fileId || '',
    filePath: plain.logo?.filePath || '',
    fileName: plain.logo?.fileName || '',
    width: plain.logo?.width ?? null,
    height: plain.logo?.height ?? null,
    updatedAt: plain.logo?.updatedAt || null,
  };
  bs.branding = {
    ...(bs.branding || {}),
    logoUrl: effectiveLogoUrl,
  };

  if (!isAdmin) {
    plain.billingSettings = {
      ...bs,
      bankDetails: {
        accountHolder: bank.accountHolder || '',
        bankName: bank.bankName || '',
        accountNumber: maskedAccount,
        accountNumberMasked: maskedAccount,
        hasAccountConfigured: Boolean(bank.accountNumber),
        ifsc: bank.ifsc ? `${bank.ifsc.slice(0, 4)}XXXXXXX` : '',
        branch: bank.branch || '',
        accountType: bank.accountType || 'Current',
        upiId: bank.upiId ? 'Configured' : '',
        hasUpiConfigured: Boolean(bank.upiId),
        instructions: '',
      },
    };
  } else {
    plain.billingSettings = {
      ...bs,
      bankDetails: {
        ...bank,
        accountNumberMasked: maskedAccount,
        hasAccountConfigured: Boolean(bank.accountNumber),
      },
    };
  }

  return plain;
}

function buildSellerSnapshot(company) {
  if (!company) return {};
  const bs = company.billingSettings || {};
  const ps = bs.paymentSettings || {};
  const br = bs.branding || {};
  const regAddr = company.registeredAddress || {};
  const billAddr = company.sameAsRegisteredAddress === false && company.billingAddress
    ? company.billingAddress
    : regAddr;
  const resolvedState = resolveIndianState(
    billAddr.state || company.state || company.gstin?.slice(0, 2)
  );

  const showBankDetails = ps.showBankDetailsOnInvoice !== false;
  const showUpi = ps.showUpiOnInvoice !== false;
  const showQr = ps.showPaymentQrOnInvoice !== false;

  return {
    legalName: bs.legalName || company.name || '',
    tradeName: bs.tradeName || company.name || '',
    name: company.name || bs.legalName || '',
    code: company.code || '',
    gstin: company.gstin || '',
    gstRegistrationStatus:
      bs.gstRegistrationStatus || (company.gstin ? 'REGISTERED' : 'UNREGISTERED'),
    pan: bs.pan || '',
    cin: bs.cin || '',
    address:
      billAddr.addressLine1 || company.address || '',
    addressLine2: billAddr.addressLine2 || '',
    landmark: billAddr.landmark || '',
    city: billAddr.city || company.city || '',
    district: billAddr.district || '',
    state: billAddr.state || company.state || resolvedState?.name || '',
    stateCode: billAddr.stateCode || resolvedState?.code || '',
    pincode: billAddr.pincode || company.pincode || '',
    country: billAddr.country || 'India',
    phone: company.phone || '',
    alternatePhone: company.alternatePhone || '',
    email: company.email || '',
    website: bs.website || '',
    bankDetails: showBankDetails ? (bs.bankDetails || {}) : {},
    paymentSettings: {
      showBankDetailsOnInvoice: showBankDetails,
      showUpiOnInvoice: showUpi,
      showPaymentQrOnInvoice: showQr,
      acceptedPaymentMethods: ps.acceptedPaymentMethods || ['UPI', 'BANK_TRANSFER', 'CASH', 'CHEQUE', 'CARD'],
    },
    signatureName: bs.signatureName || '',
    signatureDesignation: bs.signatureDesignation || 'Authorized Signatory',
    showSignature: bs.showSignature !== false,
    showLogoOnInvoice: br.showLogoOnInvoice !== false,
    logoUrl: br.showLogoOnInvoice !== false ? (company.logo?.url || br.logoUrl || '') : '',
    logoFileId: br.showLogoOnInvoice !== false ? (company.logo?.fileId || '') : '',
    logoFilePath: br.showLogoOnInvoice !== false ? (company.logo?.filePath || '') : '',
    signatureUrl: bs.showSignature !== false ? (br.signatureUrl || '') : '',
    stampUrl: br.stampUrl || '',
    accentColor: br.accentColor || '#173B47',
    footerMessage: br.footerMessage || '',
    returnPolicy: bs.returnPolicy || '',
    additionalInstructions: bs.additionalInstructions || '',
  };
}

module.exports = {
  maskBankAccountNumber,
  sanitizeCompanyForViewer,
  buildSellerSnapshot,
};
