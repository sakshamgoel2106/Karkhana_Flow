import React from 'react';
import { Building2, MapPin, Truck, ShieldCheck } from 'lucide-react';
import {
  INDIAN_STATES_AND_UTS,
  resolveIndianState,
  validateGSTIN,
  validateIndianMobile,
  validateEmailAddress,
  validateIndianPincode,
} from '../../lib/invoiceUtils';

const inputCls = (hasError) =>
  `w-full px-3 py-2 border rounded-xl text-xs bg-white transition-colors focus:outline-none focus:ring-2 ${
    hasError
      ? 'border-red-400 focus:ring-red-100'
      : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'
  }`;

const FieldError = ({ error }) =>
  error ? <p className="mt-1 text-[11px] font-semibold text-red-600">{error}</p> : null;

const AddressBlock = ({
  prefix,
  address = {},
  onChange,
  fieldErrors = {},
  onBlurValidate,
  requiredShipping = false,
}) => {
  const handleAddrChange = (field, val) => {
    const next = { ...address, [field]: val };
    if (field === 'state') {
      const resolved = resolveIndianState(val);
      next.stateCode = resolved?.code || '';
    }
    onChange(next);
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
      <div className="sm:col-span-2 lg:col-span-2">
        <label className="block text-[11px] font-bold text-espresso-700 mb-1">
          Address Line 1 {requiredShipping ? '*' : ''}
        </label>
        <input
          type="text"
          name={`${prefix}.street`}
          placeholder="Building, Plot No., Industrial Area, Street"
          value={address.street || ''}
          onChange={(e) => handleAddrChange('street', e.target.value)}
          onBlur={() => onBlurValidate?.(`${prefix}.street`)}
          className={inputCls(fieldErrors[`${prefix}.street`])}
        />
        <FieldError error={fieldErrors[`${prefix}.street`]} />
      </div>

      <div>
        <label className="block text-[11px] font-bold text-espresso-700 mb-1">Address Line 2</label>
        <input
          type="text"
          name={`${prefix}.line2`}
          placeholder="Floor, Wing, Estate (Optional)"
          value={address.line2 || ''}
          onChange={(e) => handleAddrChange('line2', e.target.value)}
          className={inputCls(false)}
        />
      </div>

      <div>
        <label className="block text-[11px] font-bold text-espresso-700 mb-1">Landmark</label>
        <input
          type="text"
          name={`${prefix}.landmark`}
          placeholder="Near transport nagar / gate"
          value={address.landmark || ''}
          onChange={(e) => handleAddrChange('landmark', e.target.value)}
          className={inputCls(false)}
        />
      </div>

      <div>
        <label className="block text-[11px] font-bold text-espresso-700 mb-1">
          City {requiredShipping ? '*' : ''}
        </label>
        <input
          type="text"
          name={`${prefix}.city`}
          placeholder="e.g. Faridabad"
          value={address.city || ''}
          onChange={(e) => handleAddrChange('city', e.target.value)}
          onBlur={() => onBlurValidate?.(`${prefix}.city`)}
          className={inputCls(fieldErrors[`${prefix}.city`])}
        />
        <FieldError error={fieldErrors[`${prefix}.city`]} />
      </div>

      <div>
        <label className="block text-[11px] font-bold text-espresso-700 mb-1">District (Optional)</label>
        <input
          type="text"
          name={`${prefix}.district`}
          placeholder="District"
          value={address.district || ''}
          onChange={(e) => handleAddrChange('district', e.target.value)}
          className={inputCls(false)}
        />
      </div>

      <div>
        <label className="block text-[11px] font-bold text-espresso-700 mb-1">
          State / Union Territory {requiredShipping ? '*' : ''}
        </label>
        <select
          name={`${prefix}.state`}
          value={address.state || ''}
          onChange={(e) => handleAddrChange('state', e.target.value)}
          onBlur={() => onBlurValidate?.(`${prefix}.state`)}
          className={inputCls(fieldErrors[`${prefix}.state`])}
        >
          <option value="">Select State / UT</option>
          {INDIAN_STATES_AND_UTS.map((s) => (
            <option key={s.code} value={s.name}>
              {s.name} ({s.code})
            </option>
          ))}
        </select>
        <FieldError error={fieldErrors[`${prefix}.state`]} />
      </div>

      <div>
        <label className="block text-[11px] font-bold text-espresso-700 mb-1">State GST Code</label>
        <input
          type="text"
          readOnly
          value={address.stateCode || resolveIndianState(address.state)?.code || '—'}
          className="w-full px-3 py-2 border border-espresso-200 rounded-xl text-xs bg-espresso-50 font-mono text-espresso-600"
        />
      </div>

      <div>
        <label className="block text-[11px] font-bold text-espresso-700 mb-1">
          PIN Code {requiredShipping ? '*' : ''}
        </label>
        <input
          type="text"
          name={`${prefix}.pincode`}
          inputMode="numeric"
          maxLength={6}
          placeholder="e.g. 121004"
          value={address.pincode || ''}
          onChange={(e) => handleAddrChange('pincode', e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
          onBlur={() => onBlurValidate?.(`${prefix}.pincode`)}
          className={`${inputCls(fieldErrors[`${prefix}.pincode`])} font-mono`}
        />
        <FieldError error={fieldErrors[`${prefix}.pincode`]} />
      </div>
    </div>
  );
};

/**
 * Shared Sections B, C, and D for Deliveries and Invoices:
 * - Customer Information (Business/Individual + GST status + Checksum GSTIN + Mobile + Email)
 * - Billing Address (independent City & State)
 * - Shipping Address (optional sync toggle + counter pickup awareness)
 */
const CustomerAddressSection = ({
  customer,
  onChange,
  fieldErrors = {},
  setFieldErrors,
  showShipping = true,
  deliveryMode = 'SHIPPING',
  compact = false,
}) => {
  const isShippingRequired = showShipping && deliveryMode !== 'PICKUP';
  const sameAsBilling = customer?.sameAsBilling !== false;
  const isRegistered = customer?.gstRegistrationStatus === 'REGISTERED';

  const updateCustomerField = (field, value) => {
    const next = { ...customer, [field]: value };
    if (field === 'gstin') {
      const upper = String(value || '').toUpperCase().replace(/\s+/g, '');
      next.gstin = upper;
      if (upper) next.gstRegistrationStatus = 'REGISTERED';
    }
    if (field === 'gstRegistrationStatus' && value === 'UNREGISTERED') {
      next.gstin = '';
      if (setFieldErrors) setFieldErrors((prev) => ({ ...prev, 'customer.gstin': undefined }));
    }
    onChange(next);
    if (setFieldErrors && fieldErrors[`customer.${field}`]) {
      setFieldErrors((prev) => ({ ...prev, [`customer.${field}`]: undefined }));
    }
  };

  const handleFieldBlur = (key) => {
    if (!setFieldErrors) return;
    const nextErrors = { ...fieldErrors };
    if (key === 'customer.name') {
      const nm = String(customer.companyName || customer.name || '').trim();
      nextErrors['customer.name'] = nm ? undefined : 'Customer or company name is required.';
    } else if (key === 'customer.gstin') {
      const check = validateGSTIN(customer.gstin, {
        billingState: customer.address?.state || customer.address?.stateCode,
        required: isRegistered,
      });
      nextErrors['customer.gstin'] = check.valid ? undefined : check.error;
    } else if (key === 'customer.phone') {
      const check = validateIndianMobile(customer.phone);
      nextErrors['customer.phone'] = check.valid ? undefined : check.error;
    } else if (key === 'customer.email') {
      const check = validateEmailAddress(customer.email);
      nextErrors['customer.email'] = check.valid ? undefined : check.error;
    } else if (key === 'customer.address.pincode') {
      const check = validateIndianPincode(customer.address?.pincode, {
        required: isShippingRequired && sameAsBilling,
        country: customer.address?.country || 'India',
      });
      nextErrors['customer.address.pincode'] = check.valid ? undefined : check.error;
    } else if (key === 'customer.shippingAddress.pincode') {
      const check = validateIndianPincode(customer.shippingAddress?.pincode, {
        required: isShippingRequired && !sameAsBilling,
        country: customer.shippingAddress?.country || 'India',
      });
      nextErrors['customer.shippingAddress.pincode'] = check.valid ? undefined : check.error;
    } else if (nextErrors[key]) {
      nextErrors[key] = undefined;
    }
    setFieldErrors(nextErrors);
  };

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {/* SECTION B — CUSTOMER INFORMATION */}
      <div className="bg-espresso-50/70 p-4 sm:p-5 rounded-2xl border border-espresso-200 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-black uppercase tracking-wider text-espresso-800 flex items-center gap-2">
            <Building2 size={15} className="text-brand-600" />
            Customer Information (Bill To)
          </h3>
          <div className="flex items-center gap-2 text-[11px]">
            <select
              aria-label="Customer Type"
              value={customer.customerType || 'BUSINESS'}
              onChange={(e) => updateCustomerField('customerType', e.target.value)}
              className="px-2.5 py-1 rounded-lg border border-espresso-200 bg-white font-bold text-espresso-800"
            >
              <option value="BUSINESS">Business Customer (B2B)</option>
              <option value="INDIVIDUAL">Individual Customer (B2C)</option>
            </select>
            <select
              aria-label="GST Registration Status"
              value={customer.gstRegistrationStatus || (customer.gstin ? 'REGISTERED' : 'UNREGISTERED')}
              onChange={(e) => updateCustomerField('gstRegistrationStatus', e.target.value)}
              className="px-2.5 py-1 rounded-lg border border-espresso-200 bg-white font-bold text-espresso-800"
            >
              <option value="REGISTERED">GST Registered</option>
              <option value="UNREGISTERED">Unregistered</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 text-xs">
          <div>
            <label className="block text-[11px] font-bold text-espresso-700 mb-1">
              {customer.customerType === 'INDIVIDUAL' ? 'Customer Full Name *' : 'Company / Customer Name *'}
            </label>
            <input
              type="text"
              name="customer.name"
              required
              placeholder={customer.customerType === 'INDIVIDUAL' ? 'e.g. Amit Kumar' : 'e.g. Metro Beverage Distributors Pvt. Ltd.'}
              value={customer.customerType === 'INDIVIDUAL' ? (customer.name || '') : (customer.companyName ?? customer.name ?? '')}
              onChange={(e) => {
                if (customer.customerType === 'INDIVIDUAL') {
                  onChange({ ...customer, name: e.target.value, companyName: '' });
                } else {
                  onChange({ ...customer, companyName: e.target.value, name: e.target.value });
                }
                if (setFieldErrors) setFieldErrors((p) => ({ ...p, 'customer.name': undefined }));
              }}
              onBlur={() => handleFieldBlur('customer.name')}
              className={`${inputCls(fieldErrors['customer.name'])} font-semibold text-espresso-900`}
            />
            <FieldError error={fieldErrors['customer.name']} />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-espresso-700 mb-1">Contact Person / Attn</label>
            <input
              type="text"
              name="customer.contactName"
              placeholder="e.g. Ramesh Kulkarni"
              value={customer.contactName || ''}
              onChange={(e) => updateCustomerField('contactName', e.target.value)}
              className={inputCls(false)}
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-espresso-700 mb-1">
              Mobile Number
            </label>
            <input
              type="tel"
              name="customer.phone"
              inputMode="tel"
              placeholder="e.g. 9876543210 or +91 98765 43210"
              value={customer.phone || ''}
              onChange={(e) => updateCustomerField('phone', e.target.value)}
              onBlur={() => handleFieldBlur('customer.phone')}
              className={inputCls(fieldErrors['customer.phone'])}
            />
            <FieldError error={fieldErrors['customer.phone']} />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-espresso-700 mb-1">Email Address</label>
            <input
              type="email"
              name="customer.email"
              placeholder="accounts@buyer.in"
              value={customer.email || ''}
              onChange={(e) => updateCustomerField('email', e.target.value)}
              onBlur={() => handleFieldBlur('customer.email')}
              className={inputCls(fieldErrors['customer.email'])}
            />
            <FieldError error={fieldErrors['customer.email']} />
          </div>

          {isRegistered && (
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-espresso-700 mb-1">
                Buyer GSTIN * <span className="font-normal text-espresso-400">(15 characters, verified locally via Mod-36 checksum)</span>
              </label>
              <div className="relative">
                <input
                  type="text"
                  name="customer.gstin"
                  maxLength={15}
                  placeholder="e.g. 07AAACM1234F1Z5"
                  value={customer.gstin || ''}
                  onChange={(e) => updateCustomerField('gstin', e.target.value)}
                  onBlur={() => handleFieldBlur('customer.gstin')}
                  className={`${inputCls(fieldErrors['customer.gstin'])} font-mono uppercase font-bold text-espresso-900`}
                />
                {customer.gstin?.length === 15 && !fieldErrors['customer.gstin'] && validateGSTIN(customer.gstin, { billingState: customer.address?.state }).valid && (
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                    <ShieldCheck size={12} /> Checksum OK
                  </span>
                )}
              </div>
              <FieldError error={fieldErrors['customer.gstin']} />
            </div>
          )}
        </div>
      </div>

      {/* SECTION C — BILLING ADDRESS */}
      <div className="bg-espresso-50/50 p-4 sm:p-5 rounded-2xl border border-espresso-200 space-y-3.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-black uppercase tracking-wider text-espresso-800 flex items-center gap-2">
            <MapPin size={15} className="text-brand-600" />
            Billing Address
          </h3>
          {isShippingRequired && sameAsBilling && (
            <span className="text-[11px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
              Required for shipping dispatch
            </span>
          )}
        </div>
        <AddressBlock
          prefix="customer.address"
          address={customer.address || {}}
          fieldErrors={fieldErrors}
          requiredShipping={isShippingRequired && sameAsBilling}
          onBlurValidate={handleFieldBlur}
          onChange={(nextAddr) => {
            onChange({
              ...customer,
              address: nextAddr,
              ...(sameAsBilling ? { shippingAddress: nextAddr } : {}),
            });
            if (setFieldErrors) {
              setFieldErrors((p) => {
                const updated = { ...p };
                Object.keys(updated).forEach((k) => {
                  if (k.startsWith('customer.address.')) updated[k] = undefined;
                });
                return updated;
              });
            }
          }}
        />
      </div>

      {/* SECTION D — SHIPPING ADDRESS */}
      {showShipping && (
        <div className="bg-espresso-50/50 p-4 sm:p-5 rounded-2xl border border-espresso-200 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-espresso-800 flex items-center gap-2">
              <Truck size={15} className="text-brand-600" />
              Shipping Address {deliveryMode === 'PICKUP' ? '(Counter Pickup)' : ''}
            </h3>
            <label className="flex items-center gap-2 text-xs font-bold text-espresso-800 cursor-pointer">
              <input
                type="checkbox"
                checked={sameAsBilling}
                onChange={(e) => {
                  const checked = e.target.checked;
                  onChange({
                    ...customer,
                    sameAsBilling: checked,
                    shippingAddress: checked ? { ...(customer.address || {}) } : (customer.shippingAddress || { country: 'India' }),
                  });
                }}
                className="rounded border-espresso-300 text-brand-600 focus:ring-brand-500 h-4 w-4"
              />
              Shipping address same as billing address
            </label>
          </div>

          {deliveryMode === 'PICKUP' ? (
            <p className="text-xs text-espresso-500 bg-white p-3 rounded-xl border border-espresso-200/70">
              Customer Pickup selected — separate shipping address details are optional.
            </p>
          ) : sameAsBilling ? (
            <p className="text-xs text-espresso-600 bg-white p-3 rounded-xl border border-espresso-200/70">
              Dispatch will ship to the Billing Address above:{' '}
              <strong className="text-espresso-900">
                {[customer.address?.street, customer.address?.city, customer.address?.state, customer.address?.pincode]
                  .filter(Boolean)
                  .join(', ') || 'Enter billing address above'}
              </strong>
            </p>
          ) : (
            <AddressBlock
              prefix="customer.shippingAddress"
              address={customer.shippingAddress || {}}
              fieldErrors={fieldErrors}
              requiredShipping={isShippingRequired}
              onBlurValidate={handleFieldBlur}
              onChange={(nextShip) => {
                onChange({ ...customer, shippingAddress: nextShip });
                if (setFieldErrors) {
                  setFieldErrors((p) => {
                    const updated = { ...p };
                    Object.keys(updated).forEach((k) => {
                      if (k.startsWith('customer.shippingAddress.')) updated[k] = undefined;
                    });
                    return updated;
                  });
                }
              }}
            />
          )}
        </div>
      )}
    </div>
  );
};

export default CustomerAddressSection;
