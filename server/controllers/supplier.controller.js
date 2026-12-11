const asyncHandler = require('express-async-handler');
const Supplier = require('../models/Supplier');
const PurchaseOrder = require('../models/PurchaseOrder');

// @desc    List company suppliers
// @route   GET /api/v1/suppliers
// @access  Private
const getSuppliers = asyncHandler(async (req, res) => {
  const { search, status } = req.query;
  const filter = { company: req.company._id };
  if (status && status !== 'ALL') filter.status = status;
  if (search && search.trim()) {
    const q = search.trim();
    filter.$or = [
      { name: { $regex: q, $options: 'i' } },
      { code: { $regex: q, $options: 'i' } },
      { contactPerson: { $regex: q, $options: 'i' } },
      { email: { $regex: q, $options: 'i' } },
    ];
  }
  const suppliers = await Supplier.find(filter).sort({ createdAt: -1 });
  res.json(suppliers);
});

// @desc    Create supplier inside active company
// @route   POST /api/v1/suppliers
// @access  Private (COMPANY_ADMIN, MANAGER)
const createSupplier = asyncHandler(async (req, res) => {
  const { name, code, contactPerson, email, phone, gstin, address, paymentTermsDays, notes } = req.body;
  if (!name || !name.trim()) {
    res.status(400);
    throw new Error('Supplier name is required');
  }

  const cleanCode = code ? String(code).trim().toUpperCase() : '';
  if (cleanCode) {
    const existing = await Supplier.findOne({ company: req.company._id, code: cleanCode });
    if (existing) {
      res.status(400);
      throw new Error(`Supplier with code '${cleanCode}' already exists in active company`);
    }
  }

  const supplier = await Supplier.create({
    company: req.company._id,
    owner: req.user._id,
    name: name.trim(),
    code: cleanCode,
    contactPerson: contactPerson || '',
    email: email || '',
    phone: phone || '',
    gstin: gstin ? String(gstin).trim().toUpperCase() : '',
    address: address || '',
    paymentTermsDays: paymentTermsDays !== undefined ? Number(paymentTermsDays) : 30,
    notes: notes || '',
  });

  res.status(201).json(supplier);
});

// @desc    Get single supplier in active company
// @route   GET /api/v1/suppliers/:id
// @access  Private
const getSupplierById = asyncHandler(async (req, res) => {
  const supplier = await Supplier.findOne({ _id: req.params.id, company: req.company._id });
  if (!supplier) {
    res.status(404);
    throw new Error('Supplier not found');
  }
  res.json(supplier);
});

// @desc    Update supplier
// @route   PUT /api/v1/suppliers/:id
// @access  Private (COMPANY_ADMIN, MANAGER)
const updateSupplier = asyncHandler(async (req, res) => {
  const supplier = await Supplier.findOne({ _id: req.params.id, company: req.company._id });
  if (!supplier) {
    res.status(404);
    throw new Error('Supplier not found');
  }

  const { name, code, contactPerson, email, phone, gstin, address, paymentTermsDays, notes, status } = req.body;
  if (code !== undefined) {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (cleanCode && cleanCode !== supplier.code) {
      const dup = await Supplier.findOne({ company: req.company._id, code: cleanCode, _id: { $ne: supplier._id } });
      if (dup) {
        res.status(400);
        throw new Error(`Supplier with code '${cleanCode}' already exists`);
      }
    }
    supplier.code = cleanCode;
  }
  if (name !== undefined && name.trim()) supplier.name = name.trim();
  if (contactPerson !== undefined) supplier.contactPerson = contactPerson;
  if (email !== undefined) supplier.email = email;
  if (phone !== undefined) supplier.phone = phone;
  if (gstin !== undefined) supplier.gstin = String(gstin).trim().toUpperCase();
  if (address !== undefined) supplier.address = address;
  if (paymentTermsDays !== undefined) supplier.paymentTermsDays = Number(paymentTermsDays);
  if (notes !== undefined) supplier.notes = notes;
  if (status && ['ACTIVE', 'ARCHIVED'].includes(status)) supplier.status = status;

  const updated = await supplier.save();
  res.json(updated);
});

// @desc    Delete supplier (blocked if linked purchase orders exist)
// @route   DELETE /api/v1/suppliers/:id
// @access  Private (COMPANY_ADMIN)
const deleteSupplier = asyncHandler(async (req, res) => {
  const supplier = await Supplier.findOne({ _id: req.params.id, company: req.company._id });
  if (!supplier) {
    res.status(404);
    throw new Error('Supplier not found');
  }

  const linkedPo = await PurchaseOrder.findOne({ company: req.company._id, supplier: supplier._id }).select('_id poNumber');
  if (linkedPo) {
    res.status(400);
    throw new Error(`Cannot delete supplier linked to purchase order ${linkedPo.poNumber}. Archive it instead.`);
  }

  await supplier.deleteOne();
  res.json({ message: 'Supplier removed' });
});

module.exports = {
  getSuppliers,
  createSupplier,
  getSupplierById,
  updateSupplier,
  deleteSupplier,
};
