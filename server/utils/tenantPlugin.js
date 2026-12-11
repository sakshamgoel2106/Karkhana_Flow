const mongoose = require('mongoose');
const tenantStorage = require('./tenantStorage');

const toMatchId = (tenantId) => {
  if (tenantId instanceof mongoose.Types.ObjectId) {
    return tenantId;
  }
  if (typeof tenantId === 'string' && mongoose.Types.ObjectId.isValid(tenantId)) {
    return new mongoose.Types.ObjectId(tenantId);
  }
  return tenantId;
};

module.exports = function tenantPlugin(schema) {
  const hasCompany = Boolean(schema.path('company'));
  const hasOwner = Boolean(schema.path('owner'));

  // Global collections without tenant fields (e.g. User, Company, Membership, Invitation)
  if (!hasCompany && !hasOwner) {
    return;
  }

  const applyQueryScope = function () {
    const tenantId = tenantStorage.getStore();
    if (!tenantId) return;

    if (hasCompany) {
      this.where({ company: tenantId });
    } else {
      this.where({ owner: tenantId });
    }
  };

  schema.pre(/^find/, function (next) {
    applyQueryScope.call(this);
    next();
  });

  schema.pre(/^count/, function (next) {
    applyQueryScope.call(this);
    next();
  });

  schema.pre(/^(update|findOneAnd|delete)/, function (next) {
    applyQueryScope.call(this);
    next();
  });

  schema.pre('aggregate', function (next) {
    const tenantId = tenantStorage.getStore();
    if (tenantId) {
      const matchId = toMatchId(tenantId);
      if (hasCompany) {
        this.pipeline().unshift({ $match: { company: matchId } });
      } else {
        this.pipeline().unshift({ $match: { owner: matchId } });
      }
    }
    next();
  });

  schema.pre('validate', function (next) {
    const tenantId = tenantStorage.getStore();
    if (tenantId) {
      if (hasCompany && !this.company) {
        this.company = tenantId;
      }
      if (!this.owner) {
        this.owner = tenantId;
      }
    }
    next();
  });

  schema.pre('save', function (next) {
    const tenantId = tenantStorage.getStore();
    if (tenantId) {
      if (hasCompany && !this.company) {
        this.company = tenantId;
      }
      if (!this.owner) {
        this.owner = tenantId;
      }
    }
    next();
  });

  schema.pre('insertMany', function (next, docs) {
    const tenantId = tenantStorage.getStore();
    if (tenantId) {
      docs.forEach(doc => {
        if (hasCompany && !doc.company) doc.company = tenantId;
        if (!doc.owner) doc.owner = tenantId;
      });
    }
    next();
  });
};
