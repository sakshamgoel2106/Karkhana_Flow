const asyncHandler = require('express-async-handler');
const { getAllReplenishmentRecommendations } = require('../services/replenishment.service');
const { getAllTransferOpportunities, createTransferProposal } = require('../services/transferOptimizer.service');
const { getDailyDemandSeries, generateForecast } = require('./../services/forecasting.service');
const { runInventorySimulation } = require('../services/simulation.service');
const { handleCopilotChat } = require('../services/copilot.service');
const intelligenceCache = require('../services/intelligenceCache.service');
const Warehouse = require('../models/Warehouse');
const Product = require('../models/Product');
const { getWarehouseScope, assertWarehouseAccess } = require('../middleware/auth.middleware');

// @desc    Get high-level intelligence KPIs and risk summary
// @route   GET /api/v1/intelligence/overview
// @access  Private
const getOverview = asyncHandler(async (req, res) => {
  const forceRefresh = req.query.refresh === 'true' || req.headers['x-refresh'] === 'true';
  const companyId = req.company._id;
  const scope = getWarehouseScope(req);
  const scopePrefix = intelligenceCache.buildScopePrefix(companyId, scope.allowedWarehouseIds);
  const cacheKey = `${scopePrefix}:overview`;

  const { data, fromCache, cachedAt } = await intelligenceCache.fetchOrCompute(
    cacheKey,
    async () => {
      const recommendations = await getAllReplenishmentRecommendations({
        companyId,
        allowedWarehouseIds: scope.allowedWarehouseIds
      });
      const transferOpportunities = await getAllTransferOpportunities(recommendations, {
        companyId,
        allowedWarehouseIds: scope.allowedWarehouseIds
      });

      const critical = recommendations.filter(r => r.riskCategory === 'CRITICAL');
      const highRisk = recommendations.filter(r => r.riskCategory === 'HIGH_RISK');
      const reorderSoon = recommendations.filter(r => r.riskCategory === 'REORDER_SOON');
      const excess = recommendations.filter(r => r.riskCategory === 'EXCESS');

      const totalValueAtRisk = critical.reduce((sum, r) => sum + (r.metrics.estimatedFinancialImpact || 0), 0);

      const excessValue = excess.reduce((sum, r) => {
        return sum + (r.metrics.availableToPromise * (r.product.unitCost || 0));
      }, 0);

      // Avoidable purchases via transfers
      let avoidablePurchasesValue = 0;
      transferOpportunities.forEach(opp => {
        if (opp.options && opp.options.length > 0) {
          avoidablePurchasesValue += opp.options[0].capitalPreserved;
        }
      });

      return {
        kpis: {
          criticalCount: critical.length,
          highRiskCount: highRisk.length,
          reorderSoonCount: reorderSoon.length,
          excessCount: excess.length,
          totalRecommendations: critical.length + highRisk.length + reorderSoon.length,
          totalValueAtRisk: +totalValueAtRisk.toFixed(2),
          excessValue: +excessValue.toFixed(2),
          avoidablePurchasesValue: +avoidablePurchasesValue.toFixed(2),
          transferOpportunitiesCount: transferOpportunities.length
        },
        topCriticalItems: critical.slice(0, 5),
        topTransferOpportunities: transferOpportunities.slice(0, 5)
      };
    },
    120,
    forceRefresh,
    companyId
  );

  res.json({
    ...data,
    meta: { fromCache, cachedAt }
  });
});

// @desc    Get prioritized replenishment recommendations
// @route   GET /api/v1/intelligence/recommendations
// @access  Private
const getRecommendations = asyncHandler(async (req, res) => {
  const { warehouse, product, riskCategory, refresh } = req.query;
  const forceRefresh = refresh === 'true' || req.headers['x-refresh'] === 'true';
  const companyId = req.company._id;
  const scope = getWarehouseScope(req);

  if (warehouse) {
    assertWarehouseAccess(scope, warehouse);
  }

  const scopePrefix = intelligenceCache.buildScopePrefix(companyId, scope.allowedWarehouseIds);
  const filterKey = `${scopePrefix}:recs:${warehouse || 'all'}:${product || 'all'}:${riskCategory || 'all'}`;

  const { data } = await intelligenceCache.fetchOrCompute(
    filterKey,
    async () => {
      const filter = {
        companyId,
        allowedWarehouseIds: scope.allowedWarehouseIds
      };
      if (warehouse) filter.warehouse = warehouse;
      if (product) filter.product = product;

      let recommendations = await getAllReplenishmentRecommendations(filter);

      if (riskCategory && riskCategory !== 'ALL') {
        recommendations = recommendations.filter(r => r.riskCategory === riskCategory);
      }

      return recommendations;
    },
    120,
    forceRefresh,
    companyId
  );

  res.json(data);
});

// @desc    Get detailed forecast and backtest evaluation for a product
// @route   GET /api/v1/intelligence/forecast/:productId
// @access  Private
const getProductForecast = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  const { warehouseId, window = 30, refresh } = req.query;
  const forceRefresh = refresh === 'true' || req.headers['x-refresh'] === 'true';
  const companyId = req.company._id;
  const scope = getWarehouseScope(req);

  const prodExists = await Product.findOne({ _id: productId, company: companyId }).select('_id');
  if (!prodExists) {
    res.status(404);
    throw new Error('Product not found in active company');
  }

  let targetWarehouse = warehouseId;
  if (targetWarehouse) {
    assertWarehouseAccess(scope, targetWarehouse);
    const wh = await Warehouse.findOne({ _id: targetWarehouse, company: companyId }).select('_id');
    if (!wh) {
      res.status(404);
      throw new Error('Warehouse not found in active company');
    }
  } else {
    const whQuery = { company: companyId, isActive: true };
    if (scope.isRestricted) {
      whQuery._id = { $in: scope.allowedWarehouseIds };
    }
    targetWarehouse = (await Warehouse.findOne(whQuery))?._id;
  }

  if (!targetWarehouse) {
    res.status(400);
    throw new Error('No permitted active warehouse found');
  }

  const scopePrefix = intelligenceCache.buildScopePrefix(companyId, scope.allowedWarehouseIds);
  const cacheKey = `${scopePrefix}:forecast:${productId}:${targetWarehouse}:${window}`;
  const { data } = await intelligenceCache.fetchOrCompute(
    cacheKey,
    async () => {
      const series = await getDailyDemandSeries(productId, targetWarehouse, parseInt(window), companyId);
      const forecast = generateForecast(series, 14);

      return {
        productId,
        warehouseId: targetWarehouse,
        forecast
      };
    },
    120,
    forceRefresh,
    companyId
  );

  res.json(data);
});

// @desc    Get all multi-warehouse transfer optimization opportunities
// @route   GET /api/v1/intelligence/transfers
// @access  Private
const getTransfers = asyncHandler(async (req, res) => {
  const forceRefresh = req.query.refresh === 'true' || req.headers['x-refresh'] === 'true';
  const companyId = req.company._id;
  const scope = getWarehouseScope(req);
  const scopePrefix = intelligenceCache.buildScopePrefix(companyId, scope.allowedWarehouseIds);
  const cacheKey = `${scopePrefix}:transfers`;

  const { data } = await intelligenceCache.fetchOrCompute(
    cacheKey,
    async () => {
      return await getAllTransferOpportunities(null, {
        companyId,
        allowedWarehouseIds: scope.allowedWarehouseIds
      });
    },
    120,
    forceRefresh,
    companyId
  );

  res.json(data);
});

// @desc    Purge intelligence in-memory cache for the active company
// @route   POST /api/v1/intelligence/refresh
// @access  Private
const refreshIntelligence = asyncHandler(async (req, res) => {
  intelligenceCache.invalidateCompany(req.company._id);
  res.json({
    success: true,
    message: 'AI Intelligence cache cleared for active company. Next reload will compute fresh telemetry.'
  });
});

// @desc    Propose an inter-warehouse transfer (creates draft operation requiring approval)
// @route   POST /api/v1/intelligence/transfers/propose
// @access  Private
const proposeTransfer = asyncHandler(async (req, res) => {
  const { productId, sourceWarehouseId, destinationWarehouseId, quantity, reason } = req.body;
  const userId = req.user ? req.user._id : null;
  const companyId = req.company._id;
  const scope = getWarehouseScope(req);

  if (!productId || !sourceWarehouseId || !destinationWarehouseId || !quantity) {
    res.status(400);
    throw new Error('Missing required transfer proposal fields');
  }

  assertWarehouseAccess(scope, sourceWarehouseId, 'source warehouse');
  assertWarehouseAccess(scope, destinationWarehouseId, 'destination warehouse');

  const [prod, srcWh, destWh] = await Promise.all([
    Product.findOne({ _id: productId, company: companyId }).select('_id'),
    Warehouse.findOne({ _id: sourceWarehouseId, company: companyId }).select('_id'),
    Warehouse.findOne({ _id: destinationWarehouseId, company: companyId }).select('_id')
  ]);

  if (!prod || !srcWh || !destWh) {
    res.status(404);
    throw new Error('Product or warehouse not found in active company');
  }

  const proposal = await createTransferProposal({
    productId,
    sourceWarehouseId,
    destinationWarehouseId,
    quantity: parseInt(quantity),
    userId,
    companyId,
    reason
  });

  // Invalidate intelligence cache only for the active company
  intelligenceCache.invalidateCompany(companyId);

  res.status(201).json({
    message: 'Transfer proposal created and submitted for Admin / Manager approval',
    operation: proposal
  });
});

// @desc    Run What-If scenario simulation
// @route   POST /api/v1/intelligence/simulate
// @access  Private
const simulateScenario = asyncHandler(async (req, res) => {
  const { productId, warehouseId, horizonDays, customQuantity, sourceWarehouseId } = req.body;
  const companyId = req.company._id;
  const scope = getWarehouseScope(req);

  if (!productId || !warehouseId) {
    res.status(400);
    throw new Error('Product ID and Warehouse ID are required for simulation');
  }

  assertWarehouseAccess(scope, warehouseId, 'warehouse');
  if (sourceWarehouseId) {
    assertWarehouseAccess(scope, sourceWarehouseId, 'source warehouse');
  }

  const [prod, wh] = await Promise.all([
    Product.findOne({ _id: productId, company: companyId }).select('_id'),
    Warehouse.findOne({ _id: warehouseId, company: companyId }).select('_id')
  ]);
  if (!prod || !wh) {
    res.status(404);
    throw new Error('Product or Warehouse not found in active company');
  }

  const simulation = await runInventorySimulation({
    productId,
    warehouseId,
    horizonDays: horizonDays ? parseInt(horizonDays) : 14,
    customQuantity: customQuantity ? parseInt(customQuantity) : null,
    sourceWarehouseId,
    companyId
  });

  res.json(simulation);
});

// @desc    Conversational AI Copilot Chat
// @route   POST /api/v1/intelligence/copilot/chat
// @access  Private
const copilotChat = asyncHandler(async (req, res) => {
  const { message } = req.body;
  if (!message) {
    res.status(400);
    throw new Error('Message is required');
  }

  const scope = getWarehouseScope(req);
  const result = await handleCopilotChat(message, {
    companyId: req.company._id,
    allowedWarehouseIds: scope.allowedWarehouseIds
  });
  res.json(result);
});

module.exports = {
  getOverview,
  getRecommendations,
  getProductForecast,
  getTransfers,
  refreshIntelligence,
  proposeTransfer,
  simulateScenario,
  copilotChat
};
