import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { 
  Plus, Search, Edit, Trash2, Box, FileSpreadsheet, 
  Tag, Clock, ShieldCheck, Filter, X, ChevronRight, GitBranch 
} from 'lucide-react';
import api, { parseApiError } from '../lib/api';
import { usePermissions } from '../hooks/usePermissions';
import FeatureGuide from '../components/FeatureGuide';
import BulkImportModal from '../components/BulkImportModal';
import LoadErrorState from '../components/LoadErrorState';
import toast from 'react-hot-toast';
import { getTrackingModeMeta } from '../config/industryPresets';

const Products = () => {
  const { can } = usePermissions();
  const canCreateOrEditProduct = can('products.create') || can('products.update');
  const canDeleteProduct = can('products.delete');

  const [products, setProducts] = useState([]);
  const [categoriesList, setCategoriesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');

  const fetchProducts = async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (search) params.append('search', search);
      if (category) params.append('category', category);
      if (status) params.append('status', status);
      
      const res = await api.get(`/products?${params.toString()}`);
      setProducts(res.data || []);
      setError(null);
    } catch (err) {
      setError(parseApiError(err, { fallback: 'Failed to load catalog products.' }));
    } finally {
      setLoading(false);
    }
  };

  const fetchCategories = async () => {
    try {
      const res = await api.get('/products/categories');
      setCategoriesList(Array.isArray(res.data) ? res.data : []);
    } catch {
      // Keep existing categories empty or stale on transient error rather than hardcoding industry names
    }
  };

  useEffect(() => {
    fetchCategories();
  }, []);

  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      if (search) {
        searchParams.set('search', search);
      } else {
        searchParams.delete('search');
      }
      setSearchParams(searchParams, { replace: true });
      fetchProducts();
    }, 400);
    return () => clearTimeout(delayDebounceFn);
  }, [search, category, status]);

  useEffect(() => {
    const query = searchParams.get('search');
    if (query !== null && query !== search) {
      setSearch(query);
    }
  }, [searchParams]);

  const handleDelete = async (id, name) => {
    if (window.confirm(`Are you sure you want to delete ${name || 'this product'}? This action is irreversible.`)) {
      try {
        await api.delete(`/products/${id}`);
        toast.success('Product deleted successfully');
        fetchProducts();
        fetchCategories();
      } catch (err) {
        toast.error(err.response?.data?.message || 'Failed to delete product');
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Title & Action Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 bg-brand-50 text-brand-600 border border-brand-200 rounded-2xl">
              <Box size={22} />
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-espresso-900 tracking-tight">
              Product Master Catalog
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-espresso-500 mt-1">
            Enterprise SKU master registry with supplier lead times, safety stock days, and INR costs.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <FeatureGuide
            title="Product Master Catalog & SKU Profiles"
            subtitle="Central supply chain parameters for every SKU"
            category="Master Data"
            whatItIs="The central registry for all inventory items. Defines SKU identifiers, category classifications, unit acquisition costs (INR ₹), supplier lead times (days), and minimum safety stock buffers."
            whyItMatters="Accurate product lead times and safety days drive automated reorder formulas, transfer ranking algorithms, and economic batch sizing across your supply chain."
            howToUse={[
              "Search by product name or SKU using the instant debounce search bar.",
              "Filter by categories loaded from your company's product catalog or by status.",
              "Managers and Admins can create new SKUs or modify lead time parameters."
            ]}
            proTip="Workers have read-only access to verify product specifications during physical counts and dispatches."
          />

          {can('products.create') && (
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowBulkModal(true)}
                className="bg-espresso-900 hover:bg-espresso-800 text-cream px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold shadow-sm flex items-center gap-1.5 transition-all"
              >
                <FileSpreadsheet size={16} className="text-brand-400" /> Bulk Import
              </button>
              <Link
                to="/products/new"
                className="bg-brand-600 hover:bg-brand-700 text-cream px-4 py-2 rounded-xl text-xs sm:text-sm font-bold shadow-terracotta flex items-center gap-1.5 transition-all"
              >
                <Plus size={16} /> New Product
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-[#FFFDF9] p-4 rounded-3xl shadow-editorial border border-espresso-200 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-espresso-400">
              <Search size={16} />
            </div>
            <input
              type="text"
              className="w-full pl-10 pr-8 py-2 text-xs sm:text-sm bg-espresso-50/70 border border-espresso-200 rounded-2xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600 transition-all font-medium text-espresso-900"
              placeholder="Search by product name, SKU, or barcode..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-3 top-2.5 text-espresso-400 hover:text-espresso-700">
                <X size={14} />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              className="border border-espresso-200 bg-espresso-50/70 text-espresso-800 rounded-2xl text-xs font-bold py-2 px-3 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-100 focus:border-brand-600"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="ACTIVE">Active SKUs</option>
              <option value="ARCHIVED">Archived SKUs</option>
            </select>
          </div>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pt-1 custom-scrollbar">
          <span className="text-[11px] font-bold text-espresso-400 mr-1 flex items-center gap-1 shrink-0">
            <Tag size={12} /> Category:
          </span>
          <button
            onClick={() => setCategory('')}
            className={`px-3 py-1 rounded-xl text-xs font-bold transition-all shrink-0 ${
              !category ? 'bg-brand-600 text-cream shadow-2xs' : 'bg-espresso-100 hover:bg-espresso-200 text-espresso-700'
            }`}
          >
            All
          </button>
          {categoriesList.map(cat => (
            <button
              key={cat}
              onClick={() => setCategory(category === cat ? '' : cat)}
              className={`px-3 py-1 rounded-xl text-xs font-bold transition-all shrink-0 ${
                category === cat ? 'bg-brand-600 text-cream shadow-2xs' : 'bg-espresso-100 hover:bg-espresso-200 text-espresso-700'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <LoadErrorState
          title="Could not load product catalog"
          message={typeof error === 'string' ? error : error.message}
          requestId={error.requestId}
          onRetry={fetchProducts}
        />
      )}

      {/* Catalog Table */}
      {loading ? (
        <div className="bg-[#FFFDF9] rounded-3xl p-12 text-center text-espresso-400 border border-espresso-200 animate-pulse text-xs">
          Loading catalog products...
        </div>
      ) : products.length === 0 ? (
        <div className="bg-[#FFFDF9] rounded-3xl border border-espresso-200 shadow-editorial p-12 text-center flex flex-col items-center justify-center">
          <div className="h-12 w-12 rounded-2xl bg-espresso-100 flex items-center justify-center text-espresso-400 mb-3">
            <Box size={24} />
          </div>
          <p className="text-sm font-bold text-espresso-900">No products found</p>
          <p className="text-xs text-espresso-500 mt-1 max-w-sm">
            {search ? 'Try adjusting your search criteria or category filter.' : 'Add your first SKU to begin inventory tracking.'}
          </p>
        </div>
      ) : (
        <div className="bg-[#FFFDF9] rounded-3xl shadow-editorial border border-espresso-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-espresso-100 flex items-center justify-between text-xs text-espresso-500 font-semibold bg-espresso-50/60">
            <span>Showing <strong className="text-espresso-900">{products.length}</strong> catalog items</span>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-espresso-100 text-xs">
              <thead className="bg-espresso-50/80">
                <tr className="text-espresso-500 uppercase tracking-wider font-extrabold text-left">
                  <th className="px-5 py-3.5">Product, SKU & Variants</th>
                  <th className="px-5 py-3.5">Tracking</th>
                  <th className="px-5 py-3.5">Category</th>
                  <th className="px-5 py-3.5">Unit of Measure</th>
                  <th className="px-5 py-3.5">Standard Cost / Price</th>
                  <th className="px-5 py-3.5">Safety Buffer</th>
                  <th className="px-5 py-3.5">Status</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-espresso-100/70">
                {products.map((product) => (
                  <tr key={product._id} className="hover:bg-espresso-50/70 transition-colors">
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-3">
                        <div className="h-9 w-9 rounded-xl bg-gradient-to-tr from-brand-50 to-brand-100 border border-brand-200 flex items-center justify-center text-brand-700 font-extrabold text-xs shrink-0">
                          {product.name?.substring(0, 2).toUpperCase() || 'SK'}
                        </div>
                        <div>
                          <div className="font-extrabold text-espresso-900">{product.name}</div>
                          <div className="text-[11px] font-mono text-espresso-400 mt-0.5">
                            {product.sku}
                            {product.barcode && <span className="ml-2 text-espresso-500">Barcode: {product.barcode}</span>}
                          </div>
                          {product.parentProduct && (
                            <div className="text-[10px] text-brand-600 font-semibold mt-0.5 flex items-center gap-1">
                              <GitBranch size={11} /> Variant of {product.parentProduct.name || 'Base Product'} ({product.parentProduct.sku})
                            </div>
                          )}
                          {Array.isArray(product.variantAttributes) && product.variantAttributes.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {product.variantAttributes.map((attr, idx) => (
                                <span
                                  key={idx}
                                  className="text-[10px] bg-brand-50 text-brand-700 border border-brand-200/70 px-1.5 py-0.5 rounded font-semibold"
                                >
                                  {attr.name}: {attr.value}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    <td className="px-5 py-3.5 whitespace-nowrap">
                      {(() => {
                        const tMeta = getTrackingModeMeta(product.trackingMode || 'QUANTITY');
                        return (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                              tMeta.readyForDailyUse
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                            }`}
                            title={tMeta.statusLabel}
                          >
                            {tMeta.shortLabel}{!tMeta.readyForDailyUse ? ' (Planned)' : ''}
                          </span>
                        );
                      })()}
                    </td>

                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded-md font-bold text-[11px] bg-slate-100 text-slate-700">
                        {product.category || 'General'}
                      </span>
                    </td>

                    <td className="px-5 py-3.5 whitespace-nowrap text-slate-600 font-semibold">
                      {product.unitOfMeasure || 'Units'}
                    </td>

                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <div className="flex flex-wrap gap-1">
                        {product.prices && product.prices.length > 0 ? (
                          product.prices.map((p, idx) => (
                            <span key={idx} className="bg-emerald-50 text-emerald-700 border border-emerald-200/70 font-mono font-bold text-[11px] px-2 py-0.5 rounded-md">
                              ₹{p.amount?.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-400 italic">Not set</span>
                        )}
                      </div>
                    </td>

                    <td className="px-5 py-3.5 whitespace-nowrap text-slate-600">
                      <div className="font-semibold text-slate-900">{product.reorderLevel ?? 10} units</div>
                      <div className="text-[10px] text-slate-400">Low-stock alert threshold</div>
                    </td>

                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <span className={`px-2.5 py-1 inline-flex text-[11px] font-extrabold rounded-full ${
                        product.status === 'ACTIVE' 
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' 
                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                      }`}>
                        {product.status}
                      </span>
                    </td>

                    <td className="px-5 py-3.5 whitespace-nowrap text-right space-x-1">
                      {can('products.create') && !product.parentProduct && (
                        <Link
                          to={`/products/new?parentProductId=${product._id}`}
                          className="p-1.5 hover:bg-indigo-50 text-indigo-600 rounded-lg inline-flex items-center transition-colors"
                          title="Add Variant SKU"
                        >
                          <GitBranch size={15} />
                        </Link>
                      )}
                      {can('products.update') && (
                        <Link 
                          to={`/products/${product._id}/edit`} 
                          className="p-1.5 hover:bg-indigo-50 text-indigo-600 rounded-lg inline-flex items-center transition-colors"
                          title="Edit Product"
                        >
                          <Edit size={16} />
                        </Link>
                      )}
                      {canDeleteProduct && (
                        <button 
                          onClick={() => handleDelete(product._id, product.name)} 
                          className="p-1.5 hover:bg-rose-50 text-rose-600 rounded-lg inline-flex items-center transition-colors"
                          title="Delete Product"
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                      {!canCreateOrEditProduct && !canDeleteProduct && (
                        <span className="text-slate-400 text-xs italic">View only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bulk Import Modal */}
      <BulkImportModal
        isOpen={showBulkModal}
        onClose={() => setShowBulkModal(false)}
        entityType="products"
        onSuccess={() => {
          fetchProducts();
          fetchCategories();
        }}
      />
    </div>
  );
};

export default Products;
