/**
 * Single Authoritative RBAC Configuration for KarkhanaFlow.
 * Normalized business roles: COMPANY_ADMIN | MANAGER | WORKER
 * Legacy system role 'ADMIN' normalizes to 'COMPANY_ADMIN'.
 */

const BUSINESS_ROLES = ['COMPANY_ADMIN', 'MANAGER', 'WORKER'];

const ROLE_LABELS = {
  COMPANY_ADMIN: 'Company Admin',
  MANAGER: 'Manager',
  WORKER: 'Worker',
};

const ROLE_DESCRIPTIONS = {
  COMPANY_ADMIN: 'Full company authority: manages company settings, team & roles, warehouses, approvals, financial reports, and billing.',
  MANAGER: 'Operations & financial manager: manages catalog, suppliers, purchases, invoices, payments, approvals, valuation, and ledger.',
  WORKER: 'Warehouse floor operator: creates receipts, deliveries, returns, transfer requests, adjustment requests, and submits stock counts.',
};

const PERMISSION_MODULES = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    permissions: [
      { key: 'dashboard.view', label: 'View Dashboard', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
    ],
  },
  {
    key: 'products',
    label: 'Products & Catalog',
    permissions: [
      { key: 'products.view', label: 'View Products', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'products.create', label: 'Create Products & Bulk Import', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'products.update', label: 'Edit Products', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'products.delete', label: 'Permanently Delete Products', roles: ['COMPANY_ADMIN'] },
      { key: 'products.export', label: 'Export Products', roles: ['COMPANY_ADMIN', 'MANAGER'] },
    ],
  },
  {
    key: 'warehouses',
    label: 'Warehouses',
    permissions: [
      { key: 'warehouses.view', label: 'View Assigned Warehouses', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'warehouses.create', label: 'Create Warehouses', roles: ['COMPANY_ADMIN'] },
      { key: 'warehouses.update', label: 'Edit Warehouses & Status', roles: ['COMPANY_ADMIN'] },
      { key: 'warehouses.archive', label: 'Archive / Restore Warehouses', roles: ['COMPANY_ADMIN'] },
      { key: 'warehouses.delete', label: 'Delete Warehouses', roles: ['COMPANY_ADMIN'] },
    ],
  },
  {
    key: 'inventory',
    label: 'Stock & Lookups',
    permissions: [
      { key: 'inventory.view', label: 'View Stock Balances, Serials & Lots', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
    ],
  },
  {
    key: 'suppliers',
    label: 'Suppliers',
    permissions: [
      { key: 'suppliers.view', label: 'View Suppliers', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'suppliers.create', label: 'Create Suppliers', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'suppliers.update', label: 'Edit, Activate / Archive Suppliers', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'suppliers.delete', label: 'Permanently Delete Suppliers', roles: ['COMPANY_ADMIN'] },
    ],
  },
  {
    key: 'purchases',
    label: 'Purchase Orders',
    permissions: [
      { key: 'purchases.view', label: 'View Purchase Orders', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'purchases.create', label: 'Create Purchase Orders', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'purchases.update', label: 'Edit Purchase Orders', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'purchases.approve', label: 'Approve Purchase Orders', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'purchases.cancel', label: 'Cancel Purchase Orders', roles: ['COMPANY_ADMIN', 'MANAGER'] },
    ],
  },
  {
    key: 'receipts',
    label: 'Goods Receipts',
    permissions: [
      { key: 'receipts.view', label: 'View Goods Receipts', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'receipts.create', label: 'Create & Receive Goods', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'receipts.update', label: 'Edit Receipt Drafts', roles: ['COMPANY_ADMIN', 'MANAGER'] },
    ],
  },
  {
    key: 'deliveries',
    label: 'Deliveries',
    permissions: [
      { key: 'deliveries.view', label: 'View Delivery Orders', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'deliveries.create', label: 'Create & Confirm Deliveries', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'deliveries.update', label: 'Edit Delivery Drafts', roles: ['COMPANY_ADMIN', 'MANAGER'] },
    ],
  },
  {
    key: 'returns',
    label: 'Customer Returns',
    permissions: [
      { key: 'returns.view', label: 'View Customer Returns', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'returns.create', label: 'Record Customer Returns', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
    ],
  },
  {
    key: 'invoices',
    label: 'Invoices & Billing',
    permissions: [
      { key: 'invoices.view', label: 'View Invoices', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'invoices.create', label: 'Create Standalone Invoices', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'invoices.createFromDelivery', label: 'Generate Invoice From Delivery', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'invoices.update', label: 'Edit Invoices', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'invoices.cancel', label: 'Cancel / Void Invoices', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'invoices.export', label: 'Export Financial Invoice Spreadsheets', roles: ['COMPANY_ADMIN', 'MANAGER'] },
    ],
  },
  {
    key: 'payments',
    label: 'Payments & Reconciliation',
    permissions: [
      { key: 'payments.view', label: 'View Payment History & Receipts', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'payments.create', label: 'Record Customer Payments', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'payments.updateClearance', label: 'Update Payment Clearance Status', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'payments.export', label: 'Export Payment Ledgers', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'payments.reconcile', label: 'Run Financial Reconciliation', roles: ['COMPANY_ADMIN', 'MANAGER'] },
    ],
  },
  {
    key: 'transfers',
    label: 'Stock Transfers',
    permissions: [
      { key: 'transfers.view', label: 'View Stock Transfers', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'transfers.create', label: 'Request / Create Transfers', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'transfers.approve', label: 'Approve & Authorize Transfers', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'transfers.reject', label: 'Reject Transfers', roles: ['COMPANY_ADMIN', 'MANAGER'] },
    ],
  },
  {
    key: 'adjustments',
    label: 'Stock Adjustments',
    permissions: [
      { key: 'adjustments.view', label: 'View Stock Adjustments', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'adjustments.request', label: 'Submit Adjustment Requests', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'adjustments.approve', label: 'Approve & Apply Stock Adjustments', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'adjustments.reject', label: 'Reject Adjustment Requests', roles: ['COMPANY_ADMIN', 'MANAGER'] },
    ],
  },
  {
    key: 'audits',
    label: 'Physical Stock Counting',
    permissions: [
      { key: 'audits.view', label: 'View Counting Sessions', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'audits.create', label: 'Create Counting Sessions', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'audits.count', label: 'Enter Physical Counts', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'audits.submit', label: 'Submit Counts For Review', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'audits.approve', label: 'Approve Stock Counts', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'audits.reject', label: 'Reject Stock Counts', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'audits.recount', label: 'Request Recount', roles: ['COMPANY_ADMIN', 'MANAGER'] },
    ],
  },
  {
    key: 'reports',
    label: 'Financial & Stock Reports',
    permissions: [
      { key: 'ledger.view', label: 'View Stock Ledger', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'ledger.export', label: 'Export Stock Ledger', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'valuation.view', label: 'View FIFO Inventory Valuation', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'valuation.export', label: 'Export Valuation Excel & PDF', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'aging.view', label: 'View Stock Aging Analysis', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'aging.export', label: 'Export Stock Aging Report', roles: ['COMPANY_ADMIN', 'MANAGER'] },
    ],
  },
  {
    key: 'team',
    label: 'Team & Access',
    permissions: [
      { key: 'team.view', label: 'View Team Directory', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'team.invite', label: 'Invite Team Members', roles: ['COMPANY_ADMIN'] },
      { key: 'team.create', label: 'Create / Direct-Add Members', roles: ['COMPANY_ADMIN'] },
      { key: 'team.update', label: 'Edit Member Details', roles: ['COMPANY_ADMIN'] },
      { key: 'team.changeRole', label: 'Change Member Roles', roles: ['COMPANY_ADMIN'] },
      { key: 'team.assignWarehouses', label: 'Assign Warehouse Access', roles: ['COMPANY_ADMIN'] },
      { key: 'team.suspend', label: 'Suspend & Reactivate Members', roles: ['COMPANY_ADMIN'] },
      { key: 'team.requestRemoval', label: 'Request Worker Removal', roles: ['COMPANY_ADMIN', 'MANAGER'] },
      { key: 'team.approveRemoval', label: 'Approve / Reject Removals', roles: ['COMPANY_ADMIN'] },
      { key: 'team.remove', label: 'Remove Team Members', roles: ['COMPANY_ADMIN'] },
      { key: 'team.viewActivity', label: 'View Team Activity Log', roles: ['COMPANY_ADMIN', 'MANAGER'] },
    ],
  },
  {
    key: 'company',
    label: 'Company Settings & Brand',
    permissions: [
      { key: 'company.viewSettings', label: 'View Company Settings', roles: ['COMPANY_ADMIN'] },
      { key: 'company.updateSettings', label: 'Edit Company, Tax & Billing Settings', roles: ['COMPANY_ADMIN'] },
      { key: 'company.uploadLogo', label: 'Upload Company Logo & Brand Assets', roles: ['COMPANY_ADMIN'] },
      { key: 'company.removeLogo', label: 'Remove Company Logo & Brand Assets', roles: ['COMPANY_ADMIN'] },
    ],
  },
  {
    key: 'profile',
    label: 'Personal Profile',
    permissions: [
      { key: 'profile.viewOwn', label: 'View Own Profile', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'profile.updateOwn', label: 'Edit Own Profile & Preferences', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'profile.uploadAvatar', label: 'Upload Own Profile Picture', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'profile.removeAvatar', label: 'Remove Own Profile Picture', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
      { key: 'profile.changePassword', label: 'Change Own Password', roles: ['COMPANY_ADMIN', 'MANAGER', 'WORKER'] },
    ],
  },
];

const ALL_PERMISSIONS = new Set();
const PERMISSION_META = {};
const ROLE_PERMISSIONS_MAP = {
  COMPANY_ADMIN: new Set(),
  MANAGER: new Set(),
  WORKER: new Set(),
};

for (const mod of PERMISSION_MODULES) {
  for (const perm of mod.permissions) {
    ALL_PERMISSIONS.add(perm.key);
    PERMISSION_META[perm.key] = {
      key: perm.key,
      label: perm.label,
      moduleKey: mod.key,
      moduleLabel: mod.label,
      roles: [...perm.roles],
    };
    for (const r of perm.roles) {
      if (ROLE_PERMISSIONS_MAP[r]) {
        ROLE_PERMISSIONS_MAP[r].add(perm.key);
      }
    }
  }
}

module.exports = {
  BUSINESS_ROLES,
  ROLE_LABELS,
  ROLE_DESCRIPTIONS,
  PERMISSION_MODULES,
  ALL_PERMISSIONS,
  PERMISSION_META,
  ROLE_PERMISSIONS_MAP,
};
