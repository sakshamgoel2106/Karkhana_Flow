import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import api, { parseApiError, focusFirstError } from '../lib/api';
import LoadErrorState from '../components/LoadErrorState';

const WarehouseForm = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = Boolean(id);

  const [formData, setFormData] = useState({
    name: '',
    code: '',
    location: '',
    isActive: true
  });
  
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(isEdit);
  const [loadError, setLoadError] = useState(null);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const formRef = useRef(null);

  useEffect(() => {
    if (isEdit) {
      const fetchWarehouse = async () => {
        try {
          const res = await api.get(`/warehouses/${id}`);
          const w = res.data;
          setFormData({
            name: w.name,
            code: w.code,
            location: w.location || '',
            isActive: w.isActive
          });
        } catch (err) {
          setLoadError(parseApiError(err, { fallback: 'Failed to load warehouse details.' }));
        } finally {
          setFetching(false);
        }
      };
      fetchWarehouse();
    }
  }, [id, isEdit]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFieldErrors((prev) => ({ ...prev, [name]: undefined }));
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const clientErrors = {};
    if (!String(formData.name || '').trim()) clientErrors.name = 'Warehouse name is required.';
    if (!String(formData.code || '').trim()) clientErrors.code = 'Warehouse code is required.';
    if (Object.keys(clientErrors).length > 0) {
      setFieldErrors(clientErrors);
      setError(Object.values(clientErrors)[0]);
      focusFirstError(clientErrors, formRef);
      return;
    }

    setLoading(true);
    setError(null);
    setFieldErrors({});

    try {
      const payload = {
        ...formData,
        name: formData.name.trim(),
        code: formData.code.trim().toUpperCase(),
      };
      if (isEdit) {
        await api.put(`/warehouses/${id}`, payload);
      } else {
        await api.post('/warehouses', payload);
      }
      navigate('/warehouses');
    } catch (err) {
      const parsed = parseApiError(err, { fallback: 'Failed to save warehouse.' });
      setFieldErrors(parsed.fieldErrors || {});
      setError(parsed.message);
      focusFirstError(parsed.fieldErrors, formRef);
      setLoading(false);
    }
  };

  if (fetching) return <div className="p-8 text-center text-gray-500">Loading warehouse data...</div>;
  if (loadError) {
    return (
      <LoadErrorState
        title="Unable to load warehouse"
        message={loadError.message}
        requestId={loadError.requestId}
        onRetry={() => window.location.reload()}
      />
    );
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
          {isEdit ? 'Edit Warehouse' : 'New Warehouse'}
        </h1>
        <button
          onClick={() => navigate('/warehouses')}
          className="text-espresso-600 hover:text-espresso-900 font-semibold text-sm"
        >
          Cancel
        </button>
      </div>

      {error && (
        <div className="bg-red-50 text-red-700 p-4 rounded-2xl border border-red-200 text-sm font-medium">
          {error}
        </div>
      )}

      <form ref={formRef} noValidate onSubmit={handleSubmit} className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
        <div className="p-6 sm:p-8 space-y-6">
          <div>
            <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Warehouse Name *</label>
            <input
              type="text"
              name="name"
              required
              aria-invalid={Boolean(fieldErrors.name)}
              className={`w-full border rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 p-2.5 text-espresso-900 ${fieldErrors.name ? 'border-red-400 focus:ring-red-100' : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'}`}
              value={formData.name}
              onChange={handleChange}
            />
            {fieldErrors.name && <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.name}</p>}
          </div>

          <div>
            <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Unique Code *</label>
            <input
              type="text"
              name="code"
              required
              aria-invalid={Boolean(fieldErrors.code)}
              className={`w-full border rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 p-2.5 uppercase font-mono text-espresso-900 ${fieldErrors.code ? 'border-red-400 focus:ring-red-100' : 'border-espresso-200 focus:border-brand-600 focus:ring-brand-100'}`}
              value={formData.code}
              onChange={handleChange}
              style={{ textTransform: 'uppercase' }}
            />
            {fieldErrors.code && <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.code}</p>}
          </div>

          <div>
            <label className="block text-sm font-semibold text-espresso-800 mb-1.5">Location / Address</label>
            <textarea
              name="location"
              rows={3}
              className="w-full border border-espresso-200 rounded-xl bg-white shadow-2xs focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 p-2.5 text-espresso-900"
              value={formData.location}
              onChange={handleChange}
            />
          </div>

          <div className="flex items-center">
            <input
              type="checkbox"
              id="isActive"
              name="isActive"
              className="h-5 w-5 accent-brand-600 border-espresso-300 rounded"
              checked={formData.isActive}
              onChange={handleChange}
            />
            <label htmlFor="isActive" className="ml-2.5 block text-sm font-semibold text-espresso-800">
              Warehouse is active
            </label>
          </div>
        </div>

        <div className="bg-espresso-50/70 px-6 sm:px-8 py-4 flex justify-end gap-3 border-t border-espresso-200">
          <button
            type="button"
            onClick={() => navigate('/warehouses')}
            className="px-4 py-2 border border-espresso-200 rounded-xl text-espresso-700 bg-white hover:bg-espresso-50 font-semibold text-sm transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-2 bg-brand-600 border border-transparent rounded-xl text-cream font-bold text-sm hover:bg-brand-700 shadow-terracotta focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand-500 transition-all disabled:opacity-70"
          >
            {loading ? 'Saving...' : 'Save Warehouse'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default WarehouseForm;
