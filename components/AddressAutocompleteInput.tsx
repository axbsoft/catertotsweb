// A text input wired to Google Places Autocomplete. As the user picks an address from
// the dropdown it reports the formatted address AND its exact coordinates (geometry),
// so callers can store lat/lng. Degrades to a plain input when no Maps key is set.
import React, { useEffect, useRef } from 'react';
import { loadGoogleMaps, googleMapsConfigured } from '../lib/googleMaps';

interface Props {
  value: string;
  onChange: (value: string) => void;
  onPlace?: (p: { address: string; lat: number; lng: number }) => void;
  className?: string;
  placeholder?: string;
  required?: boolean;
}

export const AddressAutocompleteInput: React.FC<Props> = ({ value, onChange, onPlace, className, placeholder, required }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const acRef = useRef<any>(null);

  useEffect(() => {
    if (!googleMapsConfigured()) return;
    let cancelled = false;
    let listener: any = null;
    loadGoogleMaps().then((maps) => {
      if (cancelled || !inputRef.current || acRef.current) return;
      const ac = new maps.places.Autocomplete(inputRef.current, {
        types: ['address'],
        fields: ['formatted_address', 'geometry'],
        componentRestrictions: { country: 'us' },
      });
      acRef.current = ac;
      listener = ac.addListener('place_changed', () => {
        const place = ac.getPlace();
        const addr = place?.formatted_address || inputRef.current?.value || '';
        onChange(addr);
        const loc = place?.geometry?.location;
        if (loc && onPlace) onPlace({ address: addr, lat: loc.lat(), lng: loc.lng() });
      });
    }).catch(() => { /* autocomplete is optional */ });
    return () => {
      cancelled = true;
      if (listener && (window as any).google?.maps?.event) (window as any).google.maps.event.removeListener(listener);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <input
      ref={inputRef}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      required={required}
      className={className}
    />
  );
};

export default AddressAutocompleteInput;
