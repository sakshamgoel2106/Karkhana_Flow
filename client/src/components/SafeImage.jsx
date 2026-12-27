import React, { useState } from 'react';
import { resolveAssetUrl } from '../lib/api';

/**
 * Renders a resolved asset image with automatic fallback to initials/node on load error.
 * Tracks failed URL identity directly to remain React Compiler / Strict Mode clean.
 */
const SafeImage = ({ src, alt = '', className = '', fallback = null }) => {
  const resolved = resolveAssetUrl(src);
  const [failedSrc, setFailedSrc] = useState('');

  if (!resolved || failedSrc === resolved) {
    return fallback;
  }

  return (
    <img
      src={resolved}
      alt={alt}
      onError={() => setFailedSrc(resolved)}
      className={className}
    />
  );
};

export default SafeImage;
