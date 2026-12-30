import { expect, test } from "bun:test";
import { timesIn } from "@/lib/format";
import { questions, readView, writeZoom } from "./logic";
import { barsName, stretchName, zoomInto } from "./zoom";

const times = timesIn("Europe/Paris");
const now = new Date("2026-12-24T16:22:30+01:00");
const days = ["2026-12-01", "2026-12-20", "2026-12-21", "2026-12-24"];
const byDay = { bucket: "day" as const, buckets: days };
const hour = (h: number) => `2026-12-24T${String(h).padStart(2, "0")}:00:00Z`;
const byHour = { bucket: "hour" as const, buckets: [hour(9), hour(10), hour(13), hour(14), hour(15)] };

test("days of the last week open as hours, older ones stay days", () => {
  expect(zoomInto(byDay, 1, 2, times, now)).toEqual({ from: "2026-12-20", to: "2026-12-21", bucket: "hour" });
  expect(zoomInto(byDay, 2, 1, times, now)).toEqual({ from: "2026-12-20", to: "2026-12-21", bucket: "hour" });
  expect(zoomInto(byDay, 0, 1, times, now)).toEqual({ from: "2026-12-01", to: "2026-12-20", bucket: "day" });
  expect(zoomInto(byDay, 0, 3, times, now)).toBeNull();
  // the gateway has only counted hours since the 21st
  expect(zoomInto({ ...byDay, hours_since: "2026-12-21T00:00:00Z" }, 1, 2, times, now)).toEqual({ from: "2026-12-20", to: "2026-12-21", bucket: "day" });
});

test("hours of just now open as minutes, up to now", () => {
  expect(zoomInto(byHour, 3, 4, times, now)).toEqual({ from: hour(14), to: "2026-12-24T15:23:00Z", bucket: "minute" });
  expect(zoomInto(byHour, 0, 1, times, now)).toEqual({ from: hour(9), to: hour(11), bucket: "hour" });
  expect(zoomInto(byHour, 0, 4, times, now)).toBeNull();
  const minutes = { bucket: "minute" as const, buckets: ["2026-12-24T15:01:00Z", "2026-12-24T15:02:00Z", "2026-12-24T15:03:00Z"] };
  expect(zoomInto(minutes, 1, 2, times, now)).toEqual({ from: "2026-12-24T15:02:00Z", to: "2026-12-24T15:04:00Z", bucket: "minute" });
  expect(zoomInto({ bucket: "hour", buckets: [] }, 0, 0, times, now)).toBeNull();
});

test("a stretch is named in the zone of the gateway", () => {
  expect(stretchName({ from: "2026-12-20", to: "2026-12-21" }, times)).toBe("20 Dec to 21 Dec");
  expect(stretchName({ from: "2026-12-20", to: "2026-12-20" }, times)).toBe("20 Dec");
  expect(barsName(byHour, 1, 0, times)).toBe("24 Dec, 10:00 to 12:00");
  expect(stretchName({ from: "2026-12-23T22:00:00Z", to: "2026-12-23T23:00:00Z" }, times)).toBe("23 Dec, 23:00 to 00:00");
  expect(stretchName({ from: "2026-12-23T21:00:00Z", to: hour(2) }, times)).toBe("23 Dec 22:00 to 24 Dec 03:00");
});

test("the address keeps every step of a zoom, and nonsense in it is left out", () => {
  const steps = [
    { from: "2026-12-20", to: "2026-12-21", bucket: "hour" as const },
    { from: hour(14), to: hour(15), bucket: "minute" as const },
  ];
  const view = (zoom: string) => readView(new URLSearchParams({ zoom, by: "model" }));
  expect(view(writeZoom(steps)).zoom).toEqual(steps);
  expect(writeZoom([])).toBe("");
  for (const bad of ["x", "2026-12-20_2026-12-19_hour", "2026-12-20_2026-12-21_week", "2026-99-20_2026-99-21_day", "_"]) expect(view(bad).zoom).toEqual([]);
  expect(questions(view(writeZoom(steps.slice(0, 1))), "2026-12-24")).toMatchObject({ chart: { from: "2026-12-20", to: "2026-12-21", bucket: "hour", top: 4 }, table: { from: "2026-12-20", to: "2026-12-21", top: 200 } });
  // without minutes the gateway would count the whole hours
  expect(questions(view(writeZoom(steps)), "2026-12-24").table).toMatchObject({ from: hour(14), bucket: "minute", top: 50 });
});
