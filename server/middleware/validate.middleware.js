const mongoose = require('mongoose');
const { AppError } = require('../utils/appError');

const formatJoiErrors = (joiError) => {
  const fieldErrors = {};
  for (const detail of joiError.details || []) {
    const key = detail.path && detail.path.length > 0 ? detail.path.join('.') : 'form';
    if (!fieldErrors[key]) {
      fieldErrors[key] = detail.message.replace(/"/g, '');
    }
  }
  const firstMessage = Object.values(fieldErrors)[0] || 'Please correct the highlighted fields.';
  return { fieldErrors, firstMessage };
};

const validate = (schemas = {}) => (req, res, next) => {
  const combinedErrors = {};
  const parts = [
    ['params', req.params, schemas.params],
    ['query', req.query, schemas.query],
    ['body', req.body, schemas.body],
  ];

  for (const [partName, value, schema] of parts) {
    if (!schema) continue;
    const { error, value: validated } = schema.validate(value, {
      abortEarly: false,
      allowUnknown: true,
      stripUnknown: false,
    });
    if (error) {
      const { fieldErrors } = formatJoiErrors(error);
      for (const [k, msg] of Object.entries(fieldErrors)) {
        const mappedKey = partName === 'body' ? k : `${partName}.${k}`;
        combinedErrors[mappedKey] = msg;
      }
    } else if (validated && typeof validated === 'object') {
      if (partName === 'body') req.body = validated;
      if (partName === 'query') req.query = validated;
      if (partName === 'params') req.params = validated;
    }
  }

  const keys = Object.keys(combinedErrors);
  if (keys.length > 0) {
    return next(
      new AppError(combinedErrors[keys[0]], {
        statusCode: 400,
        code: 'VALIDATION_ERROR',
        fieldErrors: combinedErrors,
      })
    );
  }
  return next();
};

const validateObjectIds = (...paramNames) => (req, res, next) => {
  for (const paramName of paramNames) {
    const val = req.params?.[paramName];
    if (val !== undefined && (!mongoose.Types.ObjectId.isValid(val) || !/^[0-9a-fA-F]{24}$/.test(String(val)))) {
      return next(
        new AppError(`The provided ${paramName} identifier is invalid.`, {
          statusCode: 400,
          code: 'INVALID_ID',
          fieldErrors: { [paramName]: 'Invalid identifier format.' },
        })
      );
    }
  }
  return next();
};

module.exports = {
  validate,
  validateObjectIds,
};
