import { useState } from "react";
import { TextButton } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy";
import { Note } from "@/components/ui/note";

type Place = { on: string; say: string; command?: string };

const mac: Place = {
  on: "On a Mac",
  say: "It is in a file on the Mac with the gateway. Paste this into the Terminal app there, and the key is copied:",
  command: "pbcopy < ~/.config/ay/main.management-key",
};
const server: Place = {
  on: "On a Linux server",
  say: "It is in a file on the server with the gateway. Type this on the server itself, for example over SSH, and copy the line it shows:",
  command: "sudo cat /root/ay-admin-key",
};
const own: Place = { on: "", say: "It is the text you wrote after secret-key in the config.yaml of the gateway." };

/** Where the admin key is, by the system of the gateway: with a tunnel, the browser is on another one */
export function keyPlaces(system = ""): Place[] {
  if (system === "darwin") return [mac];
  if (system === "linux") return [server];
  return system ? [own] : [mac, server];
}

const local = (host: string) => ["localhost", "127.0.0.1", "[::1]"].includes(host);

/**
 * The web address of a gateway that is open here at a local one, so through a
 * tunnel. The browser is signed in there, not here.
 */
export function usualPlace(places: { origin: string }[], here: string): string | undefined {
  if (!local(new URL(here).hostname)) return undefined;
  return places.find((p) => p.origin.startsWith("https://") && !local(new URL(p.origin).hostname))?.origin;
}

export const newKeyCommand = "curl -fsSL https://ay.sergentanguc.com/download | bash -s -- --new-management-key";

function Command({ text }: { text: string }) {
  return (
    <Note className="flex-col items-start">
      <span className="num text-[13px] [overflow-wrap:anywhere] select-all">{text}</span>
      <CopyButton text={text} />
    </Note>
  );
}

export function KeyHelp({ system }: { system?: string }) {
  const [lost, setLost] = useState(false);
  const places = keyPlaces(system);
  return (
    <>
      {places.map((place) => (
        <div key={place.say} className="flex flex-col gap-2">
          <p className="sm sec">
            {places.length > 1 && <b>{place.on}. </b>}
            {place.say}
          </p>
          {place.command && <Command text={place.command} />}
        </div>
      ))}
      {!lost && (
        <TextButton className="sm self-start" onClick={() => setLost(true)}>
          The key is not there
        </TextButton>
      )}
      {lost && system !== "linux" && places.includes(mac) && (
        <div className="flex flex-col gap-2">
          <p className="sm sec">On the Mac with the gateway, this makes a new key. The old one ends, everything else stays:</p>
          <Command text={newKeyCommand} />
        </div>
      )}
      {lost && !(places.length === 1 && places[0] === mac) && (
        <p className="sm sec">
          Write a new key after <span className="num">secret-key</span>, under <span className="num">management</span>, in the config.yaml of the gateway. It works once you save, and the old one ends.
        </p>
      )}
    </>
  );
}
