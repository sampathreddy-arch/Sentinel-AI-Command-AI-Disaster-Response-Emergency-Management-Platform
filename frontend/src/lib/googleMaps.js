/**
 * Lightweight loader for the Google Maps JavaScript API.
 * Avoids pulling in a heavy wrapper dependency and stays compatible with React 19.
 */

let loadPromise = null;
let loadedKey = null;

export function loadGoogleMaps(apiKey) {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Google Maps requires a browser environment."));
  }
  if (window.google?.maps?.Map) {
    return Promise.resolve(window.google.maps);
  }
  if (loadPromise && loadedKey === apiKey) {
    return loadPromise;
  }

  loadedKey = apiKey;
  loadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-sentinel-gmaps="true"]');
    if (existing) existing.remove();

    const callbackName = "__sentinelGoogleMapsReady";
    const timeoutId = window.setTimeout(() => {
      cleanup();
      loadPromise = null;
      reject(new Error("Timed out loading Google Maps JavaScript API."));
    }, 12000);

    function cleanup() {
      window.clearTimeout(timeoutId);
      try {
        delete window[callbackName];
      } catch {
        window[callbackName] = undefined;
      }
    }

    window[callbackName] = () => {
      cleanup();
      if (window.google?.maps?.Map) {
        resolve(window.google.maps);
      } else {
        loadPromise = null;
        reject(new Error("Google Maps API loaded without Map constructor."));
      }
    };

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&callback=${callbackName}`;
    script.async = true;
    script.defer = true;
    script.dataset.sentinelGmaps = "true";
    script.onerror = () => {
      cleanup();
      loadPromise = null;
      reject(new Error("Failed to load Google Maps JavaScript API script."));
    };
    document.head.appendChild(script);
  });

  return loadPromise;
}

/** Dark operations-centre style tuned to Sentinel's ink/ember palette. */
export const DARK_MAP_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#0c1118" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#080b10" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#7687a1" }] },
  { featureType: "administrative.locality", elementType: "labels.text.fill", stylers: [{ color: "#aab7cb" }] },
  { featureType: "administrative.neighborhood", elementType: "labels.text.fill", stylers: [{ color: "#65758e" }] },
  { featureType: "poi", elementType: "geometry", stylers: [{ color: "#111722" }] },
  { featureType: "poi", elementType: "labels.text.fill", stylers: [{ color: "#586882" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#0d1715" }] },
  { featureType: "poi.park", elementType: "labels.text.fill", stylers: [{ color: "#4d7367" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#1a2230" }] },
  { featureType: "road", elementType: "geometry.stroke", stylers: [{ color: "#0f141d" }] },
  { featureType: "road", elementType: "labels.text.fill", stylers: [{ color: "#6f809b" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#273347" }] },
  { featureType: "road.highway", elementType: "geometry.stroke", stylers: [{ color: "#131924" }] },
  { featureType: "road.highway", elementType: "labels.text.fill", stylers: [{ color: "#98a7be" }] },
  { featureType: "transit", elementType: "geometry", stylers: [{ color: "#151c28" }] },
  { featureType: "transit.station", elementType: "labels.text.fill", stylers: [{ color: "#6b7d97" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#070b12" }] },
  { featureType: "water", elementType: "labels.text.fill", stylers: [{ color: "#43536d" }] },
  { featureType: "water", elementType: "labels.text.stroke", stylers: [{ color: "#06080c" }] },
];
