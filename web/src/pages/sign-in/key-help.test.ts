import { expect, test } from "bun:test";
import { keyPlaces } from "./key-help";

test("the place of the admin key follows the system of the gateway", () => {
  expect(keyPlaces("darwin").map((p) => p.command)).toEqual(["pbcopy < ~/.config/ay/main.management-key"]);
  expect(keyPlaces("linux").map((p) => p.command)).toEqual(["sudo cat /root/ay-admin-key"]);
  // no installer writes a file there
  expect(keyPlaces("windows").map((p) => p.command)).toEqual([undefined]);
  // an older gateway, or one that is far away, does not say it
  expect(keyPlaces(undefined)).toHaveLength(2);
});
