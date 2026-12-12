import React, { useEffect, useState } from 'react';
import { useSettings } from '../context/SettingsContext';
import {
  DEFAULT_PRODUCT_IMAGE,
  NOVALUXE_LUXURY_PLACEHOLDER
} from '../lib/imageUtils';
import { ProductImageFit } from '../types';

interface ProductImageProps {
  src?: string | null;
  alt: string;
  fallbackSrc?: string;
  fitOverride?: ProductImageFit;
  className?: string;
  imgClassName?: string;
}

/**
 * Displays product photography with full-product visibility upon first glance.
 * Default "smart" mode renders the complete uncropped product edge-to-edge over
 * a softly blurred ambient fill of the same image so there is no awkward padding
 * and no zoomed-in cropping of tall bottles or wide product sets.
 */
export const ProductImage: React.FC<ProductImageProps> = ({
  src,
  alt,
  fallbackSrc = DEFAULT_PRODUCT_IMAGE,
  fitOverride,
  className = '',
  imgClassName = ''
}) => {
  const { settings } = useSettings();
  const mode: ProductImageFit = fitOverride || settings.productImageFit || 'smart';

  const initialSrc = src && src.trim() ? src : fallbackSrc;
  const [activeSrc, setActiveSrc] = useState<string>(initialSrc);
  const [errorStep, setErrorStep] = useState<number>(0);

  useEffect(() => {
    setActiveSrc(src && src.trim() ? src : fallbackSrc);
    setErrorStep(0);
  }, [src, fallbackSrc]);

  const handleError = () => {
    if (errorStep === 0 && activeSrc !== fallbackSrc) {
      setErrorStep(1);
      setActiveSrc(fallbackSrc);
    } else if (errorStep < 2 && activeSrc !== NOVALUXE_LUXURY_PLACEHOLDER) {
      setErrorStep(2);
      setActiveSrc(NOVALUXE_LUXURY_PLACEHOLDER);
    }
  };

  if (mode === 'cover') {
    return (
      <div className={`relative w-full h-full overflow-hidden ${className}`}>
        <img
          src={activeSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={handleError}
          className={`w-full h-full object-cover object-center block ${imgClassName}`}
        />
      </div>
    );
  }

  if (mode === 'contain') {
    return (
      <div className={`relative w-full h-full overflow-hidden flex items-center justify-center p-2 ${className}`}>
        <img
          src={activeSrc}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={handleError}
          className={`w-full h-full object-contain object-center block ${imgClassName}`}
        />
      </div>
    );
  }

  // Default: 'smart' — Full uncropped product view + seamless ambient backdrop fill
  return (
    <div className={`relative w-full h-full overflow-hidden ${className}`}>
      <img
        src={activeSrc}
        alt=""
        aria-hidden="true"
        referrerPolicy="no-referrer"
        onError={handleError}
        className="absolute inset-0 w-full h-full object-cover object-center scale-115 blur-xl opacity-75 pointer-events-none select-none"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-white/10 dark:bg-black/15 pointer-events-none"
      />
      <img
        src={activeSrc}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={handleError}
        className={`relative z-10 w-full h-full object-contain object-center block ${imgClassName}`}
      />
    </div>
  );
};
