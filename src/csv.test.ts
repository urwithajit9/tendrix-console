// APP-042: CSV export of readings and events.
import { eventsCsv, pointsCsv, toCsv } from "./csv";

describe("toCsv", () => {
  it("quotes commas, quotes and newlines (RFC 4180) and ends lines with CRLF", () => {
    expect(toCsv(["a", "b"], [["x,y", 'say "hi"'], ["line\nbreak", 2]])).toBe(
      'a,b\r\n"x,y","say ""hi"""\r\n"line\nbreak",2\r\n',
    );
  });

  it("writes null as an empty cell", () => {
    expect(toCsv(["a"], [[null]])).toBe("a\r\n\r\n");
  });

  it("defuses text a spreadsheet would run as a formula, but leaves numbers alone", () => {
    expect(toCsv(["a", "b"], [["=HYPERLINK(1)", -3.5]])).toBe("a,b\r\n'=HYPERLINK(1),-3.5\r\n");
  });
});

describe("history CSV", () => {
  it("writes readings with ISO times and hourly min/max", () => {
    expect(
      pointsCsv([
        { at: 0, value: 31.5, min: 30, max: 33, count: 12 },
        { at: 3600, value: 29, min: null, max: null, count: 1 },
      ]),
    ).toBe(
      "time,value,min,max,count\r\n" +
        "1970-01-01T00:00:00.000Z,31.5,30,33,12\r\n" +
        "1970-01-01T01:00:00.000Z,29,,,1\r\n",
    );
  });

  it("writes events with their body decoded from base64", () => {
    const body_b64 = btoa(JSON.stringify({ zone: 1, s: 30 }));
    expect(eventsCsv([{ id: 0, at: 60, source: "canopy", kind: "watering", body_b64 }])).toBe(
      'time,source,kind,body\r\n1970-01-01T00:01:00.000Z,canopy,watering,"{""zone"":1,""s"":30}"\r\n',
    );
  });
});
