import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { toast as sonner } from 'sonner';
import type { ShopState } from '@/domain';
import type { ActionPayload, ActionType } from '@/server/actions';
import { ApiError, type MemberInfo, type Membership, type StateView } from './lib/api';
import { Toaster } from './components/ui/sonner';
import { cloudConfigured, loadBackend, type Backend } from './lib/backend';

// ── Backend (cloud | demo) ───────────────────────────────────────────
type Mode = 'cloud' | 'demo';
const MODE_KEY = 'daldal-v2-mode';
interface BackendCtx {
  backend: Backend;
  mode: Mode;
  setMode(m: Mode): void;
}
const BackendContext = createContext<BackendCtx | null>(null);

export function BackendProvider({ children }: { children: ReactNode }) {
  const initial =
    (localStorage.getItem(MODE_KEY) as Mode | null) ?? (cloudConfigured ? 'cloud' : 'demo');
  const [mode, setModeState] = useState<Mode>(cloudConfigured ? initial : 'demo');
  const [backend, setBackend] = useState<Backend | null>(null);
  useEffect(() => {
    let alive = true;
    setBackend(null);
    void loadBackend(mode).then((b) => alive && setBackend(b));
    return () => {
      alive = false;
    };
  }, [mode]);
  const qc = useQueryClient();
  const setMode = useCallback(
    (m: Mode) => {
      localStorage.setItem(MODE_KEY, m);
      qc.clear();
      setModeState(m);
    },
    [qc],
  );
  if (!backend)
    return (
      <main className="p-8 text-center text-muted-foreground">กำลังเริ่มระบบ…</main>
    );
  return (
    <BackendContext.Provider value={{ backend, mode, setMode }}>{children}</BackendContext.Provider>
  );
}

export function useBackend() {
  const ctx = useContext(BackendContext);
  if (!ctx) throw new Error('BackendProvider missing');
  const identity = useSyncExternalStore(
    ctx.backend.subscribe,
    ctx.backend.identity,
    ctx.backend.identity,
  );
  return { ...ctx, api: ctx.backend.api, identity };
}

export function useMemberships() {
  const { api, identity } = useBackend();
  return useQuery({
    queryKey: ['me', identity?.userId],
    queryFn: () => api.me(),
    enabled: !!identity,
  });
}

// ── Toasts ───────────────────────────────────────────────────────────
type ToastTone = 'success' | 'warning' | 'error';
const ToastContext = createContext<(message: string, tone?: ToastTone) => void>(() => {});
export const useToast = () => useContext(ToastContext);

/** Thin wrapper over sonner so pages keep calling useToast()(message, tone). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const push = useCallback((message: string, tone: ToastTone = 'success') => {
    if (tone === 'error') sonner.error(message);
    else if (tone === 'warning') sonner.warning(message);
    else sonner.success(message);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      {/* bottom-right like the prototype; offsets keep toasts clear of the sticky action bar and the mobile bottom nav */}
      <Toaster position="bottom-right" offset={{ bottom: 96, right: 24 }} mobileOffset={{ bottom: 141 }} />
    </ToastContext.Provider>
  );
}

// ── Shop ─────────────────────────────────────────────────────────────
interface ShopCtx {
  shopId: string;
  me: Membership;
  view: StateView;
  state: ShopState;
  members: MemberInfo[];
}
const ShopContext = createContext<ShopCtx | null>(null);

export const stateKey = (shopId: string, userId: string) => ['state', shopId, userId] as const;

export function useShopQueries(shopId: string) {
  const { api, identity } = useBackend();
  const userId = identity?.userId ?? '';
  const view = useQuery({
    queryKey: stateKey(shopId, userId),
    enabled: !!userId,
    queryFn: () => api.state(shopId),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
  const members = useQuery({
    queryKey: ['members', shopId, userId],
    queryFn: () => api.members(shopId),
    enabled: !!userId,
  });
  return { view, members };
}

export function ShopProvider({
  shopId,
  me,
  view,
  members,
  children,
}: {
  shopId: string;
  me: Membership;
  view: StateView;
  members: MemberInfo[];
  children: ReactNode;
}) {
  const value = useMemo<ShopCtx>(
    () => ({ shopId, me, view, state: view.state, members }),
    [shopId, me, view, members],
  );
  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop() {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error('ShopProvider missing');
  return ctx;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Run a domain action through the API.
 * - one idempotency key per invocation; network failures retry with the same key
 * - 409: someone else changed the shop — reload and tell the user to retry
 * - 422/400: show the (Thai) rule message in the form
 */
export function useAction() {
  const { api } = useBackend();
  const { shopId, view, me } = useShop();
  const qc = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Serialise runs so rapid clicks queue up instead of racing on a stale revision (false 409).
  const inflight = useRef(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const runNow = useCallback(
    async <T extends ActionType>(
      type: T,
      payload: ActionPayload<T>,
      success?: string,
    ): Promise<boolean> => {
      setError(null);
      const key = crypto.randomUUID();
      try {
        let attempt = 0;
        for (;;) {
          try {
            // latest known revision (a previous action in the same handler may have advanced it)
            const base =
              qc.getQueryData<StateView>(stateKey(shopId, me.userId))?.revision ?? view.revision;
            const next = await api.action(shopId, type, payload, base, key);
            qc.setQueryData(stateKey(shopId, me.userId), next);
            if (success) toast(success);
            return true;
          } catch (e) {
            if (e instanceof TypeError && attempt++ < 2) {
              await sleep(600 * attempt);
              continue;
            }
            throw e;
          }
        }
      } catch (e) {
        if (e instanceof ApiError && e.isConflict) {
          toast(
            'ข้อมูลเปลี่ยนจากผู้ใช้อื่นแล้ว โหลดข้อมูลล่าสุดให้แล้ว กรุณาตรวจและทำรายการอีกครั้ง',
            'warning',
          );
          await qc.invalidateQueries({ queryKey: stateKey(shopId, me.userId) });
          setError('ข้อมูลเปลี่ยนแล้ว กรุณาตรวจข้อมูลล่าสุดแล้วกดอีกครั้ง');
        } else if (e instanceof ApiError) setError(e.message);
        else setError('เชื่อมต่อระบบไม่ได้ กรุณาตรวจอินเทอร์เน็ตแล้วลองใหม่');
        return false;
      }
    },
    [api, shopId, view.revision, me.userId, qc, toast],
  );
  const run = useCallback(
    <T extends ActionType>(type: T, payload: ActionPayload<T>, success?: string): Promise<boolean> => {
      inflight.current++;
      setPending(true);
      const next = chain.current.then(() => runNow(type, payload, success)).finally(() => {
        if (--inflight.current === 0) setPending(false);
      });
      chain.current = next.catch(() => undefined);
      return next;
    },
    [runNow],
  );
  return { run, pending, error, setError };
}
