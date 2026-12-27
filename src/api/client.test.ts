// Spec 07 §7.4 (auth, problem details) and CLD-011 (rotating refresh tokens),
// as the Console consumes them.
import { ApiError, createClient } from "./client";

type Call = { url: string; method: string; auth: string | null; body: unknown };

function session(n: number) {
  return {
    access_token: `access-${n}`,
    expires_in: 900,
    refresh_token: `refresh-${n}`,
    token_type: "Bearer",
    email_verified: true,
  };
}

const json = (status: number, body: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

/** A fake Canopy: access tokens listed in `valid` are accepted. */
function fakeCanopy() {
  const calls: Call[] = [];
  const valid = new Set<string>();
  let issued = 0;
  const live = new Set<string>();
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, method: init?.method ?? "GET", auth: headers.get("authorization"), body });
    const issue = () => {
      const s = session(++issued);
      valid.add(`Bearer ${s.access_token}`);
      live.add(s.refresh_token);
      return json(200, s);
    };
    if (url.endsWith("/v1/auth/login")) {
      if (body.password !== "right") {
        return json(401, {
          type: "urn:tendrix:canopy:invalid-credentials",
          title: "Those credentials are not valid",
          status: 401,
        });
      }
      return issue();
    }
    if (url.endsWith("/v1/auth/refresh")) {
      // A replayed token revokes the family (CLD-011), so a second use fails.
      if (!live.delete(body.refresh_token)) return json(401, { title: "nope", status: 401 });
      return issue();
    }
    if (url.endsWith("/v1/auth/logout")) {
      live.delete(body.refresh_token);
      return new Response(null, { status: 204 });
    }
    if (!valid.has(headers.get("authorization") ?? "")) return json(401, { title: "expired", status: 401 });
    if (url.endsWith("/members") && (init?.method ?? "GET") === "GET") return json(200, []);
    if (url.includes("/members/")) return new Response(null, { status: 204 });
    if (url.endsWith("/members")) {
      if (body.email === "owner-only@x.y") {
        return json(403, { title: "Only the site's owner can do that", status: 403 });
      }
      return new Response(null, { status: 201 });
    }
    return json(200, [{ id: "s1", name: "Home" }]);
  });
  return { fetch, calls, valid, live };
}

describe("auth against /v1/auth/*", () => {
  it("logs in and sends the access token as a bearer token", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    expect(api.signedIn()).toBe(true);
    await api.sites();
    expect(canopy.calls.at(-1)).toMatchObject({ url: "/v1/sites", auth: "Bearer access-1" });
  });

  it("surfaces a failed login as the problem's title (RFC 9457)", async () => {
    const api = createClient({ baseUrl: "", fetch: fakeCanopy().fetch });
    const err = await api.login("a@b.c", "wrong").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
    expect((err as ApiError).message).toBe("Those credentials are not valid");
    expect(api.signedIn()).toBe(false);
  });

  it("refreshes on 401, retries, and keeps the rotated refresh token (CLD-011)", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    canopy.valid.clear(); // access-1 expires

    await expect(api.sites()).resolves.toEqual([{ id: "s1", name: "Home" }]);
    const refresh = canopy.calls.filter((c) => c.url.endsWith("/auth/refresh"));
    expect(refresh).toEqual([expect.objectContaining({ body: { refresh_token: "refresh-1" } })]);
    expect(canopy.calls.at(-1)?.auth).toBe("Bearer access-2");

    canopy.valid.clear(); // access-2 expires; the *rotated* token must be used
    await api.sites();
    expect(canopy.calls.filter((c) => c.url.endsWith("/auth/refresh")).at(-1)?.body).toEqual({
      refresh_token: "refresh-2",
    });
  });

  it("refreshes once for concurrent 401s — presenting a token twice would revoke the session", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    canopy.valid.clear();

    await Promise.all([api.sites(), api.sites(), api.sites()]);
    expect(canopy.calls.filter((c) => c.url.endsWith("/auth/refresh"))).toHaveLength(1);
    expect(api.signedIn()).toBe(true);
  });

  it("signs out when the refresh is refused", async () => {
    const canopy = fakeCanopy();
    const onSignedOut = vi.fn();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch, onSignedOut });
    await api.login("a@b.c", "right");
    canopy.valid.clear();
    canopy.live.clear(); // the family was revoked elsewhere

    await expect(api.sites()).rejects.toMatchObject({ status: 401 });
    expect(api.signedIn()).toBe(false);
    expect(onSignedOut).toHaveBeenCalledOnce();
  });

  it("logs out by spending the refresh token, and forgets the session", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    await api.logout();
    expect(canopy.calls.at(-1)).toMatchObject({
      url: "/v1/auth/logout",
      method: "POST",
      body: { refresh_token: "refresh-1" },
    });
    expect(api.signedIn()).toBe(false);
    expect(canopy.live.has("refresh-1")).toBe(false);
  });

  it("forgets the session locally even if logout cannot reach Canopy", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    canopy.fetch.mockRejectedValueOnce(new TypeError("offline"));
    await api.logout();
    expect(api.signedIn()).toBe(false);
  });

  it("never writes tokens to web storage (stolen-device threat, spec 09)", async () => {
    localStorage.clear();
    sessionStorage.clear();
    const api = createClient({ baseUrl: "", fetch: fakeCanopy().fetch });
    await api.login("a@b.c", "right");
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(document.cookie).toBe("");
  });
});

describe("history queries (spec 07 §7.4)", () => {
  it("passes sensor, kind, window and resolution to /readings", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "https://canopy.example", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    await api.readings("s 1", { sensor: 3, kind: 1, from: 100, to: 200, res: "hour" });
    const url = new URL(canopy.calls.at(-1)!.url);
    expect(url.pathname).toBe("/v1/sites/s%201/readings");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      sensor: "3",
      kind: "1",
      from: "100",
      to: "200",
      res: "hour",
    });
  });

  it("omits an unset event kind filter", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "https://canopy.example", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    await api.events("s1", { from: 100, to: 200 });
    const url = new URL(canopy.calls.at(-1)!.url);
    expect(Object.fromEntries(url.searchParams)).toEqual({ from: "100", to: "200" });
  });
});

describe("members (APP-044, spec 07 §7.4)", () => {
  it("invites by POSTing email, role and expiry to /members with the bearer token", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "https://canopy.example", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    await expect(api.invite("s 1", { email: "g@x.y", role: "guest", expires_at: 1_900_000_000 })).resolves.toBeUndefined();
    const call = canopy.calls.at(-1)!;
    expect(new URL(call.url).pathname).toBe("/v1/sites/s%201/members");
    expect(call).toMatchObject({
      method: "POST",
      auth: "Bearer access-1",
      body: { email: "g@x.y", role: "guest", expires_at: 1_900_000_000 },
    });
  });

  it("leaves expiry out when there is none", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    await api.invite("s1", { email: "m@x.y", role: "member" });
    expect(canopy.calls.at(-1)!.body).toEqual({ email: "m@x.y", role: "member" });
  });

  it("refreshes on 401 and retries the invite once", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    canopy.valid.clear();
    await api.invite("s1", { email: "m@x.y", role: "member" });
    const posts = canopy.calls.filter((c) => c.url.endsWith("/members"));
    expect(posts.map((c) => c.auth)).toEqual(["Bearer access-1", "Bearer access-2"]);
  });

  it("lists members with a GET to /members", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    await api.members("s1");
    expect(canopy.calls.at(-1)).toMatchObject({ method: "GET", url: "/v1/sites/s1/members" });
  });

  it("removes a member with a DELETE to /members/{account}", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    await expect(api.removeMember("s1", "a/1")).resolves.toBeUndefined();
    expect(canopy.calls.at(-1)).toMatchObject({ method: "DELETE", url: "/v1/sites/s1/members/a%2F1" });
  });

  it("surfaces a refusal as an ApiError with its status", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    await expect(api.invite("s1", { email: "owner-only@x.y", role: "member" })).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe("zones (APP-041, spec 07 §7.4)", () => {
  it("changes a zone with a PATCH of only the given fields", async () => {
    const canopy = fakeCanopy();
    const api = createClient({ baseUrl: "", fetch: canopy.fetch });
    await api.login("a@b.c", "right");
    await api.updateZone("s1", 2, { mode: "ask" });
    expect(canopy.calls.at(-1)).toMatchObject({ method: "PATCH", url: "/v1/sites/s1/zones/2", body: { mode: "ask" } });
  });
});
