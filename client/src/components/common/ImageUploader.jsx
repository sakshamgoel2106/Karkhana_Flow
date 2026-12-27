import React, { useState, useRef, useEffect } from 'react';
import {
  Upload,
  Trash2,
  RefreshCw,
  Image as ImageIcon,
  CheckCircle2,
  AlertCircle,
  Camera,
  RotateCcw,
  Save,
} from 'lucide-react';
import { resolveAssetUrl } from '../../lib/api';
import {
  createImmediatePreviewSync,
  verifyImageObjectUrl,
  revokeObjectUrlSafe,
} from '../../lib/imageUploadUtils';

const ImageUploader = ({
  variant = 'logo',
  label,
  description,
  helperText = 'PNG, JPG or WEBP. Maximum 2 MB.',
  imageUrl,
  localPreviewUrl = '',
  pendingRemoval = false,
  fallbackInitials = 'KF',
  disabled = false,
  uploading = false,
  uploadProgress = 0,
  uploadError = '',
  squarePreview = false,
  onSelectFile,
  onInvalidFile,
  onRemove,
  onSaveStaged,
  onCancelStaged,
  saveLabel = 'Save',
}) => {
  const inputRef = useRef(null);
  const [dragActive, setDragActive] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [failedSrc, setFailedSrc] = useState('');

  const isAvatar = variant === 'avatar' || squarePreview;
  const savedSrc = resolveAssetUrl(imageUrl);
  const hasStagedFile = Boolean(localPreviewUrl);
  const hasStagedChange = hasStagedFile || pendingRemoval;

  // Priority: 1. Newly selected local preview -> 2. Saved image (unless staged removal) -> 3. Placeholder/Initials
  const displaySrc = pendingRemoval ? '' : localPreviewUrl || savedSrc || '';

  const processSelectedFile = (file) => {
    if (!file || disabled || uploading) return;
    setValidationError('');
    setFailedSrc('');

    let created;
    try {
      // Synchronous preview creation -> renders immediately on selection before any async or backend delay
      created = createImmediatePreviewSync(file);
    } catch (syncErr) {
      setValidationError(syncErr?.message || 'Please select a valid image.');
      return;
    }

    onSelectFile?.(created);

    // Background image decode check: revokes and reverts cleanly only if file is genuinely corrupted
    verifyImageObjectUrl(created.previewUrl).catch((decodeErr) => {
      revokeObjectUrlSafe(created.previewUrl);
      const msg = decodeErr?.message || 'Unable to load the selected image.';
      setValidationError(msg);
      if (onInvalidFile) {
        onInvalidFile(created.previewUrl, msg);
      } else {
        onCancelStaged?.();
      }
    });
  };

  useEffect(() => () => {
    // Cleanup handled cleanly by parent staged state owner so Strict Mode double-mount never revokes live blob URLs
  }, []);

  const activeError = validationError || uploadError || '';
  const imgFailed = Boolean(displaySrc) && failedSrc === displaySrc;
  const showImage = Boolean(displaySrc) && !imgFailed;
  const showSavedLoadWarning = !localPreviewUrl && Boolean(savedSrc) && imgFailed;

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled && !uploading) setDragActive(true);
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragActive(false);
        const file = e.dataTransfer?.files?.[0];
        if (file) processSelectedFile(file);
      }}
      className={`rounded-2xl border p-4 sm:p-5 transition-all ${
        dragActive
          ? 'border-brand-500 bg-brand-50/40'
          : hasStagedChange
          ? 'border-amber-300 bg-amber-50/20'
          : 'border-espresso-200 bg-white'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5">
        {/* Preview Container */}
        <button
          type="button"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
          title={showImage ? (isAvatar ? 'Change picture' : 'Change logo') : (isAvatar ? 'Upload picture' : 'Upload logo')}
          className={`group relative shrink-0 border border-espresso-200 flex items-center justify-center overflow-hidden transition-all ${
            isAvatar
              ? 'h-28 w-28 sm:h-32 sm:w-32 rounded-full bg-espresso-100'
              : 'w-[200px] h-[120px] rounded-xl bg-white p-2.5'
          } ${!disabled ? 'cursor-pointer hover:border-brand-400 shadow-2xs' : 'cursor-default'}`}
        >
          {showImage ? (
            <img
              src={displaySrc}
              alt={label || (isAvatar ? 'Profile picture' : 'Company logo')}
              onError={() => setFailedSrc(displaySrc)}
              className={
                isAvatar
                  ? 'h-full w-full object-cover'
                  : 'max-h-full max-w-full object-contain'
              }
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-espresso-500 select-none">
              {fallbackInitials ? (
                <span className={isAvatar ? 'text-2xl font-extrabold text-espresso-700' : 'text-xl font-extrabold text-espresso-700'}>
                  {fallbackInitials}
                </span>
              ) : (
                <ImageIcon size={24} className="text-espresso-400" />
              )}
            </div>
          )}

          {!disabled && isAvatar && (
            <span className="absolute inset-x-0 bottom-0 h-8 bg-espresso-950/65 text-white flex items-center justify-center gap-1.5 text-[11px] font-bold opacity-85 group-hover:opacity-100 transition-opacity">
              <Camera size={12} /> {showImage ? 'Change' : 'Upload'}
            </span>
          )}
        </button>

        {/* Actions & Status */}
        <div className="flex-1 min-w-0 space-y-2.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-extrabold text-espresso-900">
                {label || (isAvatar ? 'Profile Picture' : 'Company Logo')}
              </span>

              {hasStagedFile && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-full">
                  Preview (Unsaved)
                </span>
              )}

              {pendingRemoval && !hasStagedFile && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-700 bg-red-50 border border-red-200 px-2 py-0.5 rounded-full">
                  Removal Staged
                </span>
              )}

              {!hasStagedChange && savedSrc && !imgFailed && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                  <CheckCircle2 size={10} /> Saved
                </span>
              )}
            </div>
            {description && <p className="text-xs text-espresso-600 mt-0.5">{description}</p>}
            {helperText && <p className="text-[11px] text-espresso-400 mt-0.5">{helperText}</p>}
          </div>

          {!disabled && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={inputRef}
                type="file"
                accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) processSelectedFile(file);
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-cream text-xs font-bold transition-colors disabled:opacity-50"
              >
                {uploading ? <RefreshCw size={13} className="animate-spin" /> : <Upload size={13} />}
                {uploading
                  ? `Uploading${uploadProgress > 0 ? ` ${uploadProgress}%` : '...'}`
                  : showImage
                  ? isAvatar
                    ? 'Change Picture'
                    : 'Change Logo'
                  : isAvatar
                  ? 'Upload Picture'
                  : 'Upload Logo'}
              </button>

              {(showImage || (savedSrc && !pendingRemoval)) && onRemove && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => {
                    setValidationError('');
                    onRemove();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  <Trash2 size={13} /> {isAvatar ? 'Remove' : 'Remove Logo'}
                </button>
              )}

              {hasStagedChange && onSaveStaged && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => {
                    setValidationError('');
                    onSaveStaged();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors disabled:opacity-50"
                >
                  <Save size={13} /> {saveLabel}
                </button>
              )}

              {hasStagedChange && onCancelStaged && (
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => {
                    setValidationError('');
                    onCancelStaged();
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-espresso-200 bg-white hover:bg-espresso-50 text-espresso-700 text-xs font-bold transition-colors disabled:opacity-50"
                >
                  <RotateCcw size={13} /> Cancel
                </button>
              )}
            </div>
          )}

          {uploading && uploadProgress > 0 && (
            <div className="w-full max-w-xs h-1.5 bg-espresso-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-brand-600 transition-all duration-150"
                style={{ width: `${Math.min(100, uploadProgress)}%` }}
              />
            </div>
          )}

          {activeError && (
            <p className="text-xs font-semibold text-red-600 flex items-center gap-1.5">
              <AlertCircle size={13} className="shrink-0" /> {activeError}
            </p>
          )}

          {!activeError && showSavedLoadWarning && (
            <p className="text-xs font-semibold text-amber-700 flex items-center gap-1.5">
              <AlertCircle size={13} className="shrink-0" /> Unable to load the saved image. Upload a new image to replace it.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default ImageUploader;
