// Shared Google Maps JS API loader. Loads the script once (with the libraries we
// need across the app — places for address autocomplete, marker for the van map)
// and resolves when `window.google.maps` is ready. The key comes from the
// VITE_GOOGLE_MAPS_API_KEY build env var. Returns null when no key is configured
// so callers can degrade gracefully instead of throwing.
const KEY = (import.meta as any).env?.VITE_GOOGLE_MAPS_API_KEY || '';

let mapsPromise: Promise<any> | null = null;

export function googleMapsConfigured(): boolean {
  return !!KEY;
}

export function loadGoogleMaps(): Promise<any> {
  if ((window as any).google?.maps) return Promise.resolve((window as any).google.maps);
  if (mapsPromise) return mapsPromise;
  if (!KEY) return Promise.reject(new Error('Google Maps API key is not configured.'));

  mapsPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById('google-maps-js') as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve((window as any).google.maps));
      existing.addEventListener('error', reject);
      return;
    }
    const s = document.createElement('script');
    s.id = 'google-maps-js';
    s.async = true;
    s.defer = true;
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(KEY)}&libraries=places,marker`;
    s.onload = () => resolve((window as any).google.maps);
    s.onerror = () => reject(new Error('Failed to load Google Maps.'));
    document.head.appendChild(s);
  });
  return mapsPromise;
}
