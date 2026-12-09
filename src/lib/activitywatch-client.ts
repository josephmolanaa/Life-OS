import type { ActivityWatchItem } from '@/lib/activitywatch-types';

export interface ActivityWatchDataResponse {
  items?: ActivityWatchItem[];
  status?: string;
  hostname?: string;
  timelineData?: Array<Record<string, number | string>>;
}

type DesktopActivityBridge = {
  status: () => Promise<{ allowed: boolean }>;
  data: (date: string, range: string) => Promise<ActivityWatchDataResponse>;
};

const CACHE_TTL_MS = 15_000;
const responseCache = new Map<string, { ts: number; data: ActivityWatchDataResponse }>();
const inflightRequests = new Map<string, Promise<ActivityWatchDataResponse>>();
let desktopStatusCache: { ts: number; allowed: boolean } | null = null;

// Serialize desktop IPC calls so concurrent callers (Dashboard + HuntCard)
// never trip electron/main.cjs's single global activityEpoch guard.
let desktopQueue: Promise<unknown> = Promise.resolve();

function getDesktopBridge(): DesktopActivityBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { lifeOsActivity?: DesktopActivityBridge }).lifeOsActivity;
}

export class ActivityPermissionError extends Error {
  constructor(message = 'ActivityWatch desktop permission required') {
    super(message);
    this.name = 'ActivityPermissionError';
  }
}

export async function fetchActivityDataClient(
  date: string,
  range: '4h' | '1d' | '1w' | '1m' = '1d',
  signal?: AbortSignal,
): Promise<ActivityWatchDataResponse> {
  const key = `${date}:${range}`;
  const now = Date.now();
  const cached = responseCache.get(key);
  if (cached && now - cached.ts < CACHE_TTL_MS) {
    return cached.data;
  }

  const inflight = inflightRequests.get(key);
  if (inflight) {
    return inflight;
  }

  const bridge = getDesktopBridge();
  const promise = (async (): Promise<ActivityWatchDataResponse> => {
    if (bridge) {
      const task = desktopQueue.catch(() => undefined).then(async () => {
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        const ts = Date.now();
        if (!desktopStatusCache || ts - desktopStatusCache.ts >= CACHE_TTL_MS) {
          const perm = await bridge.status();
          desktopStatusCache = { ts: Date.now(), allowed: Boolean(perm?.allowed) };
        }
        if (!desktopStatusCache.allowed) throw new ActivityPermissionError();
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        try {
          const res = await bridge.data(date, range);
          responseCache.set(key, { ts: Date.now(), data: res });
          return res;
        } catch (err) {
          desktopStatusCache = null;
          throw err;
        }
      });
      desktopQueue = task.catch(() => undefined);
      return task;
    }

    const response = await fetch(
      `/api/activitywatch-data?date=${encodeURIComponent(date)}&range=${encodeURIComponent(range)}`,
      { cache: 'no-store', signal },
    );
    if (!response.ok) {
      if (response.status === 403) throw new ActivityPermissionError();
      throw new Error(`Request failed: ${response.status}`);
    }
    const json = (await response.json()) as ActivityWatchDataResponse;
    responseCache.set(key, { ts: Date.now(), data: json });
    return json;
  })();

  inflightRequests.set(key, promise);
  try {
    return await promise;
  } finally {
    inflightRequests.delete(key);
  }
}
