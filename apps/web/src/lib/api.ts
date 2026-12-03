// Cliente HTTP da API (mesma origem; o cookie de sessão vai sozinho).
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly issues?: { path: string; message: string }[]) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new ApiError(res.status, data?.error?.code ?? "ERROR", data?.error?.message ?? "Algo deu errado", data?.error?.issues);
    if (res.status === 401) window.dispatchEvent(new CustomEvent("app:unauthenticated"));
    if (err.code === "CONSENT_REQUIRED") window.dispatchEvent(new CustomEvent("app:consent-required"));
    throw err;
  }
  return data as T;
}

export const api = {
  get: <T>(p: string) => request<T>("GET", p),
  post: <T>(p: string, b?: unknown) => request<T>("POST", p, b ?? {}),
  put: <T>(p: string, b: unknown) => request<T>("PUT", p, b),
  patch: <T>(p: string, b: unknown) => request<T>("PATCH", p, b),
  del: <T = void>(p: string) => request<T>("DELETE", p),
};

export const errorMessage = (e: unknown): string =>
  e instanceof ApiError ? (e.issues?.length ? e.issues.map((i) => i.message).join(" · ") : e.message) : "Algo deu errado. Tente de novo.";
