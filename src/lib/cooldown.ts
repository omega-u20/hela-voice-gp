import { useEffect, useState } from 'react';

const STORAGE_KEY = 'helavoice_cooldown_until';
const COOLDOWN_EVENT = 'helavoice-cooldown-updated';

function readStoredCooldownUntil(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = Number(window.localStorage.getItem(STORAGE_KEY) || '0');
    return Number.isFinite(raw) && raw > Date.now() ? raw : 0;
  } catch {
    return 0;
  }
}

export function setGlobalCooldownUntil(untilMs: number): void {
  if (typeof window === 'undefined') return;
  try {
    if (untilMs > Date.now()) {
      window.localStorage.setItem(STORAGE_KEY, String(untilMs));
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction
  }
  window.dispatchEvent(new CustomEvent(COOLDOWN_EVENT, { detail: untilMs }));
}

export function syncCooldownFromResponse(
  res: Response,
  data?: { retryAfterSec?: number; cooldownUntil?: number }
): void {
  const headerUntil = Number(res.headers.get('x-cooldown-until') || '0');
  const headerCooldownSec = Number(res.headers.get('x-cooldown-seconds') || '0');
  const retryAfterHeader = Number(res.headers.get('retry-after') || '0');

  if (Number.isFinite(headerUntil) && headerUntil > Date.now()) {
    setGlobalCooldownUntil(headerUntil);
    return;
  }

  if (data && typeof data.cooldownUntil === 'number' && data.cooldownUntil > Date.now()) {
    setGlobalCooldownUntil(data.cooldownUntil);
    return;
  }

  if (res.ok && Number.isFinite(headerCooldownSec) && headerCooldownSec > 0) {
    setGlobalCooldownUntil(Date.now() + headerCooldownSec * 1000);
    return;
  }

  if (res.status === 429) {
    const waitSec =
      (data && typeof data.retryAfterSec === 'number' && data.retryAfterSec > 0
        ? data.retryAfterSec
        : retryAfterHeader > 0
          ? retryAfterHeader
          : 300);
    setGlobalCooldownUntil(Date.now() + waitSec * 1000);
  }
}

export function formatCooldownClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

let didInitialServerSync = false;

export function useRequestCooldown(): {
  cooldownRemainingSec: number;
  cooldownLabel: string;
} {
  const [cooldownUntil, setCooldownUntil] = useState<number>(() =>
    readStoredCooldownUntil()
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const onUpdate = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail;
      setCooldownUntil(
        typeof detail === 'number' && detail > Date.now()
          ? detail
          : readStoredCooldownUntil()
      );
      setNowMs(Date.now());
    };

    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) {
        setCooldownUntil(readStoredCooldownUntil());
        setNowMs(Date.now());
      }
    };

    window.addEventListener(COOLDOWN_EVENT, onUpdate);
    window.addEventListener('storage', onStorage);

    if (!didInitialServerSync) {
      didInitialServerSync = true;
      fetch('/api/cooldown')
        .then((r) => (r.ok ? r.json() : null))
        .then((payload) => {
          if (
            payload &&
            typeof payload.cooldownUntil === 'number' &&
            payload.cooldownUntil > Date.now()
          ) {
            setGlobalCooldownUntil(payload.cooldownUntil);
          } else if (payload && payload.remainingCooldownSec === 0) {
            setGlobalCooldownUntil(0);
          }
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener(COOLDOWN_EVENT, onUpdate);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) {
      return;
    }
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (cooldownUntil <= current) {
        setGlobalCooldownUntil(0);
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  const remainingSec =
    cooldownUntil > nowMs ? Math.ceil((cooldownUntil - nowMs) / 1000) : 0;

  return {
    cooldownRemainingSec: remainingSec,
    cooldownLabel: formatCooldownClock(remainingSec),
  };
}
