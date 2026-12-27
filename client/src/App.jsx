import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import { AuthProvider } from './context/AuthContext';
import ErrorBoundary from './components/ErrorBoundary';
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';
import ForgotPassword from './pages/auth/ForgotPassword';
import ResetPassword from './pages/auth/ResetPassword';
import Products from './pages/Products';
import ProductForm from './pages/ProductForm';
import Warehouses from './pages/Warehouses';
import WarehouseForm from './pages/WarehouseForm';
import WarehouseDetails from './pages/WarehouseDetails';
import StockOverview from './pages/StockOverview';
import Receipts from './pages/Receipts';
import ReceiptForm from './pages/ReceiptForm';
import Deliveries from './pages/Deliveries';
import DeliveryForm from './pages/DeliveryForm';
import Transfers from './pages/Transfers';
import TransferForm from './pages/TransferForm';
import Adjustments from './pages/Adjustments';
import AdjustmentForm from './pages/AdjustmentForm';
import Dashboard from './pages/Dashboard';
import StockLedger from './pages/StockLedger';
import SerialLookup from './pages/SerialLookup';
import LotLookup from './pages/LotLookup';
import PurchaseOrders from './pages/PurchaseOrders';
import Suppliers from './pages/Suppliers';
import StockAging from './pages/StockAging';
import InventoryValuation from './pages/InventoryValuation';
import AuditList from './pages/AuditList';
import AuditForm from './pages/AuditForm';
import AuditReview from './pages/AuditReview';
import CompanyOnboarding from './pages/CompanyOnboarding';
import TeamManagement from './pages/TeamManagement';
import Profile from './pages/Profile';
import Settings from './pages/Settings';
import Invoices from './pages/Invoices';

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <Toaster
          position="top-right"
          toastOptions={{
            duration: 3600,
            style: {
              background: '#282320',
              color: '#FFF2E6',
              border: '1px solid rgba(255, 242, 230, 0.14)',
              borderRadius: '14px',
              padding: '12px 16px',
              fontSize: '13px',
              fontWeight: 600,
              boxShadow: '0 14px 32px -10px rgba(40, 35, 32, 0.38)',
            },
            success: {
              iconTheme: { primary: '#FF784E', secondary: '#282320' },
            },
            error: {
              style: {
                background: '#FFFDF9',
                color: '#762616',
                border: '1px solid #FFC7AA',
              },
              iconTheme: { primary: '#DE4C27', secondary: '#FFF4EE' },
            },
          }}
        />
        <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />

          <Route element={<ProtectedRoute />}>
            {/* Standalone Onboarding Route for users without active company */}
            <Route path="/onboarding" element={<CompanyOnboarding />} />

            <Route path="/" element={<Layout />}>
              <Route index element={<Dashboard />} />
              
              {/* User Profile & Enterprise Settings */}
              <Route path="profile" element={<Profile />} />
              <Route path="settings" element={<Settings />} />

              {/* Removed modules redirect safely to retained core pages */}
              <Route path="intelligence" element={<Navigate to="/stock-overview" replace />} />
              <Route path="forecasting" element={<Navigate to="/stock-overview" replace />} />
              <Route path="stock-planning" element={<Navigate to="/stock-overview" replace />} />
              <Route path="production" element={<Navigate to="/stock-overview" replace />} />
              <Route path="boms" element={<Navigate to="/products" replace />} />
              <Route path="service-jobs" element={<Navigate to="/deliveries" replace />} />
              <Route path="reservations" element={<Navigate to="/stock-overview" replace />} />

              {/* Team & Company Management */}
              <Route path="team" element={<TeamManagement />} />

              <Route path="products" element={<Products />} />
              <Route path="products/new" element={<ProductForm />} />
              <Route path="products/:id/edit" element={<ProductForm />} />
              
              <Route path="warehouses" element={<Warehouses />} />
              <Route path="warehouses/new" element={<WarehouseForm />} />
              <Route path="warehouses/:id" element={<WarehouseDetails />} />
              <Route path="warehouses/:id/edit" element={<WarehouseForm />} />
              
              <Route path="stock-overview" element={<StockOverview />} />
              <Route path="serials" element={<SerialLookup />} />
              <Route path="lots" element={<LotLookup />} />
              <Route path="ledger" element={<StockLedger />} />
              
              <Route path="receipts" element={<Receipts />} />
              <Route path="receipts/new" element={<ReceiptForm />} />
              <Route path="receipts/:id/edit" element={<ReceiptForm />} />
              <Route path="purchase-orders" element={<PurchaseOrders />} />
              <Route path="suppliers" element={<Suppliers />} />
              <Route path="deliveries" element={<Deliveries />} />
              <Route path="deliveries/new" element={<DeliveryForm />} />
              <Route path="invoices" element={<Invoices />} />
              <Route path="payments" element={<Navigate to="/invoices?tab=payments" replace />} />
              <Route path="transfers" element={<Transfers />} />
              <Route path="transfers/new" element={<TransferForm />} />
              <Route path="adjustments" element={<Adjustments />} />
              <Route path="adjustments/new" element={<AdjustmentForm />} />
              
              {/* Reports */}
              <Route path="aging" element={<StockAging />} />
              <Route path="valuation" element={<InventoryValuation />} />
              <Route path="approvals" element={<Navigate to="/transfers?tab=approvals" replace />} />
              <Route path="audits" element={<AuditList />} />
              <Route path="audits/new" element={<AuditForm />} />
              <Route path="audits/:id/count" element={<AuditForm />} />
              <Route path="audits/:id/review" element={<AuditReview />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
