// APP-040 (site overview), APP-042 (history explorer + CSV), and sign-in.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import type { Api } from "./api/client";
import { ApiError } from "./api/client";
import type { Site } from "./api/types";
import { History } from "./pages/History";
import { Login } from "./pages/Login";
import { Members } from "./pages/Members";
import { Profiles } from "./pages/Profiles";
import { SiteOverview } from "./pages/SiteOverview";
import { Sites } from "./pages/Sites";
import { Zones } from "./pages/Zones";
import { summarise, type Seed, type Step } from "./seed";

function fakeApi(over: Partial<Api> = {}): Api {
  return {
    signedIn: () => true,
    login: vi.fn(async () => {}),
    logout: vi.fn(async () => {}),
    sites: vi.fn(async () => []),
    site: vi.fn(async () => site()),
    readings: vi.fn(async () => []),
    events: vi.fn(async () => []),
    almanac: vi.fn(async () => []),
    profiles: vi.fn(async () => []),
    saveProfile: vi.fn(async () => {}),
    updateZone: vi.fn(async () => {}),
    invite: vi.fn(async () => {}),
    members: vi.fn(async () => []),
    removeMember: vi.fn(async () => {}),
    ...over,
  };
}

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const NOW = 1_800_000_000;

function site(over: Partial<Site> = {}): Site {
  return {
    id: "s1",
    name: "Main office",
    lat: 0,
    lon: 0,
    utc_offset_s: 19800,
    hold_until: null,
    away: false,
    zones: [
      {
        id: 1,
        name: "Dry",
        profile_key: "succulent",
        valve: 1,
        mode: "ask",
        outdoor: false,
        windows: [],
        pulse_s: 30,
        soak_s: 600,
        max_daily_s: 120,
        stale_after_s: 3600,
        rain_skip_mm: 0,
        heat_boost_at_c: 35,
        heat_boost_pct: 0,
        fallback: false,
        state: {
          moisture_pct: 18.5,
          moisture_at: NOW,
          moisture_stale: false,
          watering_now: false,
          in_cycle: false,
          approved: false,
          watered_today_s: 40,
          last_watering_end: null,
        },
      },
      {
        id: 2,
        name: "Moderate",
        profile_key: "tropical",
        valve: 2,
        mode: "auto",
        outdoor: false,
        windows: [],
        pulse_s: 30,
        soak_s: 600,
        max_daily_s: 300,
        stale_after_s: 3600,
        rain_skip_mm: 0,
        heat_boost_at_c: 35,
        heat_boost_pct: 0,
        fallback: false,
        state: {
          moisture_pct: 40,
          moisture_at: NOW - 99999,
          moisture_stale: true,
          watering_now: true,
          in_cycle: true,
          approved: false,
          watered_today_s: 0,
          last_watering_end: null,
        },
      },
    ],
    devices: [
      { id: "stem-1", name: "Stem", kind: "stem", fw_version: "0.1.0", last_seen: NOW, online: true },
      { id: "root-1", name: "Probes", kind: "root", fw_version: "0.1.0", last_seen: null, online: false },
    ],
    safety: {
      locked_out: null,
      supply_on: false,
      open_valves: [],
      wet_sensors: [],
      faulted_valves: [],
      at: NOW,
    },
    ...over,
  };
}

describe("sign in", () => {
  it("signs in with email and password", async () => {
    const api = fakeApi();
    const onSignedIn = vi.fn();
    wrap(<Login api={api} onSignedIn={onSignedIn} />);
    await userEvent.type(screen.getByLabelText("Email"), "a@b.c");
    await userEvent.type(screen.getByLabelText("Password"), "pw");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(api.login).toHaveBeenCalledWith("a@b.c", "pw");
    expect(onSignedIn).toHaveBeenCalled();
  });

  it("shows why a sign-in failed", async () => {
    const api = fakeApi({
      login: vi.fn(async () => {
        throw new ApiError(401, "Those credentials are not valid");
      }),
    });
    wrap(<Login api={api} onSignedIn={vi.fn()} />);
    await userEvent.type(screen.getByLabelText("Email"), "a@b.c");
    await userEvent.type(screen.getByLabelText("Password"), "pw");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Those credentials are not valid");
  });
});

describe("APP-040 site overview", () => {
  it("lists the account's sites and opens one", async () => {
    const onOpen = vi.fn();
    const api = fakeApi({ sites: vi.fn(async () => [site(), site({ id: "s2", name: "Second site" })]) });
    wrap(<Sites api={api} onOpen={onOpen} />);
    await userEvent.click(await screen.findByRole("button", { name: "Second site" }));
    expect(onOpen).toHaveBeenCalledWith("s2");
  });

  it("says so when there are no sites", async () => {
    wrap(<Sites api={fakeApi()} onOpen={vi.fn()} />);
    expect(await screen.findByText("No sites yet.")).toBeInTheDocument();
  });

  it("shows every zone with mode, moisture, and staleness in words", async () => {
    wrap(<SiteOverview api={fakeApi()} siteId="s1" />);
    const zones = await screen.findByRole("table", { name: "Zones" });
    const dry = within(zones).getByRole("row", { name: /Dry/ });
    expect(dry).toHaveTextContent("ask");
    expect(dry).toHaveTextContent("18.5 %");
    const moderate = within(zones).getByRole("row", { name: /Moderate/ });
    expect(moderate).toHaveTextContent("stale");
    expect(moderate).toHaveTextContent("watering");
  });

  it("shows every device as online or offline in words (APP-024)", async () => {
    wrap(<SiteOverview api={fakeApi()} siteId="s1" />);
    const devices = await screen.findByRole("table", { name: "Devices" });
    expect(within(devices).getByRole("row", { name: /Stem/ })).toHaveTextContent("online");
    expect(within(devices).getByRole("row", { name: /Probes/ })).toHaveTextContent("offline");
  });

  it("shows a safety lockout and its cause", async () => {
    const api = fakeApi({
      site: vi.fn(async () =>
        site({
          safety: {
            locked_out: { kind: "leak", sensor: 4 },
            supply_on: false,
            open_valves: [],
            wet_sensors: [4],
            faulted_valves: [],
            at: NOW,
          },
        }),
      ),
    });
    wrap(<SiteOverview api={api} siteId="s1" />);
    expect(await screen.findByRole("status")).toHaveTextContent(/locked out.*leak.*sensor 4/i);
  });

  it("shows safety as unknown, never as safe, when Heartwood has not been heard from", async () => {
    const api = fakeApi({ site: vi.fn(async () => site({ safety: { ...site().safety, at: null } })) });
    wrap(<SiteOverview api={api} siteId="s1" />);
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent(/unknown/i);
    expect(status).not.toHaveTextContent(/watering permitted/i);
  });

  it("shows a hold", async () => {
    const api = fakeApi({ site: vi.fn(async () => site({ hold_until: 0 })) });
    wrap(<SiteOverview api={api} siteId="s1" />);
    expect(await screen.findByText(/on hold until resumed/i)).toBeInTheDocument();
  });
});

describe("APP-042 history explorer", () => {
  it("loads readings for a sensor and kind and exports them as CSV", async () => {
    const readings = vi.fn(async () => [{ at: 0, value: 31.5, min: null, max: null, count: 1 }]);
    const save = vi.fn();
    wrap(<History api={fakeApi({ readings })} siteId="s1" save={save} now={() => 86_400} />);

    await userEvent.clear(screen.getByLabelText("Sensor"));
    await userEvent.type(screen.getByLabelText("Sensor"), "3");
    await userEvent.selectOptions(screen.getByLabelText("Kind"), "soil_temp");
    await userEvent.selectOptions(screen.getByLabelText("Resolution"), "hour");
    await userEvent.click(screen.getByRole("button", { name: "Load readings" }));

    expect(readings).toHaveBeenCalledWith("s1", { sensor: 3, kind: 2, from: 0, to: 86_400, res: "hour" });
    expect(await screen.findByRole("cell", { name: "31.5" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Export readings CSV" }));
    expect(save).toHaveBeenCalledWith(
      "readings-s1-sensor3-soil_temp.csv",
      "time,value,min,max,count\r\n1970-01-01T00:00:00.000Z,31.5,,,1\r\n",
    );
  });

  it("loads events and exports them as CSV", async () => {
    const events = vi.fn(async () => [
      { id: 0, at: 60, source: "canopy", kind: "watering", body_b64: btoa("{}") },
    ]);
    const save = vi.fn();
    wrap(<History api={fakeApi({ events })} siteId="s1" save={save} now={() => 86_400} />);

    await userEvent.type(screen.getByLabelText("Event kind"), "watering");
    await userEvent.click(screen.getByRole("button", { name: "Load events" }));
    expect(events).toHaveBeenCalledWith("s1", { from: 0, to: 86_400, kind: "watering" });
    expect(await screen.findByRole("cell", { name: "watering" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Export events CSV" }));
    expect(save).toHaveBeenCalledWith(
      "events-s1.csv",
      "time,source,kind,body\r\n1970-01-01T00:01:00.000Z,canopy,watering,{}\r\n",
    );
  });

  it("shows the API's reason when a query is refused", async () => {
    const readings = vi.fn(async () => {
      throw new ApiError(400, "Bad request", "`from` is not before `to`");
    });
    wrap(<History api={fakeApi({ readings })} siteId="s1" save={vi.fn()} now={() => 86_400} />);
    await userEvent.click(screen.getByRole("button", { name: "Load readings" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("`from` is not before `to`");
  });
});

describe("APP-044 members", () => {
  const endOfDay = (d: string) => new Date(`${d}T23:59:59`).getTime() / 1000;

  it("invites a member by email and says only what Canopy can know (CLD-015)", async () => {
    const invite = vi.fn(async () => {});
    wrap(<Members api={fakeApi({ invite })} siteId="s1" now={() => NOW} />);
    await userEvent.type(screen.getByLabelText("Email"), "m@x.y");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(invite).toHaveBeenCalledWith("s1", { email: "m@x.y", role: "member" });
    // Canopy answers the same whether or not the address has an account.
    expect(await screen.findByRole("status")).toHaveTextContent(
      "If m@x.y has a Tendrix account, it now has member access",
    );
  });

  it("gives a guest access that ends at the end of the chosen day", async () => {
    const invite = vi.fn(async () => {});
    wrap(<Members api={fakeApi({ invite })} siteId="s1" now={() => NOW} />);
    await userEvent.type(screen.getByLabelText("Email"), "g@x.y");
    await userEvent.selectOptions(screen.getByLabelText("Role"), "guest");
    await userEvent.type(screen.getByLabelText("Access ends"), "2030-01-31");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(invite).toHaveBeenCalledWith("s1", {
      email: "g@x.y",
      role: "guest",
      expires_at: endOfDay("2030-01-31"),
    });
  });

  it("refuses an end date that has already passed, without asking Canopy", async () => {
    const invite = vi.fn(async () => {});
    wrap(<Members api={fakeApi({ invite })} siteId="s1" now={() => NOW} />);
    await userEvent.type(screen.getByLabelText("Email"), "g@x.y");
    await userEvent.type(screen.getByLabelText("Access ends"), "2020-01-01");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("already passed");
    expect(invite).not.toHaveBeenCalled();
  });

  it("explains a refusal from a non-owner", async () => {
    const invite = vi.fn(async () => {
      throw new ApiError(403, "Forbidden");
    });
    wrap(<Members api={fakeApi({ invite })} siteId="s1" now={() => NOW} />);
    await userEvent.type(screen.getByLabelText("Email"), "m@x.y");
    await userEvent.click(screen.getByRole("button", { name: "Invite" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only the site's owner can invite");
  });

  it("lists the members with their role and when access ends", async () => {
    const members = vi.fn(async () => [
      { account_id: "a1", email: "owner@x.y", role: "owner" as const, expires_at: null },
      { account_id: "a2", email: "g@x.y", role: "guest" as const, expires_at: NOW - 60 },
    ]);
    wrap(<Members api={fakeApi({ members })} siteId="s1" now={() => NOW} />);
    const guest = await screen.findByRole("row", { name: /g@x\.y/ });
    expect(guest).toHaveTextContent("guest");
    expect(guest).toHaveTextContent("ended");
    expect(screen.getByRole("row", { name: /owner@x\.y/ })).toHaveTextContent("owner");
  });

  it("removes a member after asking, then reloads the list", async () => {
    const members = vi.fn(async () => [
      { account_id: "a2", email: "g@x.y", role: "guest" as const, expires_at: null },
    ]);
    const removeMember = vi.fn(async () => {});
    vi.spyOn(window, "confirm").mockReturnValue(true);
    wrap(<Members api={fakeApi({ members, removeMember })} siteId="s1" now={() => NOW} />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove g@x.y" }));
    expect(removeMember).toHaveBeenCalledWith("s1", "a2");
    await waitFor(() => expect(members).toHaveBeenCalledTimes(2));
  });

  it("explains why the last owner cannot be removed", async () => {
    const members = vi.fn(async () => [
      { account_id: "a1", email: "owner@x.y", role: "owner" as const, expires_at: null },
    ]);
    const removeMember = vi.fn(async () => {
      throw new ApiError(409, "The last owner cannot be removed", "Make somebody else an owner first.");
    });
    vi.spyOn(window, "confirm").mockReturnValue(true);
    wrap(<Members api={fakeApi({ members, removeMember })} siteId="s1" now={() => NOW} />);
    await userEvent.click(await screen.findByRole("button", { name: "Remove owner@x.y" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Make somebody else an owner first.");
  });
});

describe("APP-041 zone editor", () => {
  const profile = (key: string, name: string) => ({
    key, name, moisture_low: 8, moisture_high: 20, temp_min_c: 5, temp_max_c: 38, humidity_min: 20, humidity_max: 50,
  });
  const profiles = vi.fn(async () => [profile("succulent", "Succulents & cacti"), profile("basil", "Basil")]);
  const reading = (at: number, value: number) => ({ at, value, min: null, max: null, count: 1 });
  const water = (at: number, duration_s: number): Step => ({
    at, decision: { Water: { duration_s, pct: 7, emergency: false } },
  });

  /** Waters once per reading for the zone's pulse, so the two runs differ. */
  function fakeSeed(over: Partial<Seed> = {}): Seed {
    return {
      validate: vi.fn(),
      preview: vi.fn<Seed["preview"]>((zone, _profiles, history) => history.map((p) => water(p.at, zone.pulse_s))),
      ...over,
    };
  }
  function open(over: Partial<Api> = {}, seed = fakeSeed()) {
    const api = fakeApi({ profiles, ...over });
    wrap(<Zones api={api} siteId="s1" loadSeed={async () => seed} now={() => NOW} />);
    return { api, seed };
  }
  async function set(label: string, value: string) {
    const input = await screen.findByLabelText(label);
    await userEvent.clear(input);
    await userEvent.type(input, value);
  }

  it("saves only what was changed", async () => {
    const { api, seed } = open();
    await set("Watering pulse (s)", "45");
    await userEvent.selectOptions(screen.getByLabelText("Plant"), "basil");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(api.updateZone).toHaveBeenCalledWith("s1", 1, { pulse_s: 45, profile_key: "basil" });
    expect(seed.validate).toHaveBeenCalledWith(expect.objectContaining({ id: 1, pulse_s: 45, profile_key: "basil", soak_s: 600 }), await profiles());
    expect(await screen.findByRole("status")).toHaveTextContent("Saved and sent to the hub");
  });

  it("saves watering times and the weather rules", async () => {
    const { api } = open();
    await userEvent.click(await screen.findByRole("button", { name: "Add a time window" }));
    await userEvent.selectOptions(screen.getByLabelText("Window 1 to"), "10:00");
    await userEvent.click(screen.getByRole("checkbox", { name: /Outdoors/ }));
    await set("Do not water if this much rain is forecast (mm)", "4.5");
    await set("How much earlier (points of moisture)", "3");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(api.updateZone).toHaveBeenCalledWith("s1", 1, {
      windows: [{ start_hour: 5, end_hour: 10 }],
      outdoor: true,
      rain_skip_mm: 4.5,
      heat_boost_pct: 3,
    });
  });

  it("removes a watering time and offers no window without an hour in it", async () => {
    const { api } = open();
    const add = await screen.findByRole("button", { name: "Add a time window" });
    await userEvent.click(add);
    await userEvent.click(add);
    expect(within(screen.getByLabelText("Window 1 to")).getByRole("option", { name: "05:00" })).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText("Window 2 from"), "20:00");
    await userEvent.click(screen.getByRole("button", { name: "Remove window 1" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(api.updateZone).toHaveBeenCalledWith("s1", 1, { windows: [{ start_hour: 20, end_hour: 9 }] });
  });

  it("edits the zone that was picked, without carrying edits over", async () => {
    const { api } = open();
    await set("Name", "Not saved");
    await userEvent.selectOptions(screen.getByLabelText("Zone"), "Moderate");
    expect(screen.getByLabelText("Name")).toHaveValue("Moderate");
    await userEvent.selectOptions(screen.getByLabelText("Mode"), "watch");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(api.updateZone).toHaveBeenCalledWith("s1", 2, { mode: "watch" });
  });

  it("does not send a zone that the hub would refuse", async () => {
    const seed = fakeSeed({
      validate: vi.fn(() => {
        throw "zone-1: unknown plant profile 'tropical'";
      }),
    });
    const { api } = open({}, seed);
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("unknown plant profile 'tropical'");
    expect(api.updateZone).not.toHaveBeenCalled();
  });

  it("does not save or preview an empty number", async () => {
    const { api, seed } = open();
    await userEvent.clear(await screen.findByLabelText("Most per day (s)"));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await userEvent.click(screen.getByRole("button", { name: /Preview/ }));
    expect(api.updateZone).not.toHaveBeenCalled();
    expect(seed.preview).not.toHaveBeenCalled();
  });

  it("previews the saved and the edited settings on the zone's own sensor", async () => {
    const readings = vi.fn(async () => [reading(NOW - 600, 7), reading(NOW, 7)]);
    const zones = site().zones.map((z) => ({ ...z, sensor_ids: [11] }));
    const { api } = open({ readings, site: vi.fn(async () => site({ zones })) });
    await set("Watering pulse (s)", "45");
    await userEvent.click(screen.getByRole("button", { name: "Preview on the last 7 days" }));
    const table = await screen.findByRole("table", { name: "Preview" });
    expect(readings).toHaveBeenCalledWith("s1", { sensor: 11, kind: 1, from: NOW - 7 * 86_400, to: NOW, res: "raw" });
    expect(within(table).getByRole("row", { name: /Saved settings/ })).toHaveTextContent("60 s");
    expect(within(table).getByRole("row", { name: /These settings/ })).toHaveTextContent("90 s");
    expect(within(screen.getByRole("list")).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText(/midnight UTC\+05:30/)).toBeInTheDocument();
    expect(api.updateZone).not.toHaveBeenCalled();

    // An old preview next to new numbers would mislead.
    await set("Watering pulse (s)", "50");
    expect(screen.queryByRole("table", { name: "Preview" })).not.toBeInTheDocument();
  });

  it("asks for the sensor of the zone's number when Canopy names none", async () => {
    const readings = vi.fn(async () => []);
    open({ readings });
    await userEvent.click(await screen.findByRole("button", { name: /Preview/ }));
    expect(await screen.findByText(/nothing to preview/)).toBeInTheDocument();
    expect(readings).toHaveBeenCalledWith("s1", expect.objectContaining({ sensor: 1 }));
  });

  it("explains a refusal from a non-owner", async () => {
    const updateZone = vi.fn(async () => {
      throw new ApiError(403, "Forbidden");
    });
    open({ updateZone });
    await userEvent.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only the site's owner can change zones");
  });

  it("counts a zone that stays dry as one question, not one per reading", () => {
    const ask = (at: number): Step => ({ at, decision: { Suggest: { duration_s: 30, pct: 7 } } });
    const hold = (at: number): Step => ({ at, decision: { Hold: { reason: "MoistEnough" } } });
    expect(summarise([ask(1), ask(2), hold(3), ask(4), water(5, 30), water(6, 20)])).toMatchObject({
      asks: 2, notices: 0, total_s: 50,
    });
  });
});

describe("APP-043 plant profile editor", () => {
  const succulent = {
    key: "succulent", name: "Succulents", moisture_low: 8, moisture_high: 20,
    temp_min_c: 5, temp_max_c: 38, humidity_min: 20, humidity_max: 50,
  };
  const basil = { ...succulent, key: "basil", name: "Basil", moisture_low: 30, moisture_high: 45 };
  function open(over: Partial<Api> = {}) {
    const api = fakeApi({
      almanac: vi.fn(async () => [basil, succulent]),
      profiles: vi.fn(async () => [basil, succulent]),
      ...over,
    });
    wrap(<Profiles api={api} siteId="s1" />);
    return api;
  }
  async function set(label: string, value: string) {
    const input = await screen.findByLabelText(label);
    await userEvent.clear(input);
    await userEvent.type(input, value);
  }

  it("opens on a plant that grows here and names the zones a change affects", async () => {
    open();
    expect(await screen.findByLabelText("Name")).toHaveValue("Succulents");
    expect(screen.getByText(/these zones are watered: Dry\./)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Plant"), "basil");
    expect(screen.getByLabelText("Lowest soil moisture (%)")).toHaveValue(30);
    expect(screen.getByText("No zone here grows this plant.")).toBeInTheDocument();
  });

  it("saves the whole profile under the same key", async () => {
    const api = open();
    await set("Lowest soil moisture (%)", "10.5");
    await userEvent.click(screen.getByRole("button", { name: "Save for this site" }));
    expect(api.saveProfile).toHaveBeenCalledWith("s1", { ...succulent, moisture_low: 10.5 });
    expect(await screen.findByRole("status")).toHaveTextContent("Saved and sent to the hub");
  });

  it("does not send a range that is upside down, empty or impossible", async () => {
    const api = open();
    await set("Lowest soil moisture (%)", "20");
    expect(screen.getByRole("alert")).toHaveTextContent("lowest soil moisture (%) has to be below");
    expect(screen.getByRole("button", { name: "Save for this site" })).toBeDisabled();
    await userEvent.clear(screen.getByLabelText("Lowest soil moisture (%)"));
    await userEvent.click(screen.getByRole("button", { name: "Save for this site" }));
    await set("Lowest soil moisture (%)", "8");
    await set("Highest soil moisture (%)", "101");
    await userEvent.click(screen.getByRole("button", { name: "Save for this site" }));
    expect(api.saveProfile).not.toHaveBeenCalled();
  });

  it("marks a changed plant and goes back to the Almanac's values", async () => {
    const api = open({ profiles: vi.fn(async () => [basil, { ...succulent, moisture_low: 12 }]) });
    expect(await screen.findByRole("option", { name: "Succulents (changed for this site)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Basil" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Fill in the Almanac's values" }));
    await userEvent.click(screen.getByRole("button", { name: "Save for this site" }));
    expect(api.saveProfile).toHaveBeenCalledWith("s1", succulent);
  });

  it("explains a refusal from a non-owner", async () => {
    open({
      saveProfile: vi.fn(async () => {
        throw new ApiError(403, "Forbidden");
      }),
    });
    await userEvent.click(await screen.findByRole("button", { name: "Save for this site" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Only the site's owner can change plants");
  });
});
