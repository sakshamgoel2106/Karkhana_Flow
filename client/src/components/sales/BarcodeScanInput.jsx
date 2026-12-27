import React, { useState, useRef } from 'react';
import { Barcode, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../lib/api';

/**
 * Shared Barcode / SKU Scanner Bar.
 * Matches exact barcode first, then SKU, and blocks accidental Enter form submission.
 */
const BarcodeScanInput = ({
  products = [],
  onMatchProduct,
  testId = 'operation-barcode-input',
  placeholder = 'Scan barcode or type exact SKU...',
}) => {
  const [code, setCode] = useState('');
  const [searching, setSearching] = useState(false);
  const [inlineError, setInlineError] = useState('');
  const inputRef = useRef(null);

  const handleScanAdd = async (e) => {
    if (e) {
      e.preventDefault?.();
      e.stopPropagation?.();
    }
    const trimmed = code.trim();
    if (!trimmed) return;

    setInlineError('');
    const lower = trimmed.toLowerCase();

    // Priority 1: Exact barcode match across catalog
    let matched = products.find((p) => (p.barcode || '').trim().toLowerCase() === lower);
    // Priority 2: Exact SKU match across catalog
    if (!matched) {
      matched = products.find((p) => (p.sku || '').trim().toLowerCase() === lower);
    }

    // Priority 3: Backend lookup fallback (handles newly created variants not yet in state)
    if (!matched) {
      try {
        setSearching(true);
        const res = await api.get(`/products/lookup?code=${encodeURIComponent(trimmed)}`);
        matched = res.data?.exactMatch || (res.data?.matches?.length === 1 ? res.data.matches[0] : null);
      } catch {
        matched = null;
      } finally {
        setSearching(false);
      }
    }

    if (!matched) {
      const msg = `No product matched barcode or SKU "${trimmed}".`;
      setInlineError(msg);
      toast.error(msg);
      inputRef.current?.focus();
      return;
    }

    const result = onMatchProduct?.(matched);
    if (result === false) {
      inputRef.current?.focus();
      return;
    }

    setCode('');
    inputRef.current?.focus();
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 w-full sm:w-96">
        <div className="relative flex-1">
          <Barcode size={16} className="absolute left-3 top-2.5 text-espresso-400" />
          <input
            ref={inputRef}
            type="text"
            data-testid={testId}
            placeholder={placeholder}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              if (inlineError) setInlineError('');
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                handleScanAdd(e);
              }
            }}
            className="w-full pl-9 pr-3 py-2 text-xs border border-espresso-200 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-brand-500 font-mono text-espresso-900"
          />
        </div>
        <button
          type="button"
          disabled={searching}
          onClick={handleScanAdd}
          className="px-3.5 py-2 text-xs font-bold bg-espresso-900 hover:bg-espresso-800 text-cream rounded-xl shrink-0 inline-flex items-center gap-1 disabled:opacity-50"
        >
          <Plus size={13} /> {searching ? 'Finding...' : 'Scan Add'}
        </button>
      </div>
      {inlineError && <p className="text-[11px] font-semibold text-red-600">{inlineError}</p>}
    </div>
  );
};

export default BarcodeScanInput;
