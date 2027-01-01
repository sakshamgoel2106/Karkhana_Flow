// Only call from the outermost writer after commit and cache invalidation.
// A failed notification must never turn a committed write into a retry.
const id = (value) => String(value?._id || value || '');

async function send(req, event) {
  const publish = req.app?.locals?.publishChange;
  if (!publish || !req.company?._id) return;
  try {
    await publish({ ...event, company: id(req.company) });
  } catch {
    console.warn('[realtime] Delivery unavailable, refresh required');
  }
}

function operationChanged(req, operation, stock = false, previous = []) {
  const warehouses = [operation?.sourceWarehouse, operation?.destinationWarehouse, ...previous]
    .map(id)
    .filter(Boolean);
  if (!warehouses.length) return;
  return send(req, { type: operation.type, warehouses: [...new Set(warehouses)], stock });
}

function accessChanged(req, membership) {
  return send(req, { user: id(membership?.userId), type: 'ACCESS' });
}

module.exports = { operationChanged, accessChanged };
