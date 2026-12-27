const ImageKitModule = require('@imagekit/nodejs');
const { AppError } = require('../utils/appError');

const ImageKit = ImageKitModule.default || ImageKitModule.ImageKit || ImageKitModule;
const toFile = ImageKitModule.toFile || ImageKit.toFile;

let cachedClient = null;
let cachedPrivateKey = '';
let overrideClientForTests = null;

function normalizeFolder(raw) {
  const cleaned = `/${String(raw || '/karkhanaflow').trim()}`.replace(/\/+/g, '/').replace(/\/+$/, '');
  return cleaned || '/karkhanaflow';
}

function getImageKitConfig() {
  const privateKey = String(process.env.IMAGEKIT_PRIVATE_KEY || '').trim();
  const urlEndpoint = String(process.env.IMAGEKIT_URL_ENDPOINT || '').trim().replace(/\/+$/, '');
  const folder = normalizeFolder(process.env.IMAGEKIT_FOLDER || '/karkhanaflow');

  const isPlaceholder =
    !privateKey ||
    privateKey.includes('your_imagekit') ||
    !urlEndpoint ||
    urlEndpoint.includes('your_imagekit_id');

  return {
    privateKey,
    urlEndpoint,
    folder,
    configured: !isPlaceholder,
  };
}

function isImageKitConfigured() {
  if (overrideClientForTests) return true;
  return getImageKitConfig().configured;
}

function getImageKitClient() {
  if (overrideClientForTests) return overrideClientForTests;

  const { privateKey, urlEndpoint, configured } = getImageKitConfig();
  if (!configured || !privateKey || !urlEndpoint) {
    throw new AppError(
      'ImageKit cloud storage is not configured on this server. Set IMAGEKIT_PRIVATE_KEY and IMAGEKIT_URL_ENDPOINT in server environment variables.',
      {
        statusCode: 500,
        code: 'IMAGEKIT_NOT_CONFIGURED',
      }
    );
  }

  if (!cachedClient || cachedPrivateKey !== privateKey) {
    cachedClient = new ImageKit({ privateKey });
    cachedPrivateKey = privateKey;
  }

  return cachedClient;
}

function setImageKitClientForTest(mockClient) {
  overrideClientForTests = mockClient || null;
}

function resetImageKitClientForTest() {
  overrideClientForTests = null;
  cachedClient = null;
  cachedPrivateKey = '';
}

module.exports = {
  ImageKit,
  toFile,
  getImageKitConfig,
  isImageKitConfigured,
  getImageKitClient,
  setImageKitClientForTest,
  resetImageKitClientForTest,
};
