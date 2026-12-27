export const ACCEPTED_IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB
export const MIN_IMAGE_DIMENSION = 16;
export const MAX_IMAGE_DIMENSION = 6000;

/**
 * Synchronously validates format & size and creates an instant local blob URL via URL.createObjectURL(file).
 * Returns { file, previewUrl } immediately without blocking on image decoding or upload.
 */
export function createImmediatePreviewSync(file) {
  if (!file || !(file instanceof Blob)) {
    throw new Error('Please select a valid image.');
  }

  const mime = String(file.type || '').toLowerCase();
  const nameLower = String(file.name || '').toLowerCase();
  const hasAllowedExt = /\.(png|jpe?g|webp)$/i.test(nameLower);
  const isAllowedMime = ACCEPTED_IMAGE_MIME_TYPES.includes(mime);

  if (!isAllowedMime && !(mime === '' && hasAllowedExt)) {
    throw new Error('This image format is not supported. Use PNG, JPG, or WEBP.');
  }

  if (file.size <= 0) {
    throw new Error('Please select a valid image.');
  }

  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Image size must be less than 2 MB.');
  }

  const previewUrl = URL.createObjectURL(file);
  return { file, previewUrl };
}

/**
 * Asynchronously verifies that an already-created object URL actually decodes into a valid image
 * within supported dimension limits.
 */
export function verifyImageObjectUrl(previewUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || 0;
      const height = img.naturalHeight || 0;
      if (width < MIN_IMAGE_DIMENSION || height < MIN_IMAGE_DIMENSION) {
        reject(new Error(`Unable to load the selected image. Minimum size is ${MIN_IMAGE_DIMENSION}x${MIN_IMAGE_DIMENSION}px.`));
        return;
      }
      if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
        reject(new Error(`Unable to load the selected image. Maximum size is ${MAX_IMAGE_DIMENSION}x${MAX_IMAGE_DIMENSION}px.`));
        return;
      }
      resolve({ width, height });
    };
    img.onerror = () => {
      reject(new Error('Unable to load the selected image.'));
    };
    img.src = previewUrl;
  });
}

/**
 * Combined async helper retained for programmatic callers/tests.
 */
export async function validateAndCreateImagePreview(file) {
  const { previewUrl } = createImmediatePreviewSync(file);
  try {
    const dims = await verifyImageObjectUrl(previewUrl);
    return { file, previewUrl, ...dims };
  } catch (err) {
    revokeObjectUrlSafe(previewUrl);
    throw err;
  }
}

export function revokeObjectUrlSafe(url) {
  if (typeof url === 'string' && url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore already-revoked object URLs
    }
  }
}
