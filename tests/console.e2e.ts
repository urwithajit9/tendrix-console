// The Console in a real browser against a mocked Canopy (spec 07 §7.4):
// sign in, APP-040 overview, APP-041 zone editor with the real Seed rules,
// APP-043 plant profiles,
// APP-042 history with CSV export, APP-044 invite, sign out.
import { expect, test } from "@playwright/test";

const session = { access_token: "a1", expires_in: 900, refresh_token: "r1", token_type: "Bearer", email_verified: true };
const site = {
  id: "s1", name: "Main office", lat: 0, lon: 0, utc_offset_s: 19800, hold_until: null, away: false,
  zones: [{
    id: 1, name: "Dry", profile_key: "succulent", valve: 1, mode: "ask", outdoor: false, windows: [],
    pulse_s: 30, soak_s: 600, max_daily_s: 120, stale_after_s: 3600, rain_skip_mm: 0, heat_boost_at_c: 35,
    heat_boost_pct: 0, fallback: false,
    state: { moisture_pct: 18.5, moisture_at: 1, moisture_stale: false, watering_now: false, in_cycle: false,
      approved: false, watered_today_s: 0, last_watering_end: null },
  }],
  devices: [{ id: "stem-1", name: "Stem", kind: "stem", fw_version: "0.1.0", last_seen: 1, online: true }],
  safety: { locked_out: { kind: "leak", sensor: 4 }, supply_on: false, open_valves: [], wet_sensors: [4], faulted_valves: [], at: 1 },
};

// `thirsty` is not in the Almanac wasm/ was built with: a plant that Canopy
// offers has to work in the editor all the same.
const almanac = [["succulent", "Succulents & cacti", 8, 20], ["thirsty", "Thirsty plant", 40, 55]].map(
  ([key, name, moisture_low, moisture_high]) => ({
    key, name, moisture_low, moisture_high, temp_min_c: 5, temp_max_c: 38, humidity_min: 20, humidity_max: 50,
  }),
);

test("sign in, overview, zone preview and save, plant profile, history CSV, invite, sign out", async ({ page }) => {
  const logouts: unknown[] = [];
  const invites: unknown[] = [];
  const patches: unknown[] = [];
  const profiles: unknown[] = [];
  await page.route("**/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const auth = route.request().headers()["authorization"];
    const json = (body: unknown) => route.fulfill({ json: body });
    if (url.pathname === "/v1/auth/login") return json(session);
    if (url.pathname === "/v1/auth/logout") {
      logouts.push(route.request().postDataJSON());
      return route.fulfill({ status: 204 });
    }
    if (auth !== "Bearer a1") return route.fulfill({ status: 401, json: { title: "no", status: 401 } });
    if (url.pathname === "/v1/sites") return json([site]);
    if (url.pathname === "/v1/sites/s1") return json(site);
    if (url.pathname === "/v1/sites/s1/members" && route.request().method() === "POST") {
      invites.push(route.request().postDataJSON());
      return route.fulfill({ status: 201 });
    }
    if (url.pathname === "/v1/almanac") return json(almanac);
    if (url.pathname === "/v1/sites/s1/profiles") {
      if (route.request().method() === "GET") return json(almanac);
      profiles.push(route.request().postDataJSON());
      return route.fulfill({ status: 201 });
    }
    if (url.pathname === "/v1/sites/s1/zones/1" && route.request().method() === "PATCH") {
      patches.push(route.request().postDataJSON());
      return json(site.zones[0]);
    }
    if (url.pathname === "/v1/sites/s1/readings") return json([{ at: 0, value: 31.5, min: null, max: null, count: 1 }]);
    return route.fulfill({ status: 404 });
  });

  await page.goto("/");
  await page.getByLabel("Email").fill("owner@example.com");
  await page.getByLabel("Password").fill("pw");
  await page.getByRole("button", { name: "Sign in" }).click();

  await page.getByRole("button", { name: "Main office" }).click();
  await expect(page.getByRole("status")).toContainText(/locked out: leak/i);
  await expect(page.getByRole("table", { name: "Zones" })).toContainText("18.5 %");

  // One reading of 31.5 %: moist enough for a succulent (8–20 %), and dry for
  // a plant kept at 40–55 %. Seed decides that here, not the mock.
  await page.getByRole("button", { name: "Zones" }).click();
  await page.getByLabel("Plant").selectOption("thirsty");
  await page.getByLabel("Mode").selectOption("auto");
  await page.getByLabel("Watering pulse (s)").fill("45");
  await page.getByRole("button", { name: "Preview on the last 7 days" }).click();
  const preview = page.getByRole("table", { name: "Preview" });
  await expect(preview.getByRole("row", { name: "Saved settings" }).getByRole("cell")).toHaveText(["0", "0 s", "0", "0"]);
  await expect(preview.getByRole("row", { name: "These settings" }).getByRole("cell")).toHaveText(["1", "45 s", "0", "0"]);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toContainText("Saved and sent to the hub");
  expect(patches).toEqual([{ profile_key: "thirsty", mode: "auto", pulse_s: 45 }]);

  await page.getByRole("button", { name: "Plants" }).click();
  await page.getByLabel("Highest soil moisture (%)").fill("24.5");
  await page.getByRole("button", { name: "Save for this site" }).click();
  await expect(page.getByRole("status")).toContainText("Saved and sent to the hub");
  expect(profiles).toEqual([{ ...almanac[0], moisture_high: 24.5 }]);

  await page.getByRole("button", { name: "History" }).click();
  await page.getByRole("button", { name: "Load readings" }).click();
  await expect(page.getByRole("cell", { name: "31.5" })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export readings CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("readings-s1-sensor1-moisture.csv");
  const csv = await (await file.createReadStream()).toArray();
  expect(Buffer.concat(csv).toString()).toBe("time,value,min,max,count\r\n1970-01-01T00:00:00.000Z,31.5,,,1\r\n");

  await page.getByRole("button", { name: "Members" }).click();
  await page.getByLabel("Email").fill("guest@example.com");
  await page.getByLabel("Role").selectOption("guest");
  await page.getByLabel("Access ends").fill("2099-12-31");
  await page.getByRole("button", { name: "Invite" }).click();
  await expect(page.getByRole("status")).toContainText("guest@example.com has a Tendrix account");
  const endOfDay = await page.evaluate(() => new Date("2099-12-31T23:59:59").getTime() / 1000);
  expect(invites).toEqual([{ email: "guest@example.com", role: "guest", expires_at: endOfDay }]);

  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect(logouts).toEqual([{ refresh_token: "r1" }]);
});
