export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** API origin for split hosting. Empty = same-origin (Vite proxy or reverse proxy). */
const API_ORIGIN = String(import.meta.env.VITE_API_BASE_URL || "")
  .trim()
  .replace(/\/$/, "");

/** Build a full path or absolute URL under /api/v1… */
export function apiUrl(path: string): string {
  const suffix = path.startsWith("/api/")
    ? path
    : `/api/v1${path.startsWith("/") ? path : `/${path}`}`;
  return API_ORIGIN ? `${API_ORIGIN}${suffix}` : suffix;
}

let refreshInFlight: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch(apiUrl("/auth/refresh"), { method: "POST", credentials: "include" })
      .then((r) => r.ok)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const send = () =>
    fetch(apiUrl(path), {
      ...init,
      credentials: "include",
      headers,
    });
  let res: Response;
  try {
    res = await send();
  } catch {
    throw new ApiError("Can't reach the API. Check that the backend is running.", 0);
  }
  if (res.status === 401 && !path.startsWith("/auth/")) {
    const ok = await tryRefresh();
    if (ok) {
      try {
        res = await send();
      } catch {
        throw new ApiError("Can't reach the API. Check that the backend is running.", 0);
      }
    } else {
      if (window.location.pathname !== "/login") window.location.href = "/login";
      throw new ApiError("Please sign in.", 401);
    }
  }
  if (!res.ok) {
    let detail = res.statusText || `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") detail = body.detail;
      else if (Array.isArray(body?.detail)) detail = body.detail.map((d: { msg?: string }) => d.msg || String(d)).join("; ");
      else if (body?.detail != null) detail = String(body.detail);
    } catch {
      /* ignore non-JSON error bodies */
    }
    throw new ApiError(detail, res.status);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export type Kpi = {
  value: number;
  previous?: number | null;
  change_pct?: number | null;
  direction?: string;
};

export type User = {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  role: string;
  theme: string;
  org_id: string;
};
