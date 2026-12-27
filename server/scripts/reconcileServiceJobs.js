/**
 * Read-Only Service Jobs Reconciliation & Outstanding Issued Parts Report
 *
 * Inspects legacy ServiceJob records and identifies unresolved service jobs holding
 * issued spare parts. Never modifies, consumes, returns, or deletes stock.
 *
 * Usage:
 *   node scripts/reconcileServiceJobs.js
 *   node scripts/reconcileServiceJobs.js --company <id|code>
 */

const path = require('path');
const mongoose = require('mongoose');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const Company = require('../models/Company');
const ServiceJob = require('../models/ServiceJob');
const SerialUnit = require('../models/SerialUnit');

async function generateServiceJobReconciliationReport({ companyId = null } = {}) {
  const filter = {};
  if (companyId) filter.company = new mongoose.Types.ObjectId(companyId);

  const jobs = await ServiceJob.find(filter)
    .populate('warehouse', 'name code')
    .populate('parts.product', 'name sku unitOfMeasure')
    .sort({ createdAt: -1 })
    .lean();

  const unresolvedJobs = [];
  const completedCount = jobs.filter((j) => j.status === 'COMPLETED').length;
  const cancelledCount = jobs.filter((j) => j.status === 'CANCELLED').length;

  for (const job of jobs) {
    if (['OPEN', 'PARTS_ISSUED', 'IN_PROGRESS'].includes(job.status)) {
      const partLines = (job.parts || []).map((line) => {
        const issued = Number(line.issuedQuantity) || 0;
        const used = Number(line.usedQuantity) || 0;
        const returned = Number(line.returnedQuantity) || 0;
        const outstanding = Math.max(0, issued - used - returned);
        return {
          productId: line.product?._id || line.product,
          sku: line.product?.sku || '',
          name: line.product?.name || '',
          unitOfMeasure: line.product?.unitOfMeasure || 'Units',
          issuedQuantity: issued,
          usedQuantity: used,
          returnedQuantity: returned,
          outstandingQuantity: outstanding,
          issuedSerialsCount: (line.issuedSerials || []).length,
        };
      });

      const issuedSerials = await SerialUnit.find({
        company: job.company,
        issuedToServiceJob: job._id,
        status: 'ISSUED',
      })
        .select('serialNumber product')
        .lean();

      unresolvedJobs.push({
        serviceJobId: job._id,
        jobNumber: job.jobNumber,
        title: job.title,
        status: job.status,
        companyId: job.company,
        warehouse: job.warehouse ? `${job.warehouse.name} (${job.warehouse.code})` : job.warehouse,
        technicianName: job.technicianName,
        totalOutstandingUnits: partLines.reduce((sum, p) => sum + p.outstandingQuantity, 0),
        partsWithOutstandingStock: partLines.filter((p) => p.outstandingQuantity > 0 || p.issuedQuantity > 0),
        unresolvedIssuedSerials: issuedSerials.map((s) => s.serialNumber),
        recommendedAction:
          partLines.some((p) => p.outstandingQuantity > 0)
            ? 'Review physical parts with technician; record any returned spares via a Stock Receipt or Adjustment before closing.'
            : 'No outstanding parts; safe for administrative archival.',
      });
    }
  }

  return {
    readOnly: true,
    generatedAt: new Date().toISOString(),
    summary: {
      totalServiceJobs: jobs.length,
      completedJobs: completedCount,
      cancelledJobs: cancelledCount,
      unresolvedJobsCount: unresolvedJobs.length,
      jobsHoldingUnreconciledStock: unresolvedJobs.filter((j) => j.totalOutstandingUnits > 0).length,
    },
    unresolvedJobs,
  };
}

if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const compIdx = args.indexOf('--company');
    const companyArg = compIdx !== -1 ? args[compIdx + 1] : null;

    if (!process.env.MONGO_URI) {
      console.error('MONGO_URI is required.');
      process.exit(1);
    }
    await mongoose.connect(process.env.MONGO_URI);
    try {
      let companyId = null;
      if (companyArg) {
        if (mongoose.Types.ObjectId.isValid(companyArg)) {
          companyId = companyArg;
        } else {
          const comp = await Company.findOne({ code: String(companyArg).toUpperCase() }).select('_id');
          if (!comp) throw new Error(`Company '${companyArg}' not found.`);
          companyId = comp._id;
        }
      }
      const report = await generateServiceJobReconciliationReport({ companyId });
      console.log(JSON.stringify(report, null, 2));
    } finally {
      await mongoose.disconnect();
    }
  })().catch((err) => {
    console.error('Service job reconciliation report failed:', err.message);
    process.exit(1);
  });
}

module.exports = {
  generateServiceJobReconciliationReport,
};
