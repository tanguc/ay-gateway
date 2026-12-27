import { useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { api } from "@/api/client";
import { say } from "@/api/errors";
import { useGateway, useReadAgain } from "@/api/gateway";
import { useCan, useMe, useNoOwner } from "@/api/session";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/choice";
import { Select } from "@/components/ui/field";
import { Note } from "@/components/ui/note";
import { SkeletonRows } from "@/components/ui/skeleton";
import { Loaded } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { useConfirmed } from "@/confirm";
import { longSpan, plural, useNow, useTimes } from "@/lib/format";
import { toast } from "@/lib/toast";
import { Page, useLocked } from "@/shell/page";
import { useOwnPerson } from "../access/data";
import { PasswordDialog } from "../access/password";
import { AskCard } from "./ask";
import { BackDialog, changedBy, versionName } from "./back";
import type { Warm } from "@/routes";
import { settingsQuery, useAskSettings, useSave, useSettings, useVersions, versionsQuery } from "./data";
import { openText, openWord, useAdminKey, useOtherDevices } from "./control";
import { AdminKeyDialog, OpenDialog, useClose } from "./dialogs";
import { UpdateGuide } from "./guides";
import { answeredText, type Plugin, pluginText, type Settings, sizes, valueOf, type Version } from "./model";
import { RestartDialog } from "./restart";

type Box = "" | "restart" | "update" | "open" | "admin" | "password";

export const warm: Warm = (client) => {
  void client.prefetchQuery(settingsQuery);
  void client.prefetchQuery(versionsQuery);
};

export default function SettingsPage() {
  const me = useMe();
  const query = useSettings();
  const ask = useAskSettings();
  const gateway = useGateway();
  const [box, setBox] = useState<Box>("");
  const [version, setVersion] = useState<Version | null>(null);
  const [damaged, setDamaged] = useState<string[]>([]);
  const devices = useOtherDevices();
  const can = useCan();

  // /settings#earlier, once the cards are there
  const ready = !!query.data;
  useEffect(() => {
    if (ready && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  }, [ready]);

  const places = [
    ["gateway", "Gateway"],
    ["signin", "Sign-in"],
    ...(ask.may ? [["ai", "Ask AI"]] : []),
    ["earlier", "Earlier settings"],
    ["logs", "Logs and privacy"],
    ["plugins", "Plugins"],
    ["version", "Version"],
  ];
  // /settings?restart: another page found that a change waits for a restart
  const asked = new URLSearchParams(useSearch()).has("restart");
  const [, go] = useLocation();
  useEffect(() => {
    if (asked) setBox("restart");
  }, [asked]);
  const close = () => {
    setBox("");
    if (asked) go("/settings", { replace: true });
  };
  return (
    <Page title="Settings" sub="Changes work at once, except where it says restart." locks>
      {devices.data?.restart_needed && (
        <Note
          onPage
          tone="look"
          role="status"
          action={
            can("settings", "change") && (
              <Button small onClick={() => setBox("restart")}>
                Restart
              </Button>
            )
          }
        >
          A change waits for a restart.
        </Note>
      )}
      <div className="sg">
        <nav className="sn" aria-label="On this page">
          {places.map(([id, name]) => (
            <a
              key={id}
              href={`#${id}`}
              onClick={(e) => {
                e.preventDefault();
                document.getElementById(id!)?.scrollIntoView();
              }}
            >
              {name}
            </a>
          ))}
        </nav>
        <div className="stk">
          <Card title="Gateway" id="gateway">
            <Loaded what="The settings" query={query} loading={<SkeletonRows />}>
              {(data) => (
                <GatewayRows
                  data={data}
                  address={gateway.data?.address}
                  devices={devices}
                  onOpen={() => setBox("open")}
                />
              )}
            </Loaded>
          </Card>
          <SignInCard always={query.data?.fixed["management.confirm-changes"] === "always"} onPassword={() => setBox("password")} onAdminKey={() => setBox("admin")} />
          <AskCard />
          <EarlierCard damaged={damaged} onLook={setVersion} />
          <Card title="Logs and privacy" id="logs">
            <Loaded what="The settings" query={query} loading={<SkeletonRows />}>
              {(data) => <LogRows data={data} />}
            </Loaded>
          </Card>
          <Card title="Plugins" id="plugins">
            <Loaded what="The plugins" query={query} loading={<SkeletonRows rows={2} />}>
              {(data) => <PluginRows data={data} />}
            </Loaded>
          </Card>
          <VersionCard startedAt={gateway.data?.started_at} onRestart={() => setBox("restart")} onUpdate={() => setBox("update")} />
        </div>
      </div>
      {box === "restart" && <RestartDialog startedAt={gateway.data?.started_at} onClose={close} />}
      {box === "update" && <UpdateGuide version={me?.version ?? ""} onClose={close} />}
      {box === "open" && devices.data && <OpenDialog state={devices.data} onClose={close} />}
      {box === "admin" && <AdminKeyDialog onClose={close} />}
      {box === "password" && <PasswordDialog onClose={close} />}
      {version && <BackDialog key={version.id} version={version} onClose={() => setVersion(null)} onDamaged={() => setDamaged([...damaged, version.id])} />}
    </Page>
  );
}

/** An owner, or the admin key. No other role may open the gateway or replace the key */
function useBoss() {
  const me = useMe();
  return !!me && (!me.person || me.person.owner);
}

type GatewayProps = { data: Settings; address?: string; devices: ReturnType<typeof useOtherDevices>; onOpen: () => void };

function GatewayRows({ data, address, devices, onOpen }: GatewayProps) {
  const closing = useClose();
  const boss = useBoss();
  const port = data.fixed["server.port"];
  const state = devices.data;
  return (
    <>
      {address && (
        <div className="set wr">
          <div>
            <span className="b">Address</span>
            <p className="sm sec">What apps and people use to reach it</p>
          </div>
          <span className="num [overflow-wrap:anywhere] sm:text-right">{address}</span>
        </div>
      )}
      <div className="set">
        <div>
          <span className="b">Open to other devices</span>
          {state && (
            <Status tone={state.open === "no" ? "paused" : "ok"} className="sm ml-2">
              {openWord[state.open]}
            </Status>
          )}
          <p className="sm sec">{state ? `${openText(state)}. ${state.proxy_here ? "" : "A change needs a restart"}` : devices.isError ? say(devices.error) : "Reading"}</p>
          {state?.open === "requests_only" && !state.proxy_here && boss && (
            <button type="button" className="lnk sm" disabled={closing.busy} onClick={closing.close}>
              Close it for apps too
            </button>
          )}
        </div>
        {state &&
          (boss ? (
            <Switch label="Open to other devices" on={state.open === "yes"} disabled={closing.busy} onChange={(next) => (next ? onOpen() : closing.close())} />
          ) : (
            <span className="sm dim">Only an owner changes this</span>
          ))}
      </div>
      {closing.box}
      {port !== undefined && (
        <div className="set">
          <div>
            <span className="b">Port</span>
            <p className="sm sec">For apps that run next to it. Changed in the config file, and needs a restart</p>
          </div>
          <span className="num">{port}</span>
        </div>
      )}
    </>
  );
}

function SignInCard({ always, onPassword, onAdminKey }: { always: boolean; onPassword: () => void; onAdminKey: () => void }) {
  const boss = useBoss();
  const adminKey = useAdminKey();
  const me = useMe();
  const own = useOwnPerson();
  const days = me?.person && Math.round(me.idle_minutes / 1440);
  return (
    <Card title="Sign-in" id="signin">
      {me?.person ? (
        <>
          <div className="set">
            <div>
              <span className="b">Your password</span>
              <p className="sm sec">You sign in with your user name, {me.person.name}, and this password</p>
            </div>
            <Button small onClick={onPassword}>
              Change
            </Button>
          </div>
          <div className="set">
            <div>
              <span className="b">Signed in on</span>
              <p className="sm sec">
                {own.data ? `${plural(own.data.sessions.length, "device")}. ` : ""}A device signs out after {plural(days || 1, "day")} without use
              </p>
            </div>
            <ButtonLink small to="/access/me">
              Your devices
            </ButtonLink>
          </div>
        </>
      ) : (
        <div className="set">
          <div>
            <span className="b">You use the admin key</span>
            <p className="sm sec">Sign in as a person to change a password or see your devices</p>
          </div>
        </div>
      )}
      <div className="set">
        <div>
          <span className="b">Admin key</span>
          <p className="sm sec">Always works on the gateway's own computer, also when every password is forgotten{adminKey.data?.replaceable === false && ". It is set on that computer, in MANAGEMENT_PASSWORD, and replaced there"}</p>
        </div>
        {boss && adminKey.data?.replaceable && (
          <Button small onClick={onAdminKey}>
            Replace
          </Button>
        )}
      </div>
      <div className="set">
        <div>
          <span className="b">Asking again</span>
          <p className="sm sec">
            {always
              ? "Before every change that matters, as the config file says"
              : "Only when a change can not be undone or gives away control. For example revoking a key, changing people, adding a key you bought or going back to earlier settings"}
          </p>
        </div>
      </div>
    </Card>
  );
}

function EarlierCard({ damaged, onLook }: { damaged: string[]; onLook: (version: Version) => void }) {
  const query = useVersions();
  const times = useTimes();
  const now = useNow();
  return (
    <Card title="Earlier settings" id="earlier">
      <p className="sec px-card pb-3">
        The last {query.data?.kept ?? 10} versions, one for every change. Accounts, routing and other settings can go back. Keys, access rules, people, the admin key and the address never do.
      </p>
      <Loaded what="The earlier settings" query={query} loading={<SkeletonRows />}>
        {(data) =>
          data.versions.length ? (
            data.versions.map((one) => {
              const bad = damaged.includes(one.id);
              return (
                <div className="set" key={one.id}>
                  <div className="[overflow-wrap:anywhere]">
                    <span className="b">{versionName(one.time, times, now)}</span>
                    <p className="sm sec">{bad ? "This version can not be read, so you can not go back to it" : one.changed_by === undefined ? "" : changedBy(one.changed_by)}</p>
                  </div>
                  {one.current ? (
                    <span className="sm dim">In use now</span>
                  ) : bad ? (
                    <Status tone="out">Damaged</Status>
                  ) : (
                    <Button small aria-label={`Look at ${versionName(one.time, times, now)}`} onClick={() => onLook(one)}>
                      Look
                    </Button>
                  )}
                </div>
              );
            })
          ) : (
            <p className="sec px-card pb-4">There is none yet. The first one comes with the next change.</p>
          )
        }
      </Loaded>
    </Card>
  );
}

const paths = {
  keepFailed: "observability.logs.error-request-logs",
  failed: "observability.logs.error-logs-max-files",
  toFile: "observability.logs.logging-to-file",
  size: "observability.logs.logs-max-total-size-mb",
  prices: "observability.usage.fetch-usage-prices",
};

function LogRows({ data }: { data: Settings }) {
  const { settings } = data;
  const can = useCan();
  const noOwner = useNoOwner();
  const { save } = useSave();
  const change = can("settings", "change");
  const has = (path: string) => settings.some((one) => one.path === path);
  const failed = Number(valueOf(settings, paths.failed));
  const keepFailed = valueOf(settings, paths.keepFailed) === true;
  const size = Number(valueOf(settings, paths.size));
  const toFile = valueOf(settings, paths.toFile) === true;
  const prices = valueOf(settings, paths.prices) === true;
  return (
    <>
      {has(paths.failed) && has(paths.keepFailed) && (
        <Choice
          name="Failed requests"
          text="Kept with their text, which can be private. The oldest go first"
          value={keepFailed ? String(failed) : "off"}
          options={[{ value: "off", label: "Not kept" }, ...sizes(failed, [10, 50, 200], (n) => (n ? `The newest ${n}` : "All of them"))]}
          change={change}
          onChange={(next) => void save(next === "off" ? { [paths.keepFailed]: false } : { [paths.keepFailed]: true, [paths.failed]: Number(next) })}
        />
      )}
      <div className="set">
        <div>
          <span className="b">Answered requests</span>
          <p className="sm sec">{answeredText(data)}</p>
        </div>
      </div>
      {has(paths.size) && has(paths.toFile) && (
        <Choice
          name="Messages of the gateway"
          text="What it says about itself, without texts of requests. The oldest go first"
          value={toFile ? String(size) : "off"}
          options={[{ value: "off", label: "Not in a file" }, ...sizes(size, [10, 50, 200], (n) => (n ? `The newest ${n} MB` : "No limit"))]}
          change={change}
          onChange={(next) => void save(next === "off" ? { [paths.toFile]: false } : { [paths.toFile]: true, [paths.size]: Number(next) })}
        />
      )}
      <div className="set">
        <div>
          <span className="b">History</span>
          <p className="sm sec">Who changed what. The newest 10 MB, the oldest go first</p>
        </div>
      </div>
      <div className="set">
        <div>
          <span className="b">Usage</span>
          <p className="sm sec">By the hour for 8 days, by the day for 400 days</p>
        </div>
      </div>
      {has(paths.prices) && (
        <div className="set" id="prices">
          <div>
            <span className="b">Read price lists every day</span>
            <p className="sm sec">The public lists of OpenRouter, NanoGPT, Venice and OpenUncensored, of those you have an account with. No key is sent</p>
          </div>
          {change && !noOwner ? (
            <Switch label="Read price lists every day" on={prices} onChange={(next) => void save({ [paths.prices]: next })} />
          ) : (
            <span className="sm dim">{prices ? "On" : "Off"}</span>
          )}
        </div>
      )}
    </>
  );
}

type ChoiceProps = { name: string; text: string; value: string; options: { value: string; label: string }[]; change: boolean; onChange: (value: string) => void };

function Choice({ name, text, value, options, change, onChange }: ChoiceProps) {
  return (
    <div className="set wr">
      <div>
        <span className="b">{name}</span>
        <p className="sm sec">{text}</p>
      </div>
      {change ? <Select label={name} className="sm:!w-[190px]" value={value} options={options} onChange={onChange} /> : <span className="sm dim">{options.find((one) => one.value === value)?.label}</span>}
    </div>
  );
}

function PluginRows({ data }: { data: Settings }) {
  const list = data.plugins.filter((one) => one.registered || one.enabled || one.locked);
  if (!list.length) return <p className="sec px-card pb-4">No plugin is installed.</p>;
  return (
    <>
      {!data.plugins_enabled && <p className="sm bad px-card pb-3">Plugins are off as a whole, so none of these runs.</p>}
      {list.map((one) => (
        <PluginRow key={one.id} plugin={one} on={data.plugins_enabled} />
      ))}
    </>
  );
}

function PluginRow({ plugin, on }: { plugin: Plugin; on: boolean }) {
  const can = useCan();
  const readAgain = useReadAgain();
  const confirmed = useConfirmed({ title: `Switch ${plugin.enabled ? "off" : "on"} ${plugin.id}?`, button: plugin.enabled ? "Switch off" : "Switch on" });
  const flip = async (next: boolean) => {
    try {
      if (!(await confirmed.run(() => api.post("/plugins", { id: plugin.id, enabled: next })))) return;
      toast(`${plugin.id} is ${next ? "on" : "off"}`);
    } catch (e) {
      toast({ text: say(e, { plugin_locked: "This plugin is changed in the config file, not here.", plugin_gone: "This plugin is no longer there." }), tone: "warn" });
    } finally {
      void readAgain("settings", "config-versions", "history");
    }
  };
  const works = plugin.enabled && plugin.effective_enabled && on;
  const change = can("settings", "change");
  return (
    <div className="set">
      <div className="[overflow-wrap:anywhere]">
        <span className="b">{plugin.id}</span>
        <p className="sm sec">{pluginText(plugin, on)}</p>
      </div>
      {plugin.locked ? (
        <Status tone={works ? "ok" : "out"}>{works ? "Always on" : "Not running"}</Status>
      ) : change ? (
        <Switch label={plugin.id} on={plugin.enabled} disabled={confirmed.busy} onChange={(next) => void flip(next)} />
      ) : (
        <span className="sm dim">{plugin.enabled ? "On" : "Off"}</span>
      )}
    </div>
  );
}

function VersionCard({ startedAt, onRestart, onUpdate }: { startedAt?: string; onRestart: () => void; onUpdate: () => void }) {
  const me = useMe();
  const now = useNow();
  const locked = useLocked();
  const can = useCan();
  const runs = startedAt ? Math.max(0, (now.getTime() - Date.parse(startedAt)) / 1000) : null;
  return (
    <Card title="Version" id="version">
      <div className="set">
        <div>
          <span className="b">ay-gateway {me?.version}</span>
          {runs !== null && <p className="sm sec">Running for {longSpan(runs)}</p>}
        </div>
        {can("settings", "change") && (
          <Button small disabled={locked} onClick={onRestart}>
            Restart
          </Button>
        )}
      </div>
      <div className="set">
        <div>
          <span className="b">New versions</span>
          <p className="sm sec">The gateway does not look for them itself</p>
        </div>
        <Button small onClick={onUpdate}>
          How to update
        </Button>
      </div>
    </Card>
  );
}
