const multer = require('multer');
const { AppError } = require('../utils/appError');

const DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

const memoryStorage = multer.memoryStorage();

/**
 * Multer single-file upload middleware storing validated image buffers in memory.
 * Converts Multer errors into consistent AppError HTTP status codes:
 * - >2MB -> 413 Payload Too Large
 * - Unsupported MIME -> 415 Unsupported Media Type
 * - Unexpected/multiple files -> 400 Bad Request
 */
function parseSingleImageUpload(fieldName = 'file', maxBytes = DEFAULT_MAX_BYTES) {
  const uploader = multer({
    storage: memoryStorage,
    limits: {
      fileSize: maxBytes,
      files: 1,
    },
    fileFilter: (req, file, cb) => {
      const mime = String(file.mimetype || '').toLowerCase();
      if (!ALLOWED_MIMES.has(mime)) {
        return cb(
          new AppError('This image format is not supported. Use JPEG, JPG, PNG, or WEBP.', {
            statusCode: 415,
            code: 'UNSUPPORTED_IMAGE_FORMAT',
          })
        );
      }
      return cb(null, true);
    },
  }).single(fieldName);

  return (req, res, next) => {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (!contentType.includes('multipart/form-data')) {
      return next();
    }

    uploader(req, res, (err) => {
      if (!err) return next();

      if (err instanceof AppError) {
        return next(err);
      }

      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(
            new AppError('Image size must be less than 2 MB.', {
              statusCode: 413,
              code: 'IMAGE_TOO_LARGE',
            })
          );
        }
        if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
          return next(
            new AppError(`Expected a single image uploaded under field "${fieldName}".`, {
              statusCode: 400,
              code: 'INVALID_UPLOAD_FIELD',
            })
          );
        }
      }

      return next(
        new AppError(err?.message || 'Unable to process uploaded image.', {
          statusCode: 400,
          code: 'INVALID_IMAGE',
        })
      );
    });
  };
}

module.exports = {
  parseSingleImageUpload,
  ALLOWED_MIMES,
  DEFAULT_MAX_BYTES,
};
