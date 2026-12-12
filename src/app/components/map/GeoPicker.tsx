/**
 * Pick one location four ways: search by name (Nominatim), drag/tap the pin, "ใช้ตำแหน่งตอนนี้"
 * (GPS), or paste coordinates / a long Google Maps link.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { LocateFixedIcon, SearchIcon } from 'lucide-react';
import { roundGeo, type Geo } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Input } from '@/app/components/ui/input';
import { formatGeo, geoErrorMessage, parseLatLng } from '@/app/lib/geo';
import { geocoder, type Place } from '@/app/lib/geocode';
import { LeafletMap } from './LeafletMap';
import { plainPin } from './pins';

const BANGKOK: Geo = { lat: 13.7563, lng: 100.5018 };
const FIELD = 'h-12 text-base md:text-base';
const COOLDOWN_MS = 1000;

const fmtKm = (km: number) => (km < 1 ? `${Math.round(km * 1000)} ม.` : `${km.toFixed(1)} กม.`);

export function GeoPicker({
  value,
  near,
  onChange,
}: {
  value: Geo | null;
  near: Geo | null;
  onChange: (g: Geo | null) => void;
}) {
  const map = useRef<L.Map | null>(null);
  const pin = useRef<L.Marker | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  const [start] = useState(() => ({ center: value ?? near ?? BANGKOK, zoom: value ? 16 : 11 }));

  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState<Place[]>([]);
  const [searchMsg, setSearchMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooling, setCooling] = useState(false);
  const [paste, setPaste] = useState('');
  const [pasteMsg, setPasteMsg] = useState<string | null>(null);
  const [gpsMsg, setGpsMsg] = useState<string | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [accuracy, setAccuracy] = useState<number | null>(null);

  const pick = (g: Geo, zoomTo?: number) => {
    const r = roundGeo(g);
    change.current(r);
    if (zoomTo && map.current) map.current.setView([r.lat, r.lng], Math.max(map.current.getZoom(), zoomTo));
  };

  // Runs in the child's mount effect, i.e. before this component's effects, so the pin effect
  // below always sees the live map. A re-created map (StrictMode) starts without a pin.
  const onReady = useCallback((m: L.Map) => {
    map.current = m;
    pin.current = null;
    m.on('click', (e: L.LeafletMouseEvent) => {
      setAccuracy(null);
      change.current(roundGeo({ lat: e.latlng.lat, lng: e.latlng.lng }));
    });
  }, []);

  // Keep the pin where `value` says. (Also re-runs when the map is re-created, via `map` ref
  // being replaced before this effect — StrictMode mounts effects twice in the same order.)
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    if (!value) {
      pin.current?.remove();
      pin.current = null;
      return;
    }
    if (!pin.current) {
      const mk = L.marker([value.lat, value.lng], { icon: plainPin(), draggable: true, autoPan: true }).addTo(m);
      mk.on('dragend', () => {
        const ll = mk.getLatLng();
        setAccuracy(null);
        change.current(roundGeo({ lat: ll.lat, lng: ll.lng }));
      });
      pin.current = mk;
    } else {
      pin.current.setLatLng([value.lat, value.lng]);
    }
  }, [value]);

  const search = async () => {
    if (busy || cooling) return;
    setBusy(true);
    setSearchMsg(null);
    const r = await geocoder.search(query, near);
    setBusy(false);
    setCooling(true);
    window.setTimeout(() => setCooling(false), COOLDOWN_MS);
    if (r.ok) setPlaces(r.places);
    else {
      setPlaces([]);
      setSearchMsg(r.message);
    }
  };

  const locate = () => {
    setGpsMsg(null);
    if (!window.isSecureContext) return setGpsMsg(geoErrorMessage('insecure'));
    if (!navigator.geolocation) return setGpsMsg(geoErrorMessage('unavailable'));
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setGpsBusy(false);
        setAccuracy(Math.round(p.coords.accuracy));
        pick({ lat: p.coords.latitude, lng: p.coords.longitude }, 17);
      },
      (e) => {
        setGpsBusy(false);
        setGpsMsg(geoErrorMessage(e.code === 1 ? 'denied' : e.code === 3 ? 'timeout' : 'unavailable'));
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const applyPaste = () => {
    if (!paste.trim()) return setPasteMsg(null);
    const r = parseLatLng(paste);
    if (!r.ok) return setPasteMsg(r.message);
    setPasteMsg(null);
    setPaste('');
    setAccuracy(null);
    pick(r.geo, 16);
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Input
          className={FIELD}
          value={query}
          placeholder="ค้นหา เช่น Big C ลาดพร้าว"
          aria-label="ค้นหาสถานที่"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void search();
            }
          }}
        />
        <Button type="button" className="h-12 px-4 text-base" disabled={busy || cooling || !query.trim()} onClick={() => void search()}>
          <SearchIcon /> ค้นหา
        </Button>
      </div>
      {searchMsg && <p className="text-sm text-destructive">{searchMsg}</p>}
      {places.length > 0 && (
        <ul className="max-h-48 divide-y overflow-y-auto rounded-lg border">
          {places.map((p, i) => (
            <li key={`${p.geo.lat},${p.geo.lng},${i}`}>
              <button
                type="button"
                className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted"
                onClick={() => {
                  setAccuracy(null);
                  pick(p.geo, 17);
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{p.name}</span>
                  {p.detail && <span className="block truncate text-xs text-muted-foreground">{p.detail}</span>}
                </span>
                {p.km !== null && <span className="shrink-0 text-sm text-muted-foreground">{fmtKm(p.km)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">ข้อมูลค้นหา © OpenStreetMap</p>

      <LeafletMap className="h-[260px] overflow-hidden rounded-lg border" center={start.center} zoom={start.zoom} onReady={onReady} touchPan={false} />
      <p className="text-xs text-muted-foreground">แตะแผนที่เพื่อวางหมุด หรือลากหมุดเพื่อย้าย</p>

      <div className="grid gap-2 sm:grid-cols-[auto_1fr]">
        <Button type="button" variant="outline" className="h-12 text-base" disabled={gpsBusy} onClick={locate}>
          <LocateFixedIcon /> {gpsBusy ? 'กำลังหาตำแหน่ง…' : 'ใช้ตำแหน่งตอนนี้'}
        </Button>
        <Input
          className={FIELD}
          value={paste}
          placeholder="วางพิกัดหรือลิงก์ Google Maps"
          aria-label="วางพิกัดหรือลิงก์"
          onChange={(e) => setPaste(e.target.value)}
          onBlur={applyPaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              applyPaste();
            }
          }}
        />
      </div>
      {gpsMsg && <p className="text-sm text-destructive">{gpsMsg}</p>}
      {pasteMsg && <p className="text-sm text-destructive">{pasteMsg}</p>}

      <div className="flex min-h-12 items-center justify-between gap-2 rounded-lg bg-muted px-3">
        <span className="font-mono text-sm">
          {value ? formatGeo(value) : 'ยังไม่มีพิกัด'}
          {value && accuracy !== null && <span className="ml-2 font-sans text-muted-foreground">±{accuracy} ม.</span>}
        </span>
        {value && (
          <Button
            type="button"
            variant="ghost"
            className="h-12 text-base"
            onClick={() => {
              setAccuracy(null);
              onChange(null);
            }}
          >
            ลบพิกัด
          </Button>
        )}
      </div>
    </div>
  );
}
