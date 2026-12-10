// The Console against a real Canopy (P4-T10, spec 07 §7.4): sign in,
// APP-040 overview, APP-042 history CSV, APP-044 invite / list / remove,
// sign out. Needs `make canopy-dev` in ../tendrix and
//   CANOPY_URL=http://localhost:8080 npx playwright test console.live
// CANOPY_URL is the same variable vite.config.ts proxies /v1 to, so the
// console under test talks to Canopy exactly as `npm run dev` does.
// Canopy has no SMTP: verification links are read from canopy-api's log.
import { execFileSync } from "node:child_process";
import { expect, test, type APIRequestContext, type APIResponse } from "@playwright/test";

const canopy = process.env.CANOPY_URL;
const compose = process.env.CANOPY_COMPOSE_FILE ?? "../tendrix/infra/canopy/docker-compose.yml";
const password = "a long enough password";

test.skip(!canopy, "CANOPY_URL is unset: start `make canopy-dev` in ../tendrix and set CANOPY_URL=http://localhost:8080");

const links = () =>
  execFileSync("docker", ["compose", "-f", compose, "logs", "--no-color", "canopy-api"], { encoding: "utf8" })
    .match(/\/v1\/auth\/verify\?token=[A-Za-z0-9_-]+/g) ?? [];

// Auth is limited to ten attempts a minute per address (CLD-013): back off on 429.
async function authed(call: () => Promise<APIResponse>) {
  let res = await call();
  for (let i = 0; i < 3 && res.status() === 429; i++) {
    await new Promise((r) => setTimeout(r, 61_000));
    res = await call();
  }
  return res;
}

async function register(request: APIRequestContext, email: string) {
  const before = links().length;
  const res = await authed(() => request.post(`${canopy}/v1/auth/register`, { data: { email, password } }));
  expect(res.status()).toBe(202);
  // The log line carries only the link (not the address), so take the newest
  // one; registrations are sequential. Docker's log collection can lag the 202.
  await expect(async () => {
    const all = links();
    expect(all.length, `no new verification link in canopy-api's log for ${email}`).toBeGreaterThan(before);
  }).toPass({ timeout: 15_000 });
  const all = links();
  expect((await authed(() => request.get(`${canopy}${all[all.length - 1]}`))).ok()).toBe(true);
}

test("live Canopy: sign in, overview, history CSV, members, sign out", async ({ page, request }) => {
  test.setTimeout(240_000);
  const stamp = Date.now();
  const owner = `console-owner-${stamp}@example.test`;
  const guest = `console-guest-${stamp}@example.test`;
  await register(request, owner);
  await register(request, guest);

  const login = await authed(() => request.post(`${canopy}/v1/auth/login`, { data: { email: owner, password } }));
  const { access_token } = await login.json();
  const created = await request.post(`${canopy}/v1/sites`, {
    headers: { authorization: `Bearer ${access_token}` },
    data: { name: `Live site ${stamp}`, lat: 12.9, lon: 77.6, tz: "Asia/Kolkata", topology: "hub" },
  });
  expect(created.status()).toBe(201);
  const { id: siteId } = await created.json();

  await page.goto("/");
  await page.getByLabel("Email").fill(owner);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();

  await page.getByRole("button", { name: `Live site ${stamp}` }).click();
  await expect(page.getByRole("heading", { name: `Live site ${stamp}` })).toBeVisible();

  await page.getByRole("button", { name: "History" }).click();
  await page.getByRole("button", { name: "Load readings" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export readings CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`readings-${siteId}-sensor1-moisture.csv`);
  expect(Buffer.concat(await (await file.createReadStream()).toArray()).toString()).toBe("time,value,min,max,count\r\n");

  await page.getByRole("button", { name: "Members" }).click();
  await expect(page.getByRole("cell", { name: owner, exact: true })).toBeVisible();
  await page.getByLabel("Email").fill(guest);
  await page.getByLabel("Role").selectOption("guest");
  await page.getByRole("button", { name: "Invite" }).click();
  await expect(page.getByRole("cell", { name: guest, exact: true })).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(guest) })).toContainText("guest");

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: `Remove ${guest}` }).click();
  await expect(page.getByRole("cell", { name: guest, exact: true })).toHaveCount(0);
  await expect(page.getByRole("cell", { name: owner, exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});
