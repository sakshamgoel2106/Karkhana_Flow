import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import PermissionRoute from './components/PermissionRoute';
import { AuthProvider } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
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

            <Route path="/" element={<SocketProvider><Layout /></SocketProvider>}>
              <Route index element={<PermissionRoute permission="dashboard.view"><Dashboard /></PermissionRoute>} />
              
              {/* User Profile & Enterprise Settings */}
              <Route path="profile" element={<PermissionRoute permission="profile.viewOwn"><Profile /></PermissionRoute>} />
              <Route path="settings" element={<PermissionRoute permission="company.viewSettings"><Settings /></PermissionRoute>} />

              {/* Removed modules redirect safely to retained core pages */}
              <Route path="intelligence" element={<Navigate to="/stock-overview" replace />} />
              <Route path="forecasting" element={<Navigate to="/stock-overview" replace />} />
              <Route path="stock-planning" element={<Navigate to="/stock-overview" replace />} />
              <Route path="production" element={<Navigate to="/stock-overview" replace />} />
              <Route path="boms" element={<Navigate to="/products" replace />} />
              <Route path="service-jobs" element={<Navigate to="/deliveries" replace />} />
              <Route path="reservations" element={<Navigate to="/stock-overview" replace />} />

              {/* Team & Company Management */}
              <Route path="team" element={<PermissionRoute permission="team.view"><TeamManagement /></PermissionRoute>} />

              <Route path="products" element={<PermissionRoute permission="products.view"><Products /></PermissionRoute>} />
              <Route path="products/new" element={<PermissionRoute permission="products.create"><ProductForm /></PermissionRoute>} />
              <Route path="products/:id/edit" element={<PermissionRoute permission="products.update"><ProductForm /></PermissionRoute>} />
              
              <Route path="warehouses" element={<PermissionRoute permission="warehouses.view"><Warehouses /></PermissionRoute>} />
              <Route path="warehouses/new" element={<PermissionRoute permission="warehouses.create"><WarehouseForm /></PermissionRoute>} />
              <Route path="warehouses/:id" element={<PermissionRoute permission="warehouses.view"><WarehouseDetails /></PermissionRoute>} />
              <Route path="warehouses/:id/edit" element={<PermissionRoute permission="warehouses.update"><WarehouseForm /></PermissionRoute>} />
              
              <Route path="stock-overview" element={<PermissionRoute permission="inventory.view"><StockOverview /></PermissionRoute>} />
              <Route path="serials" element={<PermissionRoute permission="inventory.view"><SerialLookup /></PermissionRoute>} />
              <Route path="lots" element={<PermissionRoute permission="inventory.view"><LotLookup /></PermissionRoute>} />
              <Route path="ledger" element={<PermissionRoute permission="ledger.view"><StockLedger /></PermissionRoute>} />
              
              <Route path="receipts" element={<PermissionRoute permission="receipts.view"><Receipts /></PermissionRoute>} />
              <Route path="receipts/new" element={<PermissionRoute permission="receipts.create"><ReceiptForm /></PermissionRoute>} />
              <Route path="receipts/:id/edit" element={<PermissionRoute permission="receipts.update"><ReceiptForm /></PermissionRoute>} />
              <Route path="purchase-orders" element={<PermissionRoute permission="purchases.view"><PurchaseOrders /></PermissionRoute>} />
              <Route path="suppliers" element={<PermissionRoute permission="suppliers.view"><Suppliers /></PermissionRoute>} />
              <Route path="deliveries" element={<PermissionRoute permission="deliveries.view"><Deliveries /></PermissionRoute>} />
              <Route path="deliveries/new" element={<PermissionRoute permission="deliveries.create"><DeliveryForm /></PermissionRoute>} />
              <Route path="invoices" element={<PermissionRoute permission="invoices.view"><Invoices /></PermissionRoute>} />
              <Route path="payments" element={<Navigate to="/invoices?tab=payments" replace />} />
              <Route path="transfers" element={<PermissionRoute permission="transfers.view"><Transfers /></PermissionRoute>} />
              <Route path="transfers/new" element={<PermissionRoute permission="transfers.create"><TransferForm /></PermissionRoute>} />
              <Route path="adjustments" element={<PermissionRoute permission="adjustments.view"><Adjustments /></PermissionRoute>} />
              <Route path="adjustments/new" element={<PermissionRoute permission="adjustments.request"><AdjustmentForm /></PermissionRoute>} />
              
              {/* Reports */}
              <Route path="aging" element={<PermissionRoute permission="aging.view"><StockAging /></PermissionRoute>} />
              <Route path="valuation" element={<PermissionRoute permission="valuation.view"><InventoryValuation /></PermissionRoute>} />
              <Route path="approvals" element={<Navigate to="/transfers?tab=approvals" replace />} />
              <Route path="audits" element={<PermissionRoute permission="audits.view"><AuditList /></PermissionRoute>} />
              <Route path="audits/new" element={<PermissionRoute permission="audits.create"><AuditForm /></PermissionRoute>} />
              <Route path="audits/:id/count" element={<PermissionRoute permission="audits.count"><AuditForm /></PermissionRoute>} />
              <Route path="audits/:id/review" element={<PermissionRoute permission="audits.view"><AuditReview /></PermissionRoute>} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
