// Canopy's REST API (spec 07 §7.4) for the Console.
//
// Tokens live in this closure and nowhere else: not localStorage, not
// sessionStorage, not a cookie. Anything script-readable that outlives the tab
// is a refresh token (30 days, CLD-011) waiting for an XSS or a shared
// computer. The cost is that a reload signs you out.
import type {
  Event, EventsQuery, Invite, Member, Point, Profile, ReadingsQuery, Session, Site, ZonePatch,
} from "./types";

/** An RFC 9457 problem, or a failure that did not come with one. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly title: string,
    readonly detail?: string,
  ) {
    super(title);
  }
}

export type Api = {
  signedIn(): boolean;
  login(email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  sites(): Promise<Site[]>;
  site(id: string): Promise<Site>;
  readings(siteId: string, q: ReadingsQuery): Promise<Point[]>;
  events(siteId: string, q: EventsQuery): Promise<Event[]>;
  almanac(): Promise<Profile[]>;
  /** The Almanac as the site's hub has it, the site's own profiles included. */
  profiles(siteId: string): Promise<Profile[]>;
  /** Owner only. Canopy also sends the profile to the hub (APP-043). */
  saveProfile(siteId: string, profile: Profile): Promise<void>;
  /** Owner only. Canopy also sends the zone to the hub (HUB-023). */
  updateZone(siteId: string, zoneId: number, patch: ZonePatch): Promise<void>;
  /** Owner only. Resolves the same whether or not the address has an account (CLD-015). */
  invite(siteId: string, invite: Invite): Promise<void>;
  /** Owner only: the list carries addresses. */
  members(siteId: string): Promise<Member[]>;
  /** Owner only. Canopy answers 409 rather than remove the last owner. */
  removeMember(siteId: string, accountId: string): Promise<void>;
};

type Options = {
  baseUrl: string;
  fetch?: typeof fetch;
  /** Called when the session ends without the user asking (refresh refused). */
  onSignedOut?: () => void;
};

export function createClient({ baseUrl, fetch: f = fetch.bind(globalThis), onSignedOut }: Options): Api {
  let session: Session | null = null;
  // One refresh at a time: a refresh token presented twice is a replay, and
  // Canopy revokes the whole session family for it (CLD-011).
  let refreshing: Promise<boolean> | null = null;

  async function send(method: string, path: string, body?: unknown, token?: string): Promise<Response> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (token) headers.authorization = `Bearer ${token}`;
    return f(baseUrl + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  }

  async function fail(res: Response): Promise<never> {
    const p = await res.json().catch(() => ({}));
    throw new ApiError(res.status, p.title ?? res.statusText ?? `HTTP ${res.status}`, p.detail);
  }

  async function auth(path: string, body: unknown): Promise<void> {
    const res = await send("POST", path, body);
    if (!res.ok) await fail(res);
    session = (await res.json()) as Session;
  }

  function refresh(): Promise<boolean> {
    if (!refreshing) {
      const token = session?.refresh_token;
      refreshing = (async () => {
        if (!token) return false;
        try {
          await auth("/v1/auth/refresh", { refresh_token: token });
          return true;
        } catch {
          session = null;
          onSignedOut?.();
          return false;
        }
      })().finally(() => {
        refreshing = null;
      });
    }
    return refreshing;
  }

  async function call(method: string, path: string, body?: unknown): Promise<Response> {
    const used = session?.access_token;
    let res = await send(method, path, body, used);
    if (res.status === 401) {
      // Another request may already have rotated the session.
      const renewed = session && session.access_token !== used ? true : await refresh();
      if (renewed) res = await send(method, path, body, session?.access_token);
    }
    if (!res.ok) await fail(res);
    return res;
  }

  const get = async <T,>(path: string): Promise<T> => (await (await call("GET", path)).json()) as T;

  const query = (q: Record<string, string | number | undefined>) =>
    new URLSearchParams(
      Object.entries(q).flatMap(([k, v]) => (v === undefined || v === "" ? [] : [[k, String(v)]])),
    ).toString();
  const site = (id: string) => `/v1/sites/${encodeURIComponent(id)}`;

  return {
    signedIn: () => session !== null,
    login: (email, password) => auth("/v1/auth/login", { email, password }),
    async logout() {
      const token = session?.refresh_token;
      session = null;
      // Canopy always answers 204; a network failure still leaves this tab signed out.
      if (token) await send("POST", "/v1/auth/logout", { refresh_token: token }).catch(() => {});
    },
    sites: () => get("/v1/sites"),
    site: (id) => get(site(id)),
    readings: (id, q) => get(`${site(id)}/readings?${query(q)}`),
    events: (id, q) => get(`${site(id)}/events?${query(q)}`),
    almanac: () => get("/v1/almanac"),
    profiles: (id) => get(`${site(id)}/profiles`),
    async saveProfile(id, profile) {
      await call("POST", `${site(id)}/profiles`, profile);
    },
    async updateZone(id, zone, patch) {
      await call("PATCH", `${site(id)}/zones/${zone}`, patch);
    },
    async invite(id, invite) {
      await call("POST", `${site(id)}/members`, invite);
    },
    members: (id) => get(`${site(id)}/members`),
    async removeMember(id, account) {
      await call("DELETE", `${site(id)}/members/${encodeURIComponent(account)}`);
    },
  };
}
