/// <reference types="google.maps" />
import { useEffect, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, MapPin, Search } from 'lucide-react';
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
}: VenueMapProps) {
  const { t } = useLanguage();
  const [selectedPin, setSelectedPin] = useState<'ceremony' | 'party' | null>('party');

  const partyPos = {
    lat: typeof partyLat === 'number' && Number.isFinite(partyLat) ? partyLat : DEFAULT_VENUE_COORDS.lat,
    lng: typeof partyLng === 'number' && Number.isFinite(partyLng) ? partyLng : DEFAULT_VENUE_COORDS.lng,
  };

  const ceremonyPos = {
    lat: typeof ceremonyLat === 'number' && Number.isFinite(ceremonyLat) ? ceremonyLat : DEFAULT_CEREMONY_COORDS.lat,
    lng: typeof ceremonyLng === 'number' && Number.isFinite(ceremonyLng) ? ceremonyLng : DEFAULT_CEREMONY_COORDS.lng,
  };

  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
    `${partyPlace}, ${partyAddress}`,
  )}`;

  if (!MAPS_API_KEY) {
    return (
      <div className="rounded-xl border border-[#D9B8A7]/60 dark:border-[#6D5145]/60 bg-[#FAF5EF] dark:bg-[#1E1918] p-5 text-center space-y-3">
        <MapPin className="h-7 w-7 mx-auto text-[#B88952]" aria-hidden="true" />
        <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]">
          <strong>{partyPlace}</strong> — {partyAddress}
        </p>
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-primary text-xs"
        >
          {t('map.openDirections')}
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="h-[280px] sm:h-[320px] w-full rounded-xl overflow-hidden border border-[#D9B8A7]/60 dark:border-[#6D5145]/60 bg-[#F4EDE5] dark:bg-[#171515]">
        <APIProvider apiKey={MAPS_API_KEY} libraries={['marker', 'places']}>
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
              onClick={() => setSelectedPin('ceremony')}
            >
              <Pin background="#6D5145" glyphColor="#F4EDE5" borderColor="#FFFFFF" />
            </AdvancedMarker>

            <AdvancedMarker
              position={partyPos}
              title={partyPlace}
              onClick={() => setSelectedPin('party')}
            >
              <Pin background="#B88952" glyphColor="#171515" borderColor="#171515" />
            </AdvancedMarker>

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
            onClick={() => setSelectedPin('ceremony')}
            className={`min-h-[36px] rounded-xl px-3 py-1.5 font-semibold border transition-all duration-150 cursor-pointer active:scale-[0.97] ${
              selectedPin === 'ceremony'
                ? 'acm-luxury-gradient text-[#F4EDE5] border-[#B88952]/70 dark:acm-terracotta-gradient dark:text-[#171515] shadow-xs'
                : 'border-[#D9B8A7]/70 dark:border-[#6D5145]/70 text-[#6D5145] dark:text-[#D9B8A7] hover:border-[#B88952]'
            }`}
          >
            {t('map.ceremonyBtn', { place: ceremonyPlace })}
          </button>
          <button
            type="button"
            onClick={() => setSelectedPin('party')}
            className={`min-h-[36px] rounded-xl px-3 py-1.5 font-semibold border transition-all duration-150 cursor-pointer active:scale-[0.97] ${
              selectedPin === 'party'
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
