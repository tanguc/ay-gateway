import { expect, test } from "bun:test";
import { keyPlaces, usualPlace } from "./key-help";

test("the place of the admin key follows the system of the gateway", () => {
  expect(keyPlaces("darwin").map((p) => p.command)).toEqual(["pbcopy < ~/.config/ay/main.management-key"]);
  expect(keyPlaces("linux").map((p) => p.command)).toEqual(["sudo cat /root/ay-admin-key"]);
  // no installer writes a file there
  expect(keyPlaces("windows").map((p) => p.command)).toEqual([undefined]);
  // an older gateway, or one that is far away, does not say it
  expect(keyPlaces(undefined)).toHaveLength(2);
});

test("a gateway behind a tunnel has its own address", () => {
  const places = [{ origin: "http://localhost:8317" }, { origin: "https://ay.example.com" }];
  expect(usualPlace(places, "http://127.0.0.1:8317/admin")).toBe("https://ay.example.com");
  expect(usualPlace(places, "http://localhost:8317/admin/keys")).toBe("https://ay.example.com");
  expect(usualPlace(places, "https://ay.example.com/admin")).toBeUndefined();
  expect(usualPlace(places.slice(0, 1), "http://127.0.0.1:8317/admin")).toBeUndefined();
});
