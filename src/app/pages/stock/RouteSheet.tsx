/**
 * "เส้นทางไปซื้อของ": this round's vendors in a short straight-line order from our shop, on a
 * Leaflet map, with a hand-off to Google Maps for real navigation.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import L from 'leaflet';
import { NavigationIcon, TriangleAlertIcon } from 'lucide-react';
import { planRoute, roundStops, type Geo, type Round, type RoundStop } from '@/domain';
import { Button } from '@/app/components/ui/button';
import { Checkbox } from '@/app/components/ui/checkbox';
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/app/components/ui/dialog';
import { Label } from '@/app/components/ui/label';
import { LeafletMap } from '@/app/components/map/LeafletMap';
import { homePin, numberPin } from '@/app/components/map/pins';
import { googleDirectionsUrl, MAX_WAYPOINTS } from '@/app/lib/geo';
import { SHEET_DIALOG } from '@/app/lib/utils';
import { fmtDate, fmtQty } from '../../lib/format';
import { useShop } from '../../state';

const RETURN_KEY = 'daldal.route.return';
const readReturn = () => {
  try {
    return localStorage.getItem(RETURN_KEY) !== '0';
  } catch {
    return true;
  }
};
const fmtKm = (km: number) => `${km.toFixed(1)} กม.`;

type Located = RoundStop & { vendorId: string; geo: Geo };
interface Trip {
  /** Where the trip starts: our shop, or (no home set) the first stop. */
  start: Geo;
  fromHome: boolean;
  returning: boolean;
  order: Located[];
  /** legsKm[i] arrives at order[i]; one extra leg back home when returning. */
  legsKm: number[];
  totalKm: number;
}

function planTrip(home: Geo | null, located: Located[], returnToStart: boolean): Trip | null {
  if (!located.length) return null;
  const byId = new Map(located.map((s) => [s.vendorId, s]));
  const pts = located.map((s) => ({ id: s.vendorId, geo: s.geo }));
  if (home) {
    const r = planRoute(home, pts, { returnToStart });
    return { start: home, fromHome: true, returning: returnToStart, order: r.order.map((id) => byId.get(id)!), legsKm: r.legsKm, totalKm: r.totalKm };
  }
  // No home: begin at the stop nearest the centre of all stops, then route the rest from there.
  const c = {
    lat: located.reduce((n, s) => n + s.geo.lat, 0) / located.length,
    lng: located.reduce((n, s) => n + s.geo.lng, 0) / located.length,
  };
  const first = byId.get(planRoute(c, pts, { returnToStart: false }).order[0])!;
  const rest = planRoute(first.geo, pts.filter((p) => p.id !== first.vendorId), { returnToStart: false });
  return {
    start: first.geo,
    fromHome: false,
    returning: false,
    order: [first, ...rest.order.map((id) => byId.get(id)!)],
    legsKm: [0, ...rest.legsKm],
    totalKm: rest.totalKm,
  };
}

function RouteMap({ trip }: { trip: Trip }) {
  const group = useRef<L.LayerGroup | null>(null);
  const map = useRef<L.Map | null>(null);
  const onReady = (m: L.Map) => {
    map.current = m;
    group.current = L.layerGroup().addTo(m);
  };
  // Child (map) effects run first, so the live map exists here, also after a StrictMode re-mount.
  useEffect(() => {
    const m = map.current;
    const g = group.current;
    if (!m || !g) return;
    g.clearLayers();
    const line: L.LatLngExpression[] = [];
    if (trip.fromHome) {
      L.marker([trip.start.lat, trip.start.lng], { icon: homePin(), title: 'ร้านเรา' }).addTo(g);
      line.push([trip.start.lat, trip.start.lng]);
    }
    trip.order.forEach((s, i) => {
      L.marker([s.geo.lat, s.geo.lng], { icon: numberPin(i + 1), title: s.name }).addTo(g);
      line.push([s.geo.lat, s.geo.lng]);
    });
    if (trip.returning) line.push([trip.start.lat, trip.start.lng]);
    if (line.length > 1) L.polyline(line, { color: '#a13c2c', weight: 3, opacity: 0.8, dashArray: '6 6' }).addTo(g);
    m.fitBounds(L.latLngBounds(line), { padding: [24, 24], maxZoom: 16 });
  }, [trip]);
  return (
    <LeafletMap
      className="h-[40vh] min-h-56 overflow-hidden rounded-lg border"
      center={trip.start}
      zoom={12}
      onReady={onReady}
      touchPan={false}
    />
  );
}

function Items({ stop }: { stop: RoundStop }) {
  return (
    <ul className="text-sm text-muted-foreground">
      {stop.items.map((i) => (
        <li key={i.productId}>{i.name} · {fmtQty(i.qty, i.unit)}</li>
      ))}
    </ul>
  );
}

export function RouteSheet({ round, open, onOpenChange }: { round: Round; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { state, shopId } = useShop();
  const [returnHome, setReturnHome] = useState(readReturn);
  const setReturn = (v: boolean) => {
    setReturnHome(v);
    try {
      localStorage.setItem(RETURN_KEY, v ? '1' : '0');
    } catch {
      /* private mode: keep it for this visit only */
    }
  };

  const stops = useMemo(() => roundStops(state, round), [state, round]);
  const located = useMemo(() => stops.filter((s): s is Located => !!s.vendorId && !!s.geo), [stops]);
  const missing = stops.filter((s) => s.vendorId && !s.geo);
  const unassigned = stops.find((s) => !s.vendorId);
  const trip = useMemo(() => planTrip(state.home, located, returnHome), [state.home, located, returnHome]);
  const nav = useMemo(() => {
    if (!trip || (!trip.fromHome && trip.order.length < 2)) return null;
    const pts = (trip.fromHome ? trip.order : trip.order.slice(1)).map((s) => s.geo);
    return googleDirectionsUrl(trip.start, pts, { returnToStart: trip.returning });
  }, [trip]);
  const settings = `/s/${shopId}/settings?tab=vendors`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={SHEET_DIALOG}>
        <DialogHeader className="border-b px-4 pt-4 pb-3 pr-12 sm:px-6">
          <DialogTitle>เส้นทางไปซื้อของ · {fmtDate(round.date)}</DialogTitle>
          <DialogDescription>ลำดับร้านแนะนำจากระยะเส้นตรง โดยประมาณ</DialogDescription>
        </DialogHeader>
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
          {stops.length === 0 && <p className="text-sm text-muted-foreground">ยังไม่มีรายการในแผนซื้อ</p>}

          {stops.length > 0 && !state.home && (
            <p className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
              <span>
                ยังไม่ได้ตั้งตำแหน่งร้านเรา จึงเริ่มจากร้านที่อยู่กลางที่สุด{' '}
                <Link className="font-medium underline" to={settings}>ตั้งตำแหน่งร้านเรา</Link>
              </span>
            </p>
          )}

          {trip ? (
            <>
              <RouteMap trip={trip} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  รวม ~{trip.totalKm.toFixed(1)} กม. <span className="font-normal text-muted-foreground">(ระยะเส้นตรง โดยประมาณ)</span>
                </p>
                {state.home && (
                  <Label className="flex min-h-12 items-center gap-2 text-base">
                    <Checkbox checked={returnHome} onCheckedChange={(v) => setReturn(v === true)} className="size-5" />
                    กลับร้าน
                  </Label>
                )}
              </div>
              <ol className="space-y-3">
                {trip.order.map((s, i) => (
                  <li key={s.vendorId} className="flex gap-3">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary font-bold">{i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="font-medium">{s.name}</h3>
                        {(trip.fromHome || i > 0) && <span className="shrink-0 text-sm text-muted-foreground">{fmtKm(trip.legsKm[i])}</span>}
                      </div>
                      <Items stop={s} />
                    </div>
                  </li>
                ))}
                {trip.returning && (
                  <li className="flex gap-3 text-sm text-muted-foreground">
                    <span className="flex size-8 shrink-0 items-center justify-center">🏠</span>
                    <span className="flex-1">กลับร้าน</span>
                    <span>{fmtKm(trip.legsKm[trip.order.length])}</span>
                  </li>
                )}
              </ol>
            </>
          ) : (
            stops.length > 0 && (
              <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">ยังไม่มีร้านในรอบนี้ที่มีพิกัด จึงยังจัดเส้นทางไม่ได้</p>
            )
          )}

          {missing.length > 0 && (
            <section className="space-y-2">
              <h3 className="font-medium">ยังไม่มีพิกัด</h3>
              {missing.map((s) => (
                <div key={s.vendorId} className="rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{s.name}</span>
                    <Button asChild variant="outline" className="h-12 text-base">
                      <Link to={`${settings}&vendor=${encodeURIComponent(s.vendorId!)}`}>ตั้งพิกัด</Link>
                    </Button>
                  </div>
                  <Items stop={s} />
                </div>
              ))}
            </section>
          )}

          {unassigned && (
            <section className="space-y-1">
              <h3 className="font-medium">ยังไม่ระบุร้าน: {unassigned.items.length} สินค้า</h3>
              <Items stop={unassigned} />
            </section>
          )}
        </div>
        {nav && (
          <div className="space-y-2 border-t bg-popover px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
            {nav.dropped > 0 && (
              <p className="text-sm text-warning">
                Google Maps แสดงได้ {MAX_WAYPOINTS} จุด อีก {nav.dropped} ร้านต้องเปิดต่อเอง
              </p>
            )}
            <Button asChild className="h-12 w-full text-base">
              <a href={nav.url} target="_blank" rel="noopener noreferrer">
                <NavigationIcon /> นำทางใน Google Maps
              </a>
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
