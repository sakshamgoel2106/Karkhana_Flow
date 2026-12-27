import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createImmediatePreviewSync,
  validateAndCreateImagePreview,
  revokeObjectUrlSafe,
} from '../src/lib/imageUploadUtils.js';

test('createImmediatePreviewSync generates instant object URL synchronously and rejects invalid inputs', () => {
  const txtBlob = new File(['<html>not image</html>'], 'evil.html', { type: 'text/html' });
  assert.throws(() => createImmediatePreviewSync(txtBlob), /not supported/i);

  const bigBuf = new Uint8Array(2 * 1024 * 1024 + 64);
  const bigPng = new File([bigBuf], 'big.png', { type: 'image/png' });
  assert.throws(() => createImmediatePreviewSync(bigPng), /less than 2 MB/i);

  const emptyPng = new File([], 'empty.png', { type: 'image/png' });
  assert.throws(() => createImmediatePreviewSync(emptyPng), /valid image/i);

  const validPng = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', { type: 'image/png' });
  const created = createImmediatePreviewSync(validPng);
  assert.ok(created.previewUrl.startsWith('blob:'));
  assert.equal(created.file, validPng);
  revokeObjectUrlSafe(created.previewUrl);
});

test('validateAndCreateImagePreview rejects unsupported formats and > 2 MB files cleanly', async () => {
  const txtBlob = new File(['<html>not image</html>'], 'evil.html', { type: 'text/html' });
  await assert.rejects(
    validateAndCreateImagePreview(txtBlob),
    /not supported/i
  );

  const bigBuf = new Uint8Array(2 * 1024 * 1024 + 64);
  const bigPng = new File([bigBuf], 'big.png', { type: 'image/png' });
  await assert.rejects(
    validateAndCreateImagePreview(bigPng),
    /less than 2 MB/i
  );
});
