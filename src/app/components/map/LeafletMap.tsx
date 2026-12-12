/**
 * The one Leaflet wrapper (Leaflet 1.9, no react-leaflet): creates the map once in a div,
 * adds OpenStreetMap tiles with their required attribution, and removes the map on unmount.
 * Callers draw on the map through `onReady`.
 */
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Geo } from '@/domain';
import { cn } from '@/app/lib/utils';

const TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

const isTouch = () =>
  typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window);

export function LeafletMap({
  className,
  center,
  zoom,
  onReady,
  touchPan = true,
}: {
  className?: string;
  center: Geo;
  zoom: number;
  onReady: (map: L.Map) => void;
  /** false: on touch screens one finger scrolls the page; the map pans only after "ขยายแผนที่". */
  touchPan?: boolean;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const ready = useRef(onReady);
  ready.current = onReady;
  const start = useRef({ center, zoom });
  const [locked] = useState(() => !touchPan && isTouch());
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, {
      center: [start.current.center.lat, start.current.center.lng],
      zoom: start.current.zoom,
      dragging: !locked,
      scrollWheelZoom: false,
    });
    L.tileLayer(TILES, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(m);
    map.current = m;
    ready.current(m);
    // Inside dialogs the container has no size on the first frame.
    const t = window.setTimeout(() => m.invalidateSize(), 50);
    return () => {
      window.clearTimeout(t);
      m.remove();
      map.current = null;
    };
  }, [locked]);

  useEffect(() => {
    const m = map.current;
    if (!m || !locked) return;
    if (expanded) m.dragging.enable();
    else m.dragging.disable();
    const t = window.setTimeout(() => m.invalidateSize(), 50);
    return () => window.clearTimeout(t);
  }, [expanded, locked]);

  return (
    <div className={cn('relative isolate', expanded ? 'fixed inset-0 z-[60] bg-background' : className)}>
      <div ref={el} className="size-full" />
      {locked && (
        <button
          type="button"
          onClick={() => setExpanded((x) => !x)}
          className="absolute top-2 right-2 z-[1000] h-12 rounded-lg border bg-background/95 px-4 text-base font-medium shadow"
        >
          {expanded ? 'ย่อแผนที่' : 'ขยายแผนที่'}
        </button>
      )}
    </div>
  );
}
