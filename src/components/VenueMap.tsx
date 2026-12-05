/// <reference types="google.maps" />
import { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Car, ExternalLink, Footprints, LocateFixed, MapPin, Navigation, Route as RouteIcon, Search, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { DEFAULT_CEREMONY_COORDS, DEFAULT_VENUE_COORDS } from '../types';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

export interface PlaceSelection {
  name: string;
  address: string;
  lat: number;
  lng: number;
  placeId: string;
}

interface VenueMapProps {
  ceremonyPlace?: string;
  ceremonyAddress?: string;
  ceremonyLat?: number;
  ceremonyLng?: number;
  partyPlace?: string;
  partyAddress?: string;
  partyLat?: number;
  partyLng?: number;
  isDark?: boolean;
  showItineraryControls?: boolean;
}

type RouteTravelMode = 'DRIVING' | 'WALKING';

interface RouteSummary {
  distanceMeters: number;
  durationMillis: number;
}

type ComputeRoutesPromise = ReturnType<typeof google.maps.routes.Route.computeRoutes>;

interface RouteOverlayProps {
  originLat: number;
  originLng: number;
  destLat: number;
  destLng: number;
  travelMode: RouteTravelMode;
  language: string;
  onStatusChange: (status: { loading: boolean; error: string | null; summary: RouteSummary | null }) => void;
}

function RouteOverlay({
  originLat,
  originLng,
  destLat,
  destLng,
  travelMode,
  language,
  onStatusChange,
}: RouteOverlayProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  useEffect(() => {
    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      return;
    }

    const requestKey = `${originLat.toFixed(6)},${originLng.toFixed(6)}->${destLat.toFixed(6)},${destLng.toFixed(6)}:${travelMode}:${language}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      onStatusChangeRef.current({ loading: true, error: null, summary: null });

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: originLat, lng: originLng },
        destination: { lat: destLat, lng: destLng },
        travelMode,
        language,
        internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (!routes || routes.length === 0) {
          onStatusChangeRef.current({ loading: false, error: 'NO_ROUTE', summary: null });
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#C98267',
            strokeOpacity: 0.95,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport);
        }

        onStatusChangeRef.current({
          loading: false,
          error: null,
          summary: {
            distanceMeters: primaryRoute.distanceMeters ?? 0,
            durationMillis: primaryRoute.durationMillis ?? 0,
          },
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        const msg = err instanceof Error ? err.message : String(err || '');
        if (/RESOURCE_EXHAUSTED|OVER_QUERY_LIMIT|429|Quota/i.test(msg)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded', { detail: { reason: 'routes_quota', message: msg } }));
        }
        onStatusChangeRef.current({ loading: false, error: 'ROUTE_FAILED', summary: null });
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, originLat, originLng, destLat, destLng, travelMode, language]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

function formatRouteDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatRouteDuration(millis: number, lang: 'fr' | 'en'): string {
  if (!Number.isFinite(millis) || millis <= 0) return '—';
  const totalMinutes = Math.max(1, Math.round(millis / 60000));
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (lang === 'en') {
    return mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr`;
  }
  return mins > 0 ? `${hours} h ${String(mins).padStart(2, '0')}` : `${hours} h`;
}

export function VenueMap({
  ceremonyPlace = 'Eglise M.I.R.E.I',
  ceremonyAddress = 'Av. Kiese N°43 Ndjili Q9, Kinshasa',
  ceremonyLat,
  ceremonyLng,
  partyPlace = 'Salle des fêtes EXODUS',
  partyAddress = 'Av. Ikelemba N°A10 C/KALAMU, Kinshasa',
  partyLat,
  partyLng,
  isDark = false,
  showItineraryControls = false,
}: VenueMapProps) {
  const { lang, t } = useLanguage();
  const [selectedPin, setSelectedPin] = useState<'ceremony' | 'party' | null>('party');
  const [activeDest, setActiveDest] = useState<'ceremony' | 'party'>('party');
  const [routeOrigin, setRouteOrigin] = useState<{ lat: number; lng: number; kind: 'user' | 'ceremony' } | null>(null);
  const [travelMode, setTravelMode] = useState<RouteTravelMode>('DRIVING');
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [routeStatus, setRouteStatus] = useState<{
    loading: boolean;
    error: string | null;
    summary: RouteSummary | null;
  }>({ loading: false, error: null, summary: null });

  const partyPos = {
    lat: typeof partyLat === 'number' && Number.isFinite(partyLat) ? partyLat : DEFAULT_VENUE_COORDS.lat,
    lng: typeof partyLng === 'number' && Number.isFinite(partyLng) ? partyLng : DEFAULT_VENUE_COORDS.lng,
  };

  const ceremonyPos = {
    lat: typeof ceremonyLat === 'number' && Number.isFinite(ceremonyLat) ? ceremonyLat : DEFAULT_CEREMONY_COORDS.lat,
    lng: typeof ceremonyLng === 'number' && Number.isFinite(ceremonyLng) ? ceremonyLng : DEFAULT_CEREMONY_COORDS.lng,
  };

  const destPlace = activeDest === 'ceremony' ? ceremonyPlace : partyPlace;
  const destAddress = activeDest === 'ceremony' ? ceremonyAddress : partyAddress;
  const destPos = activeDest === 'ceremony' ? ceremonyPos : partyPos;
  const destQuery = [destPlace, destAddress].filter(Boolean).join(', ') || `${destPos.lat},${destPos.lng}`;

  const originQuery = routeOrigin ? `&origin=${encodeURIComponent(`${routeOrigin.lat},${routeOrigin.lng}`)}` : '';
  const modeQuery = `&travelmode=${travelMode.toLowerCase()}`;
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destQuery)}${originQuery}${modeQuery}`;

  const selectVenue = (venue: 'ceremony' | 'party') => {
    setSelectedPin(venue);
    setActiveDest(venue);
    setGeoError(null);
  };

  const handleUseMyLocation = () => {
    setGeoError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError(t('map.geoUnsupported'));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setRouteOrigin({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          kind: 'user',
        });
      },
      () => {
        setLocating(false);
        setGeoError(t('map.geoDenied'));
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const handleCeremonyToParty = () => {
    setGeoError(null);
    setActiveDest('party');
    setSelectedPin('party');
    setRouteOrigin({
      lat: ceremonyPos.lat,
      lng: ceremonyPos.lng,
      kind: 'ceremony',
    });
  };

  const clearRoute = () => {
    setRouteOrigin(null);
    setGeoError(null);
    setRouteStatus({ loading: false, error: null, summary: null });
  };

  if (!MAPS_API_KEY) {
    return (
      <div className="rounded-xl border border-[#D9B8A7]/60 dark:border-[#6D5145]/60 bg-[#FAF5EF] dark:bg-[#1E1918] p-5 text-center space-y-3">
        <MapPin className="h-7 w-7 mx-auto text-[#B88952]" aria-hidden="true" />
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => selectVenue('ceremony')}
            className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-semibold border transition cursor-pointer ${
              activeDest === 'ceremony'
                ? 'acm-luxury-gradient text-[#F4EDE5] border-[#B88952]/70'
                : 'border-[#D9B8A7]/70 dark:border-[#6D5145]/70 text-[#6D5145] dark:text-[#D9B8A7]'
            }`}
          >
            {t('map.ceremonyBtn', { place: ceremonyPlace })}
          </button>
          <button
            type="button"
            onClick={() => selectVenue('party')}
            className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-semibold border transition cursor-pointer ${
              activeDest === 'party'
                ? 'acm-luxury-gradient text-[#F4EDE5] border-[#B88952]/70'
                : 'border-[#D9B8A7]/70 dark:border-[#6D5145]/70 text-[#6D5145] dark:text-[#D9B8A7]'
            }`}
          >
            {t('map.partyBtn', { place: partyPlace })}
          </button>
        </div>
        <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]">
          <strong>{destPlace}</strong> — {destAddress}
        </p>
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary text-xs"
        >
          <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
          {t('map.openDirections')}
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="h-[280px] sm:h-[320px] w-full rounded-xl overflow-hidden border border-[#D9B8A7]/60 dark:border-[#6D5145]/60 bg-[#F4EDE5] dark:bg-[#171515]">
        <APIProvider apiKey={MAPS_API_KEY} libraries={['marker', 'places', 'routes']} language={lang}>
          <GoogleMap
            mapId="DEMO_MAP_ID"
            defaultCenter={partyPos}
            center={selectedPin === 'ceremony' ? ceremonyPos : partyPos}
            defaultZoom={12}
            colorScheme={isDark ? 'DARK' : 'LIGHT'}
            gestureHandling="cooperative"
            disableDefaultUI={false}
            internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
            className="w-full h-full"
          >
            <AdvancedMarker
              position={ceremonyPos}
              title={ceremonyPlace}
              onClick={() => selectVenue('ceremony')}
            >
              <Pin background="#6D5145" glyphColor="#F4EDE5" borderColor="#FFFFFF" />
            </AdvancedMarker>

            <AdvancedMarker
              position={partyPos}
              title={partyPlace}
              onClick={() => selectVenue('party')}
            >
              <Pin background="#B88952" glyphColor="#171515" borderColor="#171515" />
            </AdvancedMarker>

            {routeOrigin && routeOrigin.kind === 'user' && (
              <AdvancedMarker
                position={{ lat: routeOrigin.lat, lng: routeOrigin.lng }}
                title={t('map.myPositionLabel')}
              >
                <Pin background="#C98267" glyphColor="#FFFFFF" borderColor="#171515" />
              </AdvancedMarker>
            )}

            {routeOrigin && (
              <RouteOverlay
                originLat={routeOrigin.lat}
                originLng={routeOrigin.lng}
                destLat={destPos.lat}
                destLng={destPos.lng}
                travelMode={travelMode}
                language={lang}
                onStatusChange={setRouteStatus}
              />
            )}

            {selectedPin === 'ceremony' && (
              <InfoWindow position={ceremonyPos} onCloseClick={() => setSelectedPin(null)}>
                <div className="text-[#171515] max-w-[210px] p-0.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#A66E4F]">
                    {t('map.ceremonyBadge')}
                  </div>
                  <div className="font-bold text-sm mt-0.5">{ceremonyPlace}</div>
                  <div className="text-xs text-[#6D5145] mt-0.5">{ceremonyAddress}</div>
                </div>
              </InfoWindow>
            )}

            {selectedPin === 'party' && (
              <InfoWindow position={partyPos} onCloseClick={() => setSelectedPin(null)}>
                <div className="text-[#171515] max-w-[210px] p-0.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#A66E4F]">
                    {t('map.partyBadge')}
                  </div>
                  <div className="font-bold text-sm mt-0.5">{partyPlace}</div>
                  <div className="text-xs text-[#6D5145] mt-0.5">{partyAddress}</div>
                </div>
              </InfoWindow>
            )}
          </GoogleMap>
        </APIProvider>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => selectVenue('ceremony')}
            className={`min-h-[36px] rounded-xl px-3 py-1.5 font-semibold border transition-all duration-150 cursor-pointer active:scale-[0.97] ${
              activeDest === 'ceremony'
                ? 'acm-luxury-gradient text-[#F4EDE5] border-[#B88952]/70 dark:acm-terracotta-gradient dark:text-[#171515] shadow-xs'
                : 'border-[#D9B8A7]/70 dark:border-[#6D5145]/70 text-[#6D5145] dark:text-[#D9B8A7] hover:border-[#B88952]'
            }`}
          >
            {t('map.ceremonyBtn', { place: ceremonyPlace })}
          </button>
          <button
            type="button"
            onClick={() => selectVenue('party')}
            className={`min-h-[36px] rounded-xl px-3 py-1.5 font-semibold border transition-all duration-150 cursor-pointer active:scale-[0.97] ${
              activeDest === 'party'
                ? 'acm-luxury-gradient text-[#F4EDE5] border-[#B88952]/70 dark:acm-terracotta-gradient dark:text-[#171515] shadow-xs'
                : 'border-[#D9B8A7]/70 dark:border-[#6D5145]/70 text-[#6D5145] dark:text-[#D9B8A7] hover:border-[#B88952]'
            }`}
          >
            {t('map.partyBtn', { place: partyPlace })}
          </button>
        </div>

        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 font-semibold text-[#A66E4F] dark:text-[#D9B8A7] hover:underline"
        >
          {t('map.directions')}
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>

      {showItineraryControls && (
        <div className="rounded-xl border border-[#D9B8A7]/60 dark:border-[#6D5145]/55 bg-[#FAF5EF]/90 dark:bg-[#1E1918]/90 p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={locating}
                onClick={handleUseMyLocation}
                className="btn-secondary !min-h-[36px] !px-3 text-xs"
              >
                <LocateFixed className="h-3.5 w-3.5 text-[#C98267]" aria-hidden="true" />
                {locating ? t('map.locating') : t('map.fromMyLocation')}
              </button>
              <button
                type="button"
                onClick={handleCeremonyToParty}
                className="btn-secondary !min-h-[36px] !px-3 text-xs"
              >
                <RouteIcon className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
                {t('map.ceremonyToParty')}
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTravelMode('DRIVING')}
                aria-pressed={travelMode === 'DRIVING'}
                className={`min-h-[32px] inline-flex items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold border transition cursor-pointer ${
                  travelMode === 'DRIVING'
                    ? 'border-[#B88952] bg-[#B88952]/15 text-[#8F6534] dark:text-[#F4EDE5]'
                    : 'border-[#D9B8A7]/60 dark:border-[#6D5145]/60 text-[#6D5145] dark:text-[#D9B8A7]/75'
                }`}
              >
                <Car className="h-3.5 w-3.5" aria-hidden="true" />
                {t('map.modeDriving')}
              </button>
              <button
                type="button"
                onClick={() => setTravelMode('WALKING')}
                aria-pressed={travelMode === 'WALKING'}
                className={`min-h-[32px] inline-flex items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold border transition cursor-pointer ${
                  travelMode === 'WALKING'
                    ? 'border-[#B88952] bg-[#B88952]/15 text-[#8F6534] dark:text-[#F4EDE5]'
                    : 'border-[#D9B8A7]/60 dark:border-[#6D5145]/60 text-[#6D5145] dark:text-[#D9B8A7]/75'
                }`}
              >
                <Footprints className="h-3.5 w-3.5" aria-hidden="true" />
                {t('map.modeWalking')}
              </button>
              {routeOrigin && (
                <button
                  type="button"
                  onClick={clearRoute}
                  title={t('map.clearRoute')}
                  aria-label={t('map.clearRoute')}
                  className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg border border-[#D9B8A7]/60 dark:border-[#6D5145]/60 text-[#6D5145] dark:text-[#D9B8A7] hover:bg-[#D9B8A7]/20 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {routeStatus.loading && (
            <p className="text-xs font-medium text-[#6D5145] dark:text-[#D9B8A7]">
              {t('map.calculatingRoute')}
            </p>
          )}

          {geoError && (
            <p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {geoError}
            </p>
          )}

          {routeStatus.error && (
            <p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {t('map.routeError')}
            </p>
          )}

          {routeStatus.summary && routeOrigin && !routeStatus.loading && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white dark:bg-[#29211F] border border-[#B88952]/40 px-3 py-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Navigation className="h-4 w-4 text-[#C98267] shrink-0" aria-hidden="true" />
                <span className="font-semibold text-[#171515] dark:text-[#F4EDE5] truncate">
                  {t('map.routeTo', { place: destPlace })}
                </span>
              </div>
              <div className="flex items-center gap-3 font-bold tabular-nums text-[#8F6534] dark:text-[#D9B8A7] shrink-0">
                <span>{formatRouteDistance(routeStatus.summary.distanceMeters)}</span>
                <span>·</span>
                <span>{formatRouteDuration(routeStatus.summary.durationMillis, lang)}</span>
              </div>
            </div>
          )}

          <div className="pt-1">
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary w-full !min-h-[42px] text-xs sm:text-sm"
            >
              <Navigation className="h-4 w-4" aria-hidden="true" />
              {t('map.openDirections')} — {destPlace}
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

interface AutocompleteInnerProps {
  value: string;
  placeholder?: string;
  onSelectPlace: (place: PlaceSelection) => void;
  onInputChange: (text: string) => void;
}

function AutocompleteInner({ value, placeholder, onSelectPlace, onInputChange }: AutocompleteInnerProps) {
  const { t } = useLanguage();
  const placesLib = useMapsLibrary('places');
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (placesLib && !sessionTokenRef.current) {
      sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
    }
  }, [placesLib]);

  const handleSearch = async (queryText: string) => {
    onInputChange(queryText);
    if (!placesLib || queryText.trim().length < 3) {
      setSuggestions([]);
      setOpen(false);
      return;
    }
    try {
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      }
      const { suggestions: res } = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: queryText,
        sessionToken: sessionTokenRef.current,
      });
      setSuggestions(res.slice(0, 5));
      setOpen(res.length > 0);
    } catch {
      setSuggestions([]);
      setOpen(false);
    }
  };

  const handlePick = async (s: google.maps.places.AutocompleteSuggestion) => {
    const pred = s.placePrediction;
    if (!pred || !placesLib) return;
    try {
      const place = pred.toPlace();
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location', 'id'] });
      const loc = place.location;
      onSelectPlace({
        name: place.displayName || pred.mainText?.text || value,
        address: place.formattedAddress || pred.text?.text || '',
        lat: loc ? loc.lat() : DEFAULT_VENUE_COORDS.lat,
        lng: loc ? loc.lng() : DEFAULT_VENUE_COORDS.lng,
        placeId: place.id || '',
      });
    } finally {
      sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      setSuggestions([]);
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" aria-hidden="true" />
        <input
          type="text"
          value={value}
          onChange={(e) => handleSearch(e.target.value)}
          onBlur={() => setTimeout(() => setOpen(false), 180)}
          placeholder={placeholder || t('map.searchPlaceholder')}
          className="acm-input !pl-9"
        />
      </div>
      {open && suggestions.length > 0 && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 mt-1 z-40 rounded-xl border border-[#D9B8A7]/70 dark:border-[#6D5145]/70 bg-white dark:bg-[#241D1B] shadow-xl divide-y divide-[#D9B8A7]/30 dark:divide-[#6D5145]/30 max-h-56 overflow-y-auto"
        >
          {suggestions.map((s, idx) => {
            const main = s.placePrediction?.mainText?.text || s.placePrediction?.text?.text || '';
            const sub = s.placePrediction?.secondaryText?.text || '';
            return (
              <li key={s.placePrediction?.placeId || idx}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handlePick(s);
                  }}
                  className="w-full text-left px-3.5 py-2.5 hover:bg-[#F4EDE5] dark:hover:bg-[#3B2C27]/50 transition cursor-pointer"
                >
                  <div className="text-sm font-medium text-[#171515] dark:text-[#F4EDE5]">{main}</div>
                  {sub && <div className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/75">{sub}</div>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function PlaceAutocompleteInput(props: AutocompleteInnerProps) {
  const { t } = useLanguage();
  if (!MAPS_API_KEY) {
    return (
      <input
        type="text"
        value={props.value}
        onChange={(e) => props.onInputChange(e.target.value)}
        placeholder={props.placeholder || t('map.fullAddress')}
        className="acm-input"
      />
    );
  }
  return (
    <APIProvider apiKey={MAPS_API_KEY} libraries={['places']}>
      <AutocompleteInner {...props} />
    </APIProvider>
  );
}
