import React from 'react';
import { MapPin } from 'lucide-react';
import { COUNTRIES, INDIAN_STATES, getCountryConfig } from '../../lib/warehouseUtils';

export default function WarehouseAddressFields({
  address,
  legacyLocation = '',
  onChangeAddress,
  errors = {},
  disabled = false,
}) {
  const countryCfg = getCountryConfig(address?.country || 'India');
  const isIndia = (address?.country || 'India') === 'India';

  const inputBase =
    'w-full h-11 px-3.5 bg-white border rounded-xl text-sm text-espresso-900 placeholder:text-espresso-400 focus:outline-none focus:ring-2 transition-all disabled:bg-espresso-50 disabled:text-espresso-500';
  const ringNormal = 'border-espresso-200 focus:ring-brand-500/20 focus:border-brand-500';
  const ringError = 'border-red-400 focus:ring-red-500/20 focus:border-red-500';

  const postalErr = errors['address.postalCode'];

  return (
    <section className="bg-white rounded-2xl border border-espresso-200/80 shadow-editorial p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-espresso-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-brand-50 border border-brand-200/70 flex items-center justify-center text-brand-600 shrink-0">
            <MapPin className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-bold text-espresso-950">Location Details</h2>
            <p className="text-xs text-espresso-500">
              Structured physical address used in dispatches, POs, and code prefixes.
            </p>
          </div>
        </div>
        {legacyLocation && (
          <span className="text-[11px] text-espresso-600 bg-espresso-100 px-2.5 py-1 rounded-lg">
            Recorded location: <strong className="font-semibold">{legacyLocation}</strong>
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Country */}
        <div className="space-y-1.5">
          <label
            htmlFor="warehouse-country"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Country
          </label>
          <select
            id="warehouse-country"
            name="address.country"
            disabled={disabled}
            value={address.country || 'India'}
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

        {/* State / Province */}
        <div className="space-y-1.5">
          <label
            htmlFor="warehouse-state"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            State / Province
          </label>
          {isIndia ? (
            <select
              id="warehouse-state"
              name="address.state"
              disabled={disabled}
              value={address.state || ''}
              onChange={(e) => onChangeAddress('state', e.target.value)}
              className={`${inputBase} ${ringNormal}`}
            >
              <option value="">Select state or union territory...</option>
              {address.state && !INDIAN_STATES.includes(address.state) && (
                <option value={address.state}>{address.state}</option>
              )}
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          ) : (
            <input
              id="warehouse-state"
              name="address.state"
              type="text"
              maxLength={80}
              disabled={disabled}
              placeholder="e.g., California / Ontario"
              value={address.state || ''}
              onChange={(e) => onChangeAddress('state', e.target.value)}
              className={`${inputBase} ${ringNormal}`}
            />
          )}
        </div>

        {/* City */}
        <div className="space-y-1.5">
          <label
            htmlFor="warehouse-city"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            City / Town
          </label>
          <input
            id="warehouse-city"
            name="address.city"
            type="text"
            maxLength={80}
            disabled={disabled}
            placeholder={isIndia ? 'e.g., Gurugram' : 'e.g., Austin'}
            value={address.city || ''}
            onChange={(e) => onChangeAddress('city', e.target.value)}
            className={`${inputBase} ${ringNormal}`}
          />
        </div>

        {/* Postal / PIN Code */}
        <div className="space-y-1.5">
          <label
            htmlFor="warehouse-postal"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            {countryCfg.postalLabel}
          </label>
          <input
            id="warehouse-postal"
            name="address.postalCode"
            type="text"
            maxLength={20}
            disabled={disabled}
            placeholder={countryCfg.postalPlaceholder}
            value={address.postalCode || ''}
            onChange={(e) => onChangeAddress('postalCode', e.target.value)}
            aria-invalid={Boolean(postalErr)}
            className={`${inputBase} ${postalErr ? ringError : ringNormal}`}
          />
          <p className="text-[11px] text-espresso-500">{countryCfg.postalHint}.</p>
          {postalErr && <p className="text-xs font-semibold text-red-600">{postalErr}</p>}
        </div>

        {/* Address Line 1 */}
        <div className="space-y-1.5 md:col-span-2">
          <label
            htmlFor="warehouse-line1"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Address Line 1
          </label>
          <input
            id="warehouse-line1"
            name="address.addressLine1"
            type="text"
            maxLength={200}
            disabled={disabled}
            placeholder="Plot 42, Sector 18 Industrial Estate"
            value={address.addressLine1 || ''}
            onChange={(e) => onChangeAddress('addressLine1', e.target.value)}
            className={`${inputBase} ${ringNormal}`}
          />
        </div>

        {/* Address Line 2 */}
        <div className="space-y-1.5 md:col-span-2">
          <label
            htmlFor="warehouse-line2"
            className="block text-[11px] font-bold uppercase tracking-wider text-espresso-600"
          >
            Address Line 2 <span className="text-espresso-400 font-normal normal-case">(Optional)</span>
          </label>
          <input
            id="warehouse-line2"
            name="address.addressLine2"
            type="text"
            maxLength={200}
            disabled={disabled}
            placeholder="Gate B, Loading Bay 3"
            value={address.addressLine2 || ''}
            onChange={(e) => onChangeAddress('addressLine2', e.target.value)}
            className={`${inputBase} ${ringNormal}`}
          />
        </div>
      </div>
    </section>
  );
}
