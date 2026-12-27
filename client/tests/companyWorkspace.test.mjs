import test from 'node:test';
import assert from 'node:assert/strict';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

globalThis.window = {
  localStorage: createMemoryStorage(),
  sessionStorage: createMemoryStorage(),
};

const {
  getActiveCompanyId,
  setActiveCompanyId,
  getActiveCompany,
  setActiveCompanySnapshot,
  clearCompanyContext,
  switchCompany,
  refreshCompanyContext,
} = await import('../src/lib/companyWorkspace.js');

const COMP_A = '64f10000000000000000000a';
const COMP_B = '64f10000000000000000000b';
const COMP_C = '64f10000000000000000000c';

test('getActiveCompanyId uses sessionStorage per tab and clears legacy shared localStorage companyId', () => {
  window.localStorage.setItem('companyId', COMP_A);
  window.sessionStorage.clear();

  assert.equal(getActiveCompanyId(), null);
  assert.equal(window.localStorage.getItem('companyId'), null);

  setActiveCompanyId(COMP_B);
  assert.equal(getActiveCompanyId(), COMP_B);
  assert.equal(window.sessionStorage.getItem('kf:activeCompanyId'), COMP_B);
  assert.equal(window.localStorage.getItem('companyId'), null);
});

test('simulated separate browser tabs retain independent company IDs without cross-tab conflict', () => {
  const tab1Session = createMemoryStorage();
  const tab2Session = createMemoryStorage();

  window.sessionStorage = tab1Session;
  setActiveCompanyId(COMP_A);
  assert.equal(getActiveCompanyId(), COMP_A);

  // Switch to COMP_B in Tab 2
  window.sessionStorage = tab2Session;
  setActiveCompanyId(COMP_B);
  assert.equal(getActiveCompanyId(), COMP_B);

  // Switching back to Tab 1 preserves COMP_A
  window.sessionStorage = tab1Session;
  assert.equal(getActiveCompanyId(), COMP_A);

  // Clear for clean test hygiene
  window.sessionStorage = createMemoryStorage();
  clearCompanyContext();
});

test('switchCompany verifies target membership before committing and preserves previous valid state on failure', async () => {
  clearCompanyContext();
  setActiveCompanyId(COMP_A);
  setActiveCompanySnapshot({ _id: COMP_A, name: 'Sai Industries' });

  // Failed switch (e.g., 403 suspended or network failure) must preserve COMP_A
  await assert.rejects(
    () =>
      switchCompany(COMP_B, async () => {
        throw new Error('Membership suspended');
      }),
    /Membership suspended/
  );
  assert.equal(getActiveCompanyId(), COMP_A);
  assert.equal(getActiveCompany()._id, COMP_A);

  // Mismatched company payload from server must fail and preserve COMP_A
  await assert.rejects(
    () =>
      switchCompany(COMP_B, async () => ({
        activeCompany: { _id: COMP_C, name: 'XYZ' },
        activeMembership: { status: 'ACTIVE' },
      })),
    /does not match/
  );
  assert.equal(getActiveCompanyId(), COMP_A);

  // Valid switch commits COMP_B atomically
  await switchCompany(COMP_B, async (cid) => ({
    activeCompany: { _id: cid, name: 'ABC Traders' },
    activeMembership: { status: 'ACTIVE', role: 'WORKER' },
  }));
  assert.equal(getActiveCompanyId(), COMP_B);
  assert.equal(getActiveCompany().name, 'ABC Traders');

  // Refresh updates snapshot cleanly
  await refreshCompanyContext(async (cid) => ({
    activeCompany: { _id: cid, name: 'ABC Traders Pvt Ltd' },
    activeMembership: { status: 'ACTIVE' },
  }));
  assert.equal(getActiveCompany().name, 'ABC Traders Pvt Ltd');

  clearCompanyContext();
  assert.equal(getActiveCompanyId(), null);
  assert.equal(getActiveCompany(), null);
});
