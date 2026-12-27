import React, { useState, useRef, useEffect } from 'react';
import * as XLSX from 'xlsx';
import { 
  Upload, FileSpreadsheet, ClipboardCopy, CheckCircle2, 
  AlertCircle, X, Download, RefreshCw, Layers, ArrowRight
} from 'lucide-react';
import api, { parseApiError } from '../lib/api';
import toast from 'react-hot-toast';

const PRODUCT_SAMPLE = [
  {
    "Name": "Classic Blue Shirt",
    "SKU": "SHIRT-BLU",
    "Barcode": "",
    "ParentSKU": "",
    "VariantAttributes": "",
    "TrackingMode": "QUANTITY",
    "Category": "Apparel",
    "Price": 1299,
    "CostPrice": 650,
    "UnitOfMeasure": "Pieces",
    "ReorderLevel": 10,
    "Description": "Base cotton shirt product"
  },
  {
    "Name": "Classic Blue Shirt (Size M)",
    "SKU": "SHIRT-BLU-M",
    "Barcode": "890123400001",
    "ParentSKU": "SHIRT-BLU",
    "VariantAttributes": "Colour=Blue; Size=M",
    "TrackingMode": "QUANTITY",
    "Category": "Apparel",
    "Price": 1299,
    "CostPrice": 650,
    "UnitOfMeasure": "Pieces",
    "ReorderLevel": 10,
    "Description": "Blue cotton shirt Medium variant"
  },
  {
    "Name": "Classic Blue Shirt (Size L)",
    "SKU": "SHIRT-BLU-L",
    "Barcode": "890123400002",
    "ParentSKU": "SHIRT-BLU",
    "VariantAttributes": "Colour=Blue; Size=L",
    "TrackingMode": "QUANTITY",
    "Category": "Apparel",
    "Price": 1299,
    "CostPrice": 650,
    "UnitOfMeasure": "Pieces",
    "ReorderLevel": 10,
    "Description": "Blue cotton shirt Large variant"
  },
  {
    "Name": "Industrial Servo Motor 750W",
    "SKU": "ENG-SRV-750",
    "Barcode": "890123499999",
    "ParentSKU": "",
    "VariantAttributes": "",
    "TrackingMode": "SERIAL",
    "Category": "Engineering",
    "Price": 18500,
    "CostPrice": 13200,
    "UnitOfMeasure": "Units",
    "ReorderLevel": 10,
    "Description": "High-torque brushless motor for automation cells"
  }
];

const WAREHOUSE_SAMPLE = [
  {
    "Name": "Pune Chakan Logistics Park",
    "Code": "PUN-01",
    "WarehouseType": "DISTRIBUTION",
    "Country": "India",
    "State": "Maharashtra",
    "City": "Pune",
    "PostalCode": "410501",
    "AddressLine1": "Chakan MIDC Phase 2",
    "ContactNumber": "+91 9823012345",
    "Location": "Chakan MIDC Phase 2, Pune, Maharashtra",
    "TransitLeadTimeDays": 1,
    "TransferCostPerUnit": 2.5,
    "IsActive": true
  },
  {
    "Name": "Ahmedabad Changodar Hub",
    "Code": "AMD-01",
    "WarehouseType": "REGIONAL",
    "Country": "India",
    "State": "Gujarat",
    "City": "Ahmedabad",
    "PostalCode": "382213",
    "AddressLine1": "Changodar Industrial Area",
    "ContactNumber": "+91 9825012345",
    "Location": "Changodar Industrial Area, Ahmedabad, Gujarat",
    "TransitLeadTimeDays": 0,
    "TransferCostPerUnit": 0,
    "IsActive": true
  },
  {
    "Name": "Kolkata Dankuni Central DC",
    "Code": "",
    "WarehouseType": "MAIN",
    "Country": "India",
    "State": "West Bengal",
    "City": "Kolkata",
    "PostalCode": "712311",
    "AddressLine1": "Dankuni Logistics Complex",
    "ContactNumber": "",
    "Location": "Dankuni Logistics Complex, Kolkata, West Bengal",
    "TransitLeadTimeDays": 3,
    "TransferCostPerUnit": 4.5,
    "IsActive": true
  }
];

export default function BulkImportModal({ isOpen, onClose, entityType = 'products', onSuccess }) {
  const isProduct = entityType === 'products';
  const fileInputRef = useRef(null);

  const [activeTab, setActiveTab] = useState('excel'); // 'excel' | 'paste'
  const [pasteText, setPasteText] = useState('');
  const [parsedRows, setParsedRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [importSummary, setImportSummary] = useState(null);

  useEffect(() => {
    if (!isOpen) {
      setActiveTab('excel');
      setPasteText('');
      setParsedRows([]);
      setFileName('');
      setSubmitting(false);
      setImportSummary(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }, [isOpen]);

  // Normalize column names regardless of case/format
  const normalizeKeys = (row) => {
    const clean = {};
    for (const key of Object.keys(row)) {
      const normalizedKey = key.trim().toLowerCase().replace(/[\s_-]+/g, '');
      clean[normalizedKey] = row[key];
    }
    return clean;
  };

  const mapToEntity = (raw) => {
    const n = normalizeKeys(raw);

    if (isProduct) {
      const name = n.name || n.productname || n.itemname || n.title || '';
      const sku = (n.sku || n.productcode || n.itemcode || n.code || '').toString().trim().toUpperCase();
      const barcode = (n.barcode || n.ean || n.upc || n.gtin || '').toString().trim();
      const parentSku = (n.parentsku || n.parentproductsku || n.basesku || '').toString().trim().toUpperCase();
      const trackingMode = (n.trackingmode || n.tracking || 'QUANTITY').toString().trim().toUpperCase();
      const price = Number(n.price || n.sellingprice || n.amount || n.unitprice || 0);
      const costPrice = Number(n.costprice || n.cost || n.buyprice || price * 0.7);
      const reorderLevel = Number(n.reorderlevel || n.reorderpoint || 0);
      const category = n.category || 'General';
      const unitOfMeasure = n.unitofmeasure || n.uom || n.unit || 'Units';
      const description = n.description || n.desc || '';

      // Parse structured variantAttributes column OR separate attribute columns (Size, Colour/Color, Style, Material, Variant)
      const variantAttributes = [];
      const rawAttrs = (n.variantattributes || n.attributes || '').toString().trim();
      if (rawAttrs) {
        if (rawAttrs.startsWith('[')) {
          try {
            const parsed = JSON.parse(rawAttrs);
            if (Array.isArray(parsed)) {
              parsed.forEach((a) => {
                if (a?.name && a?.value) variantAttributes.push({ name: String(a.name).trim(), value: String(a.value).trim() });
              });
            }
          } catch {}
        } else {
          rawAttrs.split(/[;,]/).map((s) => s.trim()).filter(Boolean).forEach((pair) => {
            const sep = pair.includes(':') ? ':' : '=';
            const [k, ...rest] = pair.split(sep);
            const attrName = (k || '').trim();
            const attrVal = rest.join(sep).trim();
            if (attrName && attrVal) variantAttributes.push({ name: attrName, value: attrVal });
          });
        }
      }
      const attrColumns = [
        ['Size', n.size],
        ['Colour', n.colour ?? n.color],
        ['Fit', n.fit],
        ['Style', n.style],
        ['Grade', n.grade],
      ];
      for (const [label, colVal] of attrColumns) {
        const cleanVal = colVal !== undefined && colVal !== null ? String(colVal).trim() : '';
        if (cleanVal && !variantAttributes.some((a) => a.name.toLowerCase() === label.toLowerCase())) {
          variantAttributes.push({ name: label, value: cleanVal });
        }
      }

      const errors = [];
      if (!name) errors.push('Name is required');
      if (!sku) errors.push('SKU is required');
      if (!['QUANTITY', 'LOT_BATCH', 'SERIAL'].includes(trackingMode)) {
        errors.push(`Invalid trackingMode "${trackingMode}"`);
      }

      return {
        name,
        sku,
        barcode,
        parentSku,
        variantAttributes,
        trackingMode,
        category,
        price,
        costPrice,
        unitOfMeasure,
        reorderLevel,
        description,
        isValid: errors.length === 0,
        errors
      };
    } else {
      const name = (n.name || n.warehousename || n.facilityname || '').toString().trim().replace(/\s+/g, ' ');
      const code = (n.code || n.warehousecode || n.hubcode || '').toString().trim().toUpperCase();
      const warehouseType = (n.warehousetype || n.type || 'OTHER').toString().trim().toUpperCase();
      const country = (n.country || 'India').toString().trim();
      const state = (n.state || '').toString().trim();
      const city = (n.city || '').toString().trim();
      const postalCode = (n.postalcode || n.pincode || n.zip || '').toString().trim();
      const addressLine1 = (n.addressline1 || n.address || '').toString().trim();
      const addressLine2 = (n.addressline2 || '').toString().trim();
      const contactNumber = (n.contactnumber || n.phone || '').toString().trim();
      const location = (n.location || n.formattedlocation || '').toString().trim();

      const rawLead = n.transitleadtimedays ?? n.transitleadtime ?? n.leadtime;
      const transitLeadTimeDays =
        rawLead !== undefined && rawLead !== '' ? Number(rawLead) : 1;

      const rawCost = n.transfercostperunit ?? n.transfercost ?? n.costperunit;
      const transferCostPerUnit =
        rawCost !== undefined && rawCost !== '' ? Number(rawCost) : 2;

      const rawActive = n.isactive ?? n.status;
      let isActive = true;
      let activeValid = true;
      if (rawActive !== undefined && rawActive !== '') {
        const cleanBool = String(rawActive).trim().toLowerCase();
        if (['true', '1', 'yes', 'active'].includes(cleanBool)) isActive = true;
        else if (['false', '0', 'no', 'inactive'].includes(cleanBool)) isActive = false;
        else activeValid = false;
      }

      const errors = [];
      if (!name || name.length < 2) errors.push('Warehouse name is required (min 2 chars)');
      if (!Number.isFinite(transitLeadTimeDays) || !Number.isInteger(transitLeadTimeDays) || transitLeadTimeDays < 0) {
        errors.push('TransitLeadTimeDays must be 0 or a positive integer');
      }
      if (!Number.isFinite(transferCostPerUnit) || transferCostPerUnit < 0) {
        errors.push('TransferCostPerUnit must be 0 or positive');
      }
      if (!activeValid) errors.push('IsActive must be true or false');

      return {
        name,
        code,
        warehouseType,
        country,
        state,
        city,
        postalCode,
        addressLine1,
        addressLine2,
        contactNumber,
        location,
        transitLeadTimeDays,
        transferCostPerUnit,
        isActive,
        isValid: errors.length === 0,
        errors
      };
    }
  };

  // 1. Handle File Upload (Excel or CSV)
  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    e.target.value = '';
    const reader = new FileReader();

    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const workbook = XLSX.read(bstr, { type: 'binary' });
        const sheetName = workbook.SheetNames[0];
        const sheet = workbook.Sheets[sheetName];
        const rawJson = XLSX.utils.sheet_to_json(sheet, { defval: '' });

        if (rawJson.length === 0) {
          toast.error('The selected file contains no readable data rows');
          return;
        }

        const mapped = rawJson.map(mapToEntity);
        setParsedRows(mapped);
        toast.success(`Parsed ${mapped.length} row(s) from ${file.name}`);
      } catch (err) {
        console.error('File parsing error:', err);
        toast.error('Failed to parse file. Please verify it is a valid Excel or CSV file.');
      }
    };

    reader.readAsBinaryString(file);
  };

  // 2. Handle Paste from Excel / Google Sheets
  const handleParsePaste = () => {
    if (!pasteText.trim()) {
      toast.error('Please paste data into the box first');
      return;
    }

    try {
      let rawJson = [];
      const trimmed = pasteText.trim();

      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        // Parse JSON
        const parsed = JSON.parse(trimmed);
        rawJson = Array.isArray(parsed) ? parsed : [parsed];
      } else {
        // Parse TSV (Excel copy-paste) or CSV
        const lines = trimmed.split(/\r?\n/).filter(line => line.trim().length > 0);
        if (lines.length < 2) {
          toast.error('Please provide at least a header row and 1 data row');
          return;
        }

        const delimiter = lines[0].includes('\t') ? '\t' : ',';
        const headers = lines[0].split(delimiter).map(h => h.trim().replace(/^["']|["']$/g, ''));

        for (let i = 1; i < lines.length; i++) {
          const cells = lines[i].split(delimiter).map(c => c.trim().replace(/^["']|["']$/g, ''));
          const rowObj = {};
          headers.forEach((h, idx) => {
            rowObj[h] = cells[idx] ?? '';
          });
          rawJson.push(rowObj);
        }
      }

      const mapped = rawJson.map(mapToEntity);
      setParsedRows(mapped);
      setFileName('Pasted Data');
      toast.success(`Successfully parsed ${mapped.length} item(s)!`);
    } catch (err) {
      console.error('Paste parse error:', err);
      toast.error('Could not parse text. Ensure headers match the columns or paste valid JSON.');
    }
  };

  // Download Sample Excel Template
  const handleDownloadTemplate = () => {
    const data = isProduct ? PRODUCT_SAMPLE : WAREHOUSE_SAMPLE;
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, isProduct ? "Products" : "Warehouses");

    const templateName = isProduct ? "KarkhanaFlow_Products_Template.xlsx" : "KarkhanaFlow_Warehouses_Template.xlsx";
    XLSX.writeFile(wb, templateName);
    toast.success(`Downloaded template: ${templateName}`);
  };

  // Execute Bulk Import API
  const handleImportSubmit = async () => {
    const validRows = parsedRows.filter(r => r.isValid);
    if (validRows.length === 0) {
      toast.error('No valid rows available to import. Please check errors.');
      return;
    }

    try {
      setSubmitting(true);
      const endpoint = isProduct ? '/products/bulk' : '/warehouses/bulk';
      const payload = isProduct ? { products: validRows } : { warehouses: validRows };

      const res = await api.post(endpoint, payload);
      setImportSummary(res.data);
      toast.success(res.data.message || 'Bulk import completed!');
      if (onSuccess) onSuccess();
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Bulk import failed.' });
      toast.error(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const validCount = parsedRows.filter(r => r.isValid).length;
  const invalidCount = parsedRows.length - validCount;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-espresso-950/65 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial-lg border border-espresso-200 w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="p-6 bg-gradient-to-r from-espresso-950 via-espresso-900 to-[#3D1D14] text-cream flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-white/10 backdrop-blur border border-white/15">
              <Layers size={22} className="text-brand-300" />
            </div>
            <div>
              <h3 className="text-xl font-extrabold tracking-tight">
                Bulk Import {isProduct ? 'Products (Catalog)' : 'Warehouses (Facilities)'}
              </h3>
              <p className="text-xs text-cream/75 mt-0.5">
                Upload Excel spreadsheet (.xlsx), CSV, or paste directly from Google Sheets
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-cream/70 hover:text-cream p-2 rounded-xl hover:bg-white/10 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Success Report Screen (if finished) */}
        {importSummary ? (
          <div className="p-8 flex flex-col items-center justify-center text-center space-y-4 my-auto">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shadow-inner">
              <CheckCircle2 size={36} />
            </div>
            <h4 className="text-2xl font-black text-gray-900">Bulk Import Complete!</h4>
            <p className="text-sm text-gray-600 max-w-md">
              {importSummary.message}
            </p>
            <div className="grid grid-cols-2 gap-4 w-full max-w-xs pt-2">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-100 text-center">
                <span className="text-2xl font-black text-emerald-700">{importSummary.successCount}</span>
                <p className="text-xs font-bold text-emerald-600 uppercase mt-0.5">Successfully Added</p>
              </div>
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-100 text-center">
                <span className="text-2xl font-black text-amber-700">{importSummary.failedCount}</span>
                <p className="text-xs font-bold text-amber-600 uppercase mt-0.5">Skipped / Failed</p>
              </div>
            </div>

            {importSummary.savedRows?.length > 0 && (
              <div className="w-full max-w-lg text-left bg-emerald-50/70 p-3.5 rounded-xl border border-emerald-200 max-h-28 overflow-y-auto text-xs text-emerald-900">
                <p className="font-bold mb-1">Saved Rows ({importSummary.savedRows.length}):</p>
                <div className="flex flex-wrap gap-1.5">
                  {importSummary.savedRows.map((r, idx) => (
                    <span key={idx} className="px-2 py-0.5 rounded bg-white border border-emerald-200 font-mono text-[11px]">
                      Row {r.row}: {r.sku || r.code}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {importSummary.errors?.length > 0 && (
              <div className="w-full max-w-lg mt-2 text-left bg-rose-50/70 p-4 rounded-xl border border-rose-200 max-h-44 overflow-y-auto text-xs text-slate-700">
                <p className="font-bold text-rose-900 mb-1.5">Rows Needing Correction ({importSummary.errors.length}):</p>
                <ul className="space-y-2">
                  {importSummary.errors.map((e, idx) => (
                    <li key={idx} className="bg-white p-2.5 rounded-lg border border-rose-100">
                      <div className="font-bold text-rose-800">
                        Row {e.row}{e.column ? ` • Column "${e.column}"` : ''}{e.sku || e.code ? ` (${e.sku || e.code})` : ''}: {e.error}
                      </div>
                      {e.correction && (
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          Fix: {e.correction}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <button
              onClick={onClose}
              className="mt-6 bg-brand-600 hover:bg-brand-700 text-cream font-bold py-2.5 px-8 rounded-xl text-sm shadow-terracotta transition-all"
            >
              Done & View Catalog
            </button>
          </div>
        ) : (
          <div className="flex-1 flex flex-col overflow-hidden">

            {/* Top Toolbar: Tabs & Download Template */}
            <div className="px-6 py-3 border-b border-espresso-200 bg-espresso-50/75 flex flex-wrap items-center justify-between gap-3">
              <div className="flex bg-espresso-200/70 p-1 rounded-xl text-xs font-bold">
                <button
                  onClick={() => setActiveTab('excel')}
                  className={`px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 transition-all ${
                    activeTab === 'excel'
                      ? 'bg-white text-brand-700 shadow-sm'
                      : 'text-espresso-600 hover:text-espresso-900'
                  }`}
                >
                  <FileSpreadsheet size={15} /> Upload Excel / CSV
                </button>
                <button
                  onClick={() => setActiveTab('paste')}
                  className={`px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 transition-all ${
                    activeTab === 'paste'
                      ? 'bg-white text-brand-700 shadow-sm'
                      : 'text-espresso-600 hover:text-espresso-900'
                  }`}
                >
                  <ClipboardCopy size={15} /> Copy-Paste from Sheets
                </button>
              </div>

              <button
                onClick={handleDownloadTemplate}
                className="bg-white hover:bg-espresso-50 text-espresso-800 border border-espresso-200 px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-2xs transition-colors"
              >
                <Download size={14} className="text-brand-600" />
                Download Sample Template (.xlsx)
              </button>
            </div>

            {/* Input Section (when no parsed rows or wanting to switch) */}
            {parsedRows.length === 0 ? (
              <div className="p-6 flex-1 overflow-y-auto">
                {activeTab === 'excel' ? (
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-brand-300 hover:border-brand-600 rounded-3xl p-10 flex flex-col items-center justify-center cursor-pointer bg-brand-50/35 hover:bg-brand-50/65 transition-all text-center group"
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx, .xls, .csv"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                    <div className="w-16 h-16 rounded-2xl bg-brand-600/10 text-brand-600 flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                      <Upload size={32} />
                    </div>
                    <h4 className="text-base font-bold text-espresso-900 mb-1">
                      Choose an Excel (.xlsx / .xls) or CSV file
                    </h4>
                    <p className="text-xs text-espresso-500 max-w-sm mb-4">
                      Drag and drop your spreadsheet here or click to browse files from your computer.
                    </p>
                    <span className="bg-brand-600 text-cream text-xs font-bold px-4 py-2 rounded-xl shadow-terracotta group-hover:bg-brand-700 transition-colors">
                      Browse File
                    </span>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs text-espresso-600">
                      <span className="font-bold">Paste Tab-Separated Data or JSON:</span>
                      <span className="text-[11px] text-espresso-400">Copy cells in Excel/Google Sheets and Ctrl+V below</span>
                    </div>
                    <textarea
                      rows={8}
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder={isProduct
                        ? "Name\tSKU\tCategory\tPrice\tCostPrice\tLeadTimeDays\nServo Motor\tENG-SRV-10\tEngineering\t18500\t12000\t5"
                        : "Name\tCode\tLocation\tTransitLeadTimeDays\tTransferCostPerUnit\nPune Hub\tPUN-01\tChakan MIDC\t1\t2.5"
                      }
                      className="w-full font-mono text-xs p-3.5 bg-espresso-50 border border-espresso-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 leading-relaxed text-espresso-900"
                    />
                    <div className="flex justify-end">
                      <button
                        onClick={handleParsePaste}
                        className="bg-brand-600 hover:bg-brand-700 text-cream font-bold py-2 px-5 rounded-xl text-xs shadow-terracotta transition-all flex items-center gap-1.5"
                      >
                        Parse Pasted Rows <ArrowRight size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Data Validation & Preview Table */
              <div className="flex-1 flex flex-col overflow-hidden p-6 space-y-4">

                {/* Summary Header */}
                <div className="flex items-center justify-between bg-espresso-50 p-3.5 rounded-2xl border border-espresso-200">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold text-espresso-800">
                      File / Source: <b className="text-brand-600">{fileName}</b>
                    </span>
                    <span className="text-xs bg-brand-100 text-brand-800 px-2.5 py-0.5 rounded-full font-bold">
                      {parsedRows.length} Total
                    </span>
                    <span className="text-xs bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                      <CheckCircle2 size={13} /> {validCount} Ready
                    </span>
                    {invalidCount > 0 && (
                      <span className="text-xs bg-red-100 text-red-800 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1">
                        <AlertCircle size={13} /> {invalidCount} Invalid
                      </span>
                    )}
                  </div>

                  <button
                    onClick={() => {
                      setParsedRows([]);
                      setPasteText('');
                      setFileName('');
                      if (fileInputRef.current) {
                        fileInputRef.current.value = '';
                      }
                    }}
                    className="text-xs text-espresso-500 hover:text-brand-600 flex items-center gap-1 font-semibold"
                  >
                    <RefreshCw size={13} /> Upload Different File
                  </button>
                </div>

                {/* Table View */}
                <div className="flex-1 overflow-auto border border-gray-200 rounded-2xl">
                  <table className="w-full text-left text-xs text-gray-700 divide-y divide-gray-200">
                    <thead className="bg-gray-100/80 sticky top-0 font-bold uppercase text-[10px] text-gray-500 tracking-wider">
                      <tr>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5">{isProduct ? 'SKU' : 'Code'}</th>
                        <th className="px-4 py-2.5">Name</th>
                        {isProduct ? (
                          <>
                            <th className="px-4 py-2.5">Barcode / Variant</th>
                            <th className="px-4 py-2.5">Category</th>
                            <th className="px-4 py-2.5 text-right">Price (₹)</th>
                            <th className="px-4 py-2.5 text-right">Cost (₹)</th>
                            <th className="px-4 py-2.5 text-center">Lead Time</th>
                            <th className="px-4 py-2.5 text-center">UOM</th>
                          </>
                        ) : (
                          <>
                            <th className="px-4 py-2.5">Location</th>
                            <th className="px-4 py-2.5 text-center">Transit (Days)</th>
                            <th className="px-4 py-2.5 text-right">Freight (₹/Unit)</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 bg-white">
                      {parsedRows.map((row, idx) => (
                        <tr key={idx} className={row.isValid ? 'hover:bg-gray-50' : 'bg-red-50/40 hover:bg-red-50/70'}>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            {row.isValid ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                <CheckCircle2 size={11} /> Valid
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-red-700 bg-red-50 px-2 py-0.5 rounded-full border border-red-200" title={row.errors.join(', ')}>
                                <AlertCircle size={11} /> {row.errors[0]}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 font-mono font-bold text-gray-900">
                            {isProduct ? row.sku : row.code}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-gray-900">
                            {row.name}
                          </td>
                          {isProduct ? (
                            <>
                              <td className="px-4 py-2.5 text-xs">
                                {row.barcode && <div className="font-mono text-gray-700">{row.barcode}</div>}
                                {row.parentSku && <div className="text-[10px] text-indigo-700 font-semibold">Parent: {row.parentSku}</div>}
                                {row.variantAttributes?.length > 0 && (
                                  <div className="text-[10px] text-gray-500">
                                    {row.variantAttributes.map((a) => `${a.name}: ${a.value}`).join(', ')}
                                  </div>
                                )}
                                {!row.barcode && !row.parentSku && (!row.variantAttributes || row.variantAttributes.length === 0) && (
                                  <span className="text-gray-400">Simple item</span>
                                )}
                              </td>
                              <td className="px-4 py-2.5 text-gray-500">{row.category}</td>
                              <td className="px-4 py-2.5 text-right font-semibold text-gray-900">₹{row.price?.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-right text-gray-500">₹{row.costPrice?.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-center text-gray-600">{row.leadTimeDays}d</td>
                              <td className="px-4 py-2.5 text-center text-gray-500">{row.unitOfMeasure}</td>
                            </>
                          ) : (
                            <>
                              <td className="px-4 py-2.5 text-gray-500">{row.location || '-'}</td>
                              <td className="px-4 py-2.5 text-center text-gray-600">{row.transitLeadTimeDays}d</td>
                              <td className="px-4 py-2.5 text-right font-semibold text-gray-900">₹{row.transferCostPerUnit}</td>
                            </>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Bottom Actions */}
                <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                  <span className="text-xs text-gray-500">
                    {validCount} ready for database commit.
                  </span>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={validCount === 0 || submitting}
                      onClick={handleImportSubmit}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-2 px-6 rounded-xl text-xs shadow-md transition-all flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {submitting ? 'Importing...' : `Import ${validCount} ${isProduct ? 'Products' : 'Warehouses'}`}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
