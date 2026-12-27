import React from 'react';
import { ChevronDown, ChevronRight, MapPin } from 'lucide-react';
import { COUNTRIES, INDIAN_STATES, getCountryConfig } from '../../lib/supplierUtils';

export default function SupplierAddressFields({
  addressDetails,
  legacyAddress = '',
  expanded,
  onToggleExpand,
  onChangeAddress,
  errors = {},
  disabled = false,
}) {
  const countryCfg = getCountryConfig(addressDetails?.country || 'India');
  const isIndia = (addressDetails?.country || 'India') === 'India';
  const postalErr = errors['addressDetails.postalCode'];

  const inputBase =
    'w-full h-11 px-3.5 bg-white border rounded-xl text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 transition-all disabled:bg-espresso-50';
  const ringNormal = 'border-espresso-200 focus:ring-brand-500/20 focus:border-brand-500';
  const ringError = 'border-red-400 focus:ring-red-500/20 focus:border-red-500';

  return (
    <section className="rounded-2xl border border-espresso-200/80 bg-white overflow-hidden">
      <button
        type="button"
        onClick={onToggleExpand}
        aria-expanded={expanded}
        className="w-full px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-espresso-50/70 transition-colors text-left"
      >
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-espresso-100 border border-espresso-200 flex items-center justify-center text-espresso-700 shrink-0">
            <MapPin className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-espresso-950">Address Details</h4>
            <p className="text-[11px] text-espresso-500">
              {addressDetails?.city || addressDetails?.state
                ? [addressDetails.city, addressDetails.state, addressDetails.country].filter(Boolean).join(', ')
                : legacyAddress || 'Optional physical or billing address'}
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronDown className="w-4 h-4 text-espresso-500 shrink-0" />
        ) : (
          <ChevronRight className="w-4 h-4 text-espresso-500 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="px-5 pb-5 pt-2 border-t border-espresso-100 space-y-4">
          {legacyAddress && (
            <p className="text-[11px] text-espresso-600 bg-espresso-50 border border-espresso-200/70 rounded-xl px-3 py-2">
              Legacy recorded address: <strong className="font-semibold">{legacyAddress}</strong>
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="supplier-country"
                className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
              >
                Country
              </label>
              <select
                id="supplier-country"
                name="addressDetails.country"
                disabled={disabled}
                value={addressDetails.country || 'India'}
                onChange={(e) => onChangeAddress('country', e.target.value)}
                className={`${inputBase} ${ringNormal}`}
              >
                {COUNTRIES.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="supplier-state"
                className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
              >
                State
              </label>
              {isIndia ? (
                <select
                  id="supplier-state"
                  name="addressDetails.state"
                  disabled={disabled}
                  value={addressDetails.state || ''}
                  onChange={(e) => onChangeAddress('state', e.target.value)}
                  className={`${inputBase} ${ringNormal}`}
                >
                  <option value="">Select state...</option>
                  {addressDetails.state && !INDIAN_STATES.includes(addressDetails.state) && (
                    <option value={addressDetails.state}>{addressDetails.state}</option>
                  )}
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="supplier-state"
                  name="addressDetails.state"
                  type="text"
                  maxLength={80}
                  disabled={disabled}
                  placeholder="State / Province"
                  value={addressDetails.state || ''}
                  onChange={(e) => onChangeAddress('state', e.target.value)}
                  className={`${inputBase} ${ringNormal}`}
                />
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="supplier-city"
                className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
              >
                City
              </label>
              <input
                id="supplier-city"
                name="addressDetails.city"
                type="text"
                maxLength={80}
                disabled={disabled}
                placeholder={isIndia ? 'e.g., Pune' : 'City'}
                value={addressDetails.city || ''}
                onChange={(e) => onChangeAddress('city', e.target.value)}
                className={`${inputBase} ${ringNormal}`}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="supplier-postal"
                className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
              >
                {countryCfg.postalLabel}
              </label>
              <input
                id="supplier-postal"
                name="addressDetails.postalCode"
                type="text"
                maxLength={20}
                disabled={disabled}
                placeholder={countryCfg.postalPlaceholder}
                value={addressDetails.postalCode || ''}
                onChange={(e) => onChangeAddress('postalCode', e.target.value)}
                aria-invalid={Boolean(postalErr)}
                className={`${inputBase} ${postalErr ? ringError : ringNormal}`}
              />
              {postalErr && <p className="text-xs font-semibold text-red-600">{postalErr}</p>}
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label
                htmlFor="supplier-addr1"
                className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
              >
                Address Line 1
              </label>
              <input
                id="supplier-addr1"
                name="addressDetails.addressLine1"
                type="text"
                maxLength={200}
                disabled={disabled}
                placeholder="Street, Industrial Area, Building"
                value={addressDetails.addressLine1 || ''}
                onChange={(e) => onChangeAddress('addressLine1', e.target.value)}
                className={`${inputBase} ${ringNormal}`}
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label
                htmlFor="supplier-addr2"
                className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
              >
                Address Line 2
              </label>
              <input
                id="supplier-addr2"
                name="addressDetails.addressLine2"
                type="text"
                maxLength={200}
                disabled={disabled}
                placeholder="Landmark, Floor, Suite (optional)"
                value={addressDetails.addressLine2 || ''}
                onChange={(e) => onChangeAddress('addressLine2', e.target.value)}
                className={`${inputBase} ${ringNormal}`}
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
