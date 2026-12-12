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
        <h1 className="text-3xl font-bold text-gray-800 tracking-tight">
          {isEdit ? 'Edit Warehouse' : 'New Warehouse'}
        </h1>
        <button 
          onClick={() => navigate('/warehouses')}
          className="text-gray-600 hover:text-gray-900 font-medium"
        >
          Cancel
        </button>
      </div>

      {error && (
        <div className="bg-red-50 text-red-600 p-4 rounded-lg border border-red-200">
          {error}
        </div>
      )}

      <form ref={formRef} noValidate onSubmit={handleSubmit} className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
        <div className="p-6 space-y-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Warehouse Name *</label>
            <input
              type="text"
              name="name"
              required
              aria-invalid={Boolean(fieldErrors.name)}
              className={`w-full border rounded-lg shadow-sm focus:ring-indigo-500 focus:border-indigo-500 p-2.5 ${fieldErrors.name ? 'border-red-400' : 'border-gray-300'}`}
              value={formData.name}
              onChange={handleChange}
            />
            {fieldErrors.name && <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.name}</p>}
          </div>
          
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Unique Code *</label>
            <input
              type="text"
              name="code"
              required
              aria-invalid={Boolean(fieldErrors.code)}
              className={`w-full border rounded-lg shadow-sm focus:ring-indigo-500 focus:border-indigo-500 p-2.5 uppercase ${fieldErrors.code ? 'border-red-400' : 'border-gray-300'}`}
              value={formData.code}
              onChange={handleChange}
              style={{ textTransform: 'uppercase' }}
            />
            {fieldErrors.code && <p className="mt-1 text-xs font-medium text-red-600">{fieldErrors.code}</p>}
          </div>
          
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Location / Address</label>
            <textarea
              name="location"
              rows={3}
              className="w-full border border-gray-300 rounded-lg shadow-sm focus:ring-indigo-500 focus:border-indigo-500 p-2.5"
              value={formData.location}
              onChange={handleChange}
            />
          </div>
          
          <div className="flex items-center">
            <input
              type="checkbox"
              id="isActive"
              name="isActive"
              className="h-5 w-5 text-indigo-600 focus:ring-indigo-500 border-gray-300 rounded"
              checked={formData.isActive}
              onChange={handleChange}
            />
            <label htmlFor="isActive" className="ml-2 block text-sm font-medium text-gray-700">
              Warehouse is active
            </label>
          </div>
        </div>
        
        <div className="bg-gray-50 px-6 py-4 flex justify-end gap-3 border-t">
          <button
            type="button"
            onClick={() => navigate('/warehouses')}
            className="px-4 py-2 border border-gray-300 rounded-lg text-gray-700 bg-white hover:bg-gray-50 font-medium transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-2 bg-indigo-600 border border-transparent rounded-lg text-white font-medium hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500 transition-colors disabled:opacity-70"
          >
            {loading ? 'Saving...' : 'Save Warehouse'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default WarehouseForm;
