const crypto = require('crypto');
const sharp = require('sharp');
const {
  toFile,
  getImageKitConfig,
  isImageKitConfigured,
  getImageKitClient,
} = require('../config/imagekit');
const { AppError } = require('../utils/appError');

const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MIN_DIMENSION_PX = 16;
const MAX_INPUT_DIMENSION_PX = 6000;
const ALLOWED_SHARP_FORMATS = new Set(['jpeg', 'png', 'webp']);

const FOLDER_BUILDERS = {
  COMPANY_LOGO: (base, { companyId }) => `${base}/companies/${companyId}/logos`,
  USER_AVATAR: (base, { userId }) => `${base}/users/${userId}/avatars`,
  PRODUCT_IMAGE: (base, { companyId }) => `${base}/companies/${companyId}/products`,
  COMPANY_SIGNATURE: (base, { companyId }) => `${base}/companies/${companyId}/signatures`,
  COMPANY_STAMP: (base, { companyId }) => `${base}/companies/${companyId}/stamps`,
};

function resolveCloudFolder(kind, { companyId = null, userId = null } = {}) {
  const { folder: baseFolder } = getImageKitConfig();
  const builder = FOLDER_BUILDERS[kind];
  if (!builder) {
    throw new AppError('Invalid upload asset category.', { statusCode: 400, code: 'INVALID_ASSET_KIND' });
  }
  if (kind === 'USER_AVATAR' && !userId) {
    throw new AppError('Authenticated user is required for avatar uploads.', { statusCode: 401, code: 'AUTH_REQUIRED' });
  }
  if (kind !== 'USER_AVATAR' && !companyId) {
    throw new AppError('Active company context is required.', { statusCode: 400, code: 'COMPANY_REQUIRED' });
  }
  return builder(baseFolder, { companyId: String(companyId || ''), userId: String(userId || '') });
}

/**
 * Validates raw uploaded image bytes and processes with Sharp:
 * - Decodes image & rejects corrupted/non-image files cleanly
 * - Strips metadata (no .withMetadata())
 * - Company Logo / Branding: <= 1200x600 inside fit, preserves transparency & aspect ratio
 * - User Avatar: auto-orients, center square crop <= 512x512
 */
async function validateAndProcessImageBuffer(buffer, variant = 'logo') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('Please select a valid image.', {
      statusCode: 400,
      code: 'INVALID_IMAGE',
    });
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new AppError('Image size must be less than 2 MB.', {
      statusCode: 413,
      code: 'IMAGE_TOO_LARGE',
    });
  }

  let metadata;
  try {
    metadata = await sharp(buffer, { limitInputPixels: MAX_INPUT_DIMENSION_PX * MAX_INPUT_DIMENSION_PX }).metadata();
  } catch {
    throw new AppError('Unable to load or decode the selected image. It may be corrupted.', {
      statusCode: 400,
      code: 'CORRUPTED_IMAGE',
    });
  }

  if (!metadata || !ALLOWED_SHARP_FORMATS.has(metadata.format)) {
    throw new AppError('This image format is not supported. Use JPEG, JPG, PNG, or WEBP.', {
      statusCode: 415,
      code: 'UNSUPPORTED_IMAGE_FORMAT',
    });
  }

  const origW = metadata.width || 0;
  const origH = metadata.height || 0;
  if (
    origW < MIN_DIMENSION_PX ||
    origH < MIN_DIMENSION_PX ||
    origW > MAX_INPUT_DIMENSION_PX ||
    origH > MAX_INPUT_DIMENSION_PX
  ) {
    throw new AppError(
      `Unable to load the selected image. Dimensions must be between ${MIN_DIMENSION_PX}x${MIN_DIMENSION_PX} and ${MAX_INPUT_DIMENSION_PX}x${MAX_INPUT_DIMENSION_PX} pixels.`,
      { statusCode: 400, code: 'INVALID_IMAGE_DIMENSIONS' }
    );
  }

  let pipeline = sharp(buffer).rotate(); // auto-orient and strip EXIF/metadata by default

  if (variant === 'avatar') {
    const targetSide = Math.min(512, Math.max(MIN_DIMENSION_PX, Math.min(origW, origH)));
    pipeline = pipeline.resize({
      width: targetSide,
      height: targetSide,
      fit: 'cover',
      position: 'centre',
      withoutEnlargement: true,
    });
  } else {
    // Company logo / signature / stamp: preserve aspect ratio and horizontal proportions, never crop
    pipeline = pipeline.resize({
      width: 1200,
      height: 600,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  let ext = 'png';
  let outputMime = 'image/png';
  if (metadata.format === 'jpeg') {
    ext = 'jpg';
    outputMime = 'image/jpeg';
    pipeline = pipeline.jpeg({ quality: 88, mozjpeg: true });
  } else if (metadata.format === 'webp') {
    ext = 'webp';
    outputMime = 'image/webp';
    pipeline = pipeline.webp({ quality: 88 });
  } else {
    ext = 'png';
    outputMime = 'image/png';
    pipeline = pipeline.png({ compressionLevel: 9 });
  }

  let processed;
  try {
    processed = await pipeline.toBuffer({ resolveWithObject: true });
  } catch {
    throw new AppError('Unable to decode or process the uploaded image.', {
      statusCode: 400,
      code: 'CORRUPTED_IMAGE',
    });
  }

  return {
    buffer: processed.data,
    info: processed.info,
    ext,
    mimeType: outputMime,
    width: processed.info.width,
    height: processed.info.height,
  };
}

function generateUniqueFileName(prefix, ext) {
  const cleanPrefix = String(prefix || 'img').toLowerCase().replace(/[^a-z0-9-_]/g, '');
  return `${cleanPrefix}-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
}

async function uploadImageToImageKit({
  buffer,
  kind,
  variant = 'logo',
  companyId = null,
  userId = null,
  isPrivateFile = false,
}) {
  const processed = await validateAndProcessImageBuffer(buffer, variant);
  const client = getImageKitClient();
  const folder = resolveCloudFolder(kind, { companyId, userId });
  const fileName = generateUniqueFileName(variant, processed.ext);

  try {
    const uploadable = await toFile(processed.buffer, fileName, { type: processed.mimeType });
    const response = await client.files.upload({
      file: uploadable,
      fileName,
      folder,
      useUniqueFileName: false,
      isPrivateFile: Boolean(isPrivateFile),
    });

    const deliveredPath = response.filePath || `${folder}/${fileName}`;
    const canonicalUrl = response.url || buildDeliveryUrl({
      filePath: deliveredPath,
      isPrivate: isPrivateFile,
    });

    return {
      url: canonicalUrl,
      fileId: response.fileId || '',
      filePath: deliveredPath,
      fileName: response.name || fileName,
      width: response.width || processed.width,
      height: response.height || processed.height,
      mimeType: processed.mimeType,
      isPrivate: Boolean(isPrivateFile),
      updatedAt: new Date(),
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      'Image upload failed while communicating with ImageKit. Please try again.',
      {
        statusCode: 502,
        code: 'IMAGEKIT_UPLOAD_FAILED',
      }
    );
  }
}

async function uploadCompanyLogo({ buffer, companyId, userId }) {
  return uploadImageToImageKit({
    buffer,
    kind: 'COMPANY_LOGO',
    variant: 'logo',
    companyId,
    userId,
    isPrivateFile: false,
  });
}

async function uploadProfileAvatar({ buffer, userId }) {
  return uploadImageToImageKit({
    buffer,
    kind: 'USER_AVATAR',
    variant: 'avatar',
    userId,
    isPrivateFile: true,
  });
}

/**
 * Generates an optimized or signed ImageKit delivery URL.
 * For private assets (e.g., personal avatars), signs dynamically at request time using configured endpoint & private key.
 */
function buildDeliveryUrl({ filePath = '', url = '', isPrivate = false, transformation = [], expiresIn = 3600 } = {}) {
  const { urlEndpoint } = getImageKitConfig();

  if (isImageKitConfigured() && (filePath || url) && urlEndpoint) {
    try {
      const client = getImageKitClient();
      const targetSrc = filePath || url;
      return client.helper.buildSrc({
        urlEndpoint,
        src: targetSrc,
        transformation: Array.isArray(transformation) && transformation.length > 0 ? transformation : undefined,
        signed: Boolean(isPrivate),
        expiresIn: isPrivate ? expiresIn : undefined,
      });
    } catch {
      return url || '';
    }
  }

  return url || '';
}

function buildOptimizedLogoUrl({ filePath = '', url = '', maxWidth = 400 } = {}) {
  return buildDeliveryUrl({
    filePath,
    url,
    isPrivate: false,
    transformation: [{ width: maxWidth, quality: 90, format: 'auto' }],
  });
}

async function deleteImageKitAssetSafe(fileId) {
  if (!fileId || !isImageKitConfigured()) return false;
  try {
    const client = getImageKitClient();
    await client.files.delete(fileId);
    return true;
  } catch {
    return false;
  }
}

/**
 * Fetches an external/ImageKit logo image as a PNG or JPEG buffer suitable for embedding inside generated PDFs.
 * Requests PNG conversion transformation when ImageKit endpoint is used so WEBP/transparent PNGs always decode cleanly.
 */
async function fetchLogoBufferForPdf({ filePath = '', url = '' } = {}) {
  const srcUrl = isImageKitConfigured() && (filePath || url)
    ? buildDeliveryUrl({
        filePath,
        url,
        isPrivate: false,
        transformation: [{ width: 320, format: 'png' }],
      })
    : url;

  if (!srcUrl || !/^https?:\/\//i.test(srcUrl)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(srcUrl, { signal: controller.signal });
    if (!res.ok) return null;
    const arr = await res.arrayBuffer();
    const rawBuf = Buffer.from(arr);
    // Normalize into clean non-interlaced 8-bit PNG via Sharp so PDF XObject writer handles any source seamlessly
    const normalized = await sharp(rawBuf).png({ compressionLevel: 6 }).toBuffer();
    return normalized;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  MAX_IMAGE_BYTES,
  resolveCloudFolder,
  validateAndProcessImageBuffer,
  uploadImageToImageKit,
  uploadCompanyLogo,
  uploadProfileAvatar,
  buildDeliveryUrl,
  buildOptimizedLogoUrl,
  deleteImageKitAssetSafe,
  fetchLogoBufferForPdf,
};
