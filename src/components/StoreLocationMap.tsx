import React, { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
  useMap,
  useMapsLibrary,
  useAdvancedMarkerRef
} from '@vis.gl/react-google-maps';
import { MapPin, ExternalLink, Navigation, Loader2 } from 'lucide-react';

interface StoreLocationMapProps {
  businessName: string;
  locationText: string;
  googleMapsUrl: string;
}

interface ResolvedPlace {
  lat: number;
  lng: number;
  displayName: string;
  formattedAddress: string;
  googleMapsURI?: string;
}

declare const __GOOGLE_MAPS_API_KEY__: string | undefined;

function sanitizeMapsKey(val: unknown): string {
  if (!val || typeof val !== 'string') return '';
  return val.trim().replace(/^["']|["']$/g, '').trim();
}

const DEFAULT_FALLBACK_ZOOM = 16;

interface StoreMapCanvasProps {
  apiKey: string;
  businessName: string;
  locationText: string;
  googleMapsUrl: string;
  providerError: boolean;
  onPlaceResolved: (place: ResolvedPlace | null) => void;
  onLookupError: (message: string | null) => void;
}

const StoreMapCanvas: React.FC<StoreMapCanvasProps> = ({
  apiKey,
  businessName,
  locationText,
  googleMapsUrl,
  providerError,
  onPlaceResolved,
  onLookupError
}) => {
  const map = useMap();
  const placesLibrary = useMapsLibrary('places');
  const [markerRef, marker] = useAdvancedMarkerRef();
  const [resolvedPlace, setResolvedPlace] = useState<ResolvedPlace | null>(null);
  const [infoOpen, setInfoOpen] = useState(true);
  const [loading, setLoading] = useState(true);
  const [useEmbedFallback, setUseEmbedFallback] = useState(false);

  const onPlaceResolvedRef = useRef(onPlaceResolved);
  const onLookupErrorRef = useRef(onLookupError);
  onPlaceResolvedRef.current = onPlaceResolved;
  onLookupErrorRef.current = onLookupError;

  const inFlightRef = useRef<{ key: string; promise: Promise<ResolvedPlace | null> } | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const requestKey = `${businessName.trim()}|${locationText.trim()}`;

  // Guard against Maps JS SDK failing to load (e.g., RefererNotAllowedMapError or network block)
  useEffect(() => {
    if (providerError) {
      setLoading(false);
      setUseEmbedFallback(true);
      return;
    }
    if (placesLibrary) return;

    const timer = window.setTimeout(() => {
      if (!placesLibrary) {
        setLoading(false);
        setUseEmbedFallback(true);
      }
    }, 7000);

    return () => window.clearTimeout(timer);
  }, [placesLibrary, providerError]);

  useEffect(() => {
    if (!placesLibrary) return;
    if (lastFetchedKeyRef.current === requestKey) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setUseEmbedFallback(false);

    const runLookup = async (): Promise<ResolvedPlace | null> => {
      const queries = [
        `${businessName}, Monrovia, Liberia`,
        businessName,
        `${businessName}, ${locationText}`,
        locationText,
        'ELWA Roundabout, GSA Road, Monrovia, Liberia'
      ].filter((q, idx, arr) => q.trim().length > 0 && arr.indexOf(q) === idx);

      for (const textQuery of queries) {
        const response = await placesLibrary.Place.searchByText({
          textQuery,
          fields: ['displayName', 'formattedAddress', 'location', 'googleMapsURI'],
          maxResultCount: 1,
          region: 'LR',
          language: 'en'
        });

        const first = response?.places?.[0];
        if (first?.location) {
          return {
            lat: first.location.lat(),
            lng: first.location.lng(),
            displayName: first.displayName || businessName,
            formattedAddress: first.formattedAddress || locationText,
            googleMapsURI: first.googleMapsURI || undefined
          };
        }
      }
      return null;
    };

    const activePromise =
      inFlightRef.current && inFlightRef.current.key === requestKey
        ? inFlightRef.current.promise
        : (() => {
            const promise = runLookup();
            inFlightRef.current = { key: requestKey, promise };
            return promise;
          })();

    activePromise
      .then((place) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        setResolvedPlace(place);
        onPlaceResolvedRef.current(place);
        if (!place) {
          setUseEmbedFallback(true);
        }
        onLookupErrorRef.current(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        lastFetchedKeyRef.current = requestKey;
        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('429') ||
          msg.includes('Quota')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setUseEmbedFallback(true);
        onLookupErrorRef.current(null);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [placesLibrary, requestKey, businessName, locationText]);

  useEffect(() => {
    if (map && resolvedPlace) {
      map.panTo({ lat: resolvedPlace.lat, lng: resolvedPlace.lng });
      map.setZoom(DEFAULT_FALLBACK_ZOOM);
    }
  }, [map, resolvedPlace]);

  if (loading && !resolvedPlace && !useEmbedFallback) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-[#FAF8F4] dark:bg-[#171022] text-[#746B78] dark:text-[#C5B9D8]">
        <Loader2 className="w-6 h-6 animate-spin text-[#8B42C9] dark:text-[#F5D061]" />
        <p className="text-xs font-medium">Loading NOVALUXE store location on Google Maps...</p>
      </div>
    );
  }

  if (!resolvedPlace && useEmbedFallback && apiKey) {
    const embedParams = new URLSearchParams({
      key: apiKey,
      q: `${businessName}, ${locationText}`,
      zoom: String(DEFAULT_FALLBACK_ZOOM),
      language: 'en',
      region: 'LR',
      solution_id: 'gmp_mcp_codeassist_v1_aistudio'
    });
    return (
      <iframe
        title={`${businessName} on Google Maps`}
        src={`https://www.google.com/maps/embed/v1/place?${embedParams.toString()}`}
        className="w-full h-full border-0"
        loading="lazy"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    );
  }

  if (!resolvedPlace) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center bg-[#FAF8F4] dark:bg-[#171022]">
        <MapPin className="w-8 h-8 text-[#8B42C9] dark:text-[#F5D061]" />
        <div className="space-y-1 max-w-sm">
          <p className="text-sm font-semibold text-[#211B25] dark:text-[#F3EFEA]">{businessName}</p>
          <p className="text-xs text-[#746B78] dark:text-[#C5B9D8]">{locationText}</p>
        </div>
        <a
          href={googleMapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B42C9] to-[#C99A35] text-white text-xs font-semibold shadow-sm hover:opacity-95 transition-opacity"
        >
          <Navigation className="w-3.5 h-3.5" />
          <span>Open in Google Maps</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    );
  }

  return (
    <GoogleMap
      defaultCenter={{ lat: resolvedPlace.lat, lng: resolvedPlace.lng }}
      defaultZoom={DEFAULT_FALLBACK_ZOOM}
      mapId="DEMO_MAP_ID"
      gestureHandling="cooperative"
      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
      className="w-full h-full"
    >
      <AdvancedMarker
        ref={markerRef}
        position={{ lat: resolvedPlace.lat, lng: resolvedPlace.lng }}
        title={resolvedPlace.displayName || businessName}
        onClick={() => setInfoOpen(true)}
      >
        <Pin
          background="#8B42C9"
          borderColor="#4C1D95"
          glyphColor="#F5D061"
          scale={1.2}
        />
      </AdvancedMarker>

      {infoOpen && marker && (
        <InfoWindow
          anchor={marker}
          maxWidth={260}
          shouldFocus={false}
          headerContent={
            <span className="text-sm font-bold text-[#211B25] leading-snug">
              {resolvedPlace.displayName || businessName}
            </span>
          }
          onCloseClick={() => setInfoOpen(false)}
        >
          <div className="space-y-1.5 text-[#211B25] pb-1">
            <p className="text-xs text-[#524858] leading-relaxed">
              {resolvedPlace.formattedAddress || locationText}
            </p>
            <a
              href={googleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#8B42C9] hover:underline outline-none focus-visible:ring-2 focus-visible:ring-[#8B42C9] rounded"
            >
              <span>View on Google Maps</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </InfoWindow>
      )}
    </GoogleMap>
  );
};

export const StoreLocationMap: React.FC<StoreLocationMapProps> = ({
  businessName,
  locationText,
  googleMapsUrl
}) => {
  const apiKey =
    sanitizeMapsKey(import.meta.env.VITE_GOOGLE_MAPS_API_KEY) ||
    sanitizeMapsKey(typeof __GOOGLE_MAPS_API_KEY__ !== 'undefined' ? __GOOGLE_MAPS_API_KEY__ : '');
  const [resolvedPlace, setResolvedPlace] = useState<ResolvedPlace | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [providerError, setProviderError] = useState(false);

  const directionsHref = googleMapsUrl || resolvedPlace?.googleMapsURI || '#';

  return (
    <section className="bg-white dark:bg-[#120D1B] rounded-3xl border border-[#E4DDD0] dark:border-[#261B36] overflow-hidden shadow-sm dark:shadow-none">
      {/* Header Bar */}
      <div className="p-6 sm:p-8 border-b border-[#E4DDD0] dark:border-[#261B36] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-[#8B42C9] dark:text-[#F5D061] font-semibold">
            <MapPin className="w-4 h-4" />
            <span>Visit Our Store in Monrovia</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-serif font-bold text-[#211B25] dark:text-[#F3EFEA]">
            Find {businessName} on Google Maps
          </h2>
          <p className="text-xs text-[#524858] dark:text-[#C5B9D8]">
            {resolvedPlace?.formattedAddress || locationText}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <a
            href={directionsHref}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B42C9] to-[#C99A35] dark:from-[#A855F7] dark:to-[#CA8A04] hover:opacity-95 text-white dark:text-[#0A0710] font-semibold text-xs flex items-center gap-2 shadow-sm transition-all whitespace-nowrap shrink-0"
          >
            <Navigation className="w-3.5 h-3.5" />
            <span>Open Google Business &amp; Map</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {/* Interactive Map Container with Explicit Height (CF2) */}
      <div className="relative w-full h-[380px] sm:h-[420px] bg-[#FAF8F4] dark:bg-[#171022]">
        {apiKey ? (
          <APIProvider
            apiKey={apiKey}
            libraries={['places', 'marker']}
            language="en"
            region="LR"
            onError={() => setProviderError(true)}
          >
            <StoreMapCanvas
              apiKey={apiKey}
              businessName={businessName}
              locationText={locationText}
              googleMapsUrl={directionsHref}
              providerError={providerError}
              onPlaceResolved={setResolvedPlace}
              onLookupError={setLookupError}
            />
          </APIProvider>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
            <MapPin className="w-8 h-8 text-[#8B42C9] dark:text-[#F5D061]" />
            <div className="space-y-1 max-w-md">
              <p className="text-sm font-semibold text-[#211B25] dark:text-[#F3EFEA]">
                {businessName}
              </p>
              <p className="text-xs text-[#746B78] dark:text-[#C5B9D8]">
                {locationText}
              </p>
            </div>
            <a
              href={directionsHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#8B42C9] hover:bg-[#7A35B5] text-white text-xs font-semibold transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>View Store on Google Maps</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </div>

      {lookupError && (
        <div className="px-6 py-3 bg-[#FAF8F4] dark:bg-[#171022] border-t border-[#E4DDD0] dark:border-[#261B36] text-xs text-[#746B78] dark:text-[#C5B9D8]">
          {lookupError}
        </div>
      )}
    </section>
  );
};
