const crypto = require('crypto');
const MediaAsset = require('../models/MediaAsset');
const { AppError } = require('../utils/appError');

const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_DIMENSION_PX = 4096;
const SUPPORTED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

function parsePngDimensions(buf) {
  if (buf.length < 24) return null;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!buf.subarray(0, 8).equals(sig)) return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return { mimeType: 'image/png', width, height };
}

function parseJpegDimensions(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null;
  let offset = 2;
  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1];
    offset += 2;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2 || offset + segLen > buf.length) break;

    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && segLen >= 7) {
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      return { mimeType: 'image/jpeg', width, height };
    }
    offset += segLen;
  }
  return null;
}

function parseWebpDimensions(buf) {
  if (buf.length < 30) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return null;
  }
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return { mimeType: 'image/webp', width, height };
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { mimeType: 'image/webp', width, height };
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { mimeType: 'image/webp', width, height };
  }
  return null;
}

function inspectAndValidateImageBuffer(buffer, declaredMimeType = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('Please select a valid image.', {
      statusCode: 400,
      code: 'INVALID_IMAGE',
    });
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new AppError('Image size must be less than 2 MB.', {
      statusCode: 400,
      code: 'IMAGE_TOO_LARGE',
    });
  }

  const detected =
    parsePngDimensions(buffer) ||
    parseJpegDimensions(buffer) ||
    parseWebpDimensions(buffer);

  if (!detected || !SUPPORTED_MIME_TYPES.has(detected.mimeType)) {
    throw new AppError('This image format is not supported.', {
      statusCode: 400,
      code: 'UNSUPPORTED_IMAGE_FORMAT',
    });
  }

  if (declaredMimeType && declaredMimeType.toLowerCase() !== detected.mimeType) {
    // Allow image/jpg alias for jpeg
    const normDeclared = declaredMimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : declaredMimeType.toLowerCase();
    if (normDeclared !== detected.mimeType) {
      throw new AppError('This image format is not supported.', {
        statusCode: 400,
        code: 'IMAGE_MIME_MISMATCH',
      });
    }
  }

  if (
    !Number.isFinite(detected.width) ||
    !Number.isFinite(detected.height) ||
    detected.width < 16 ||
    detected.height < 16 ||
    detected.width > MAX_DIMENSION_PX ||
    detected.height > MAX_DIMENSION_PX
  ) {
    throw new AppError(
      `Unable to load the selected image. Dimensions must be between 16x16 and ${MAX_DIMENSION_PX}x${MAX_DIMENSION_PX} pixels.`,
      { statusCode: 400, code: 'INVALID_IMAGE_DIMENSIONS' }
    );
  }

  return detected;
}

function decodeBase64ImageInput({ dataUrl, dataBase64, mimeType }) {
  let cleanBase64 = dataBase64 || '';
  let declaredMime = mimeType || '';

  if (typeof dataUrl === 'string' && dataUrl.trim()) {
    const match = dataUrl.trim().match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) {
      throw new AppError('Invalid image data format. Upload a PNG, JPEG, or WEBP image.', {
        statusCode: 400,
        code: 'INVALID_IMAGE',
      });
    }
    declaredMime = match[1];
    cleanBase64 = match[2];
  }

  if (!cleanBase64 || typeof cleanBase64 !== 'string') {
    throw new AppError('Image payload is required.', {
      statusCode: 400,
      code: 'INVALID_IMAGE',
    });
  }

  // Reject bloated strings before allocating full Buffer
  if (cleanBase64.length > MAX_IMAGE_BYTES * 1.45) {
    throw new AppError('Image file size must not exceed 2 MB.', {
      statusCode: 400,
      code: 'IMAGE_TOO_LARGE',
    });
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  const validated = inspectAndValidateImageBuffer(buffer, declaredMime);
  return { buffer, ...validated };
}

async function storeValidatedMediaAsset({
  companyId = null,
  userId,
  kind,
  fileName = 'image',
  fileBuffer = null,
  dataUrl,
  dataBase64,
  mimeType,
}) {
  let buffer;
  let verifiedMime;
  let width;
  let height;

  if (Buffer.isBuffer(fileBuffer)) {
    const validated = inspectAndValidateImageBuffer(fileBuffer, mimeType || '');
    buffer = fileBuffer;
    verifiedMime = validated.mimeType;
    width = validated.width;
    height = validated.height;
  } else {
    const decoded = decodeBase64ImageInput({
      dataUrl,
      dataBase64,
      mimeType,
    });
    buffer = decoded.buffer;
    verifiedMime = decoded.mimeType;
    width = decoded.width;
    height = decoded.height;
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const accessToken = crypto.randomBytes(16).toString('hex');
  const safeName = String(fileName || 'asset').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);

  const asset = await MediaAsset.create({
    company: companyId || null,
    user: userId,
    kind,
    fileName: safeName,
    mimeType: verifiedMime,
    sizeBytes: buffer.length,
    width,
    height,
    sha256,
    accessToken,
    data: buffer,
  });

  return {
    assetId: asset._id,
    url: `/api/v1/assets/${asset._id}/${asset.accessToken}`,
    mimeType: asset.mimeType,
    sizeBytes: asset.sizeBytes,
    width: asset.width,
    height: asset.height,
  };
}

module.exports = {
  MAX_IMAGE_BYTES,
  MAX_DIMENSION_PX,
  inspectAndValidateImageBuffer,
  decodeBase64ImageInput,
  storeValidatedMediaAsset,
};
