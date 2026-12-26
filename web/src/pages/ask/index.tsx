import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { api } from "@/api/client";
import { ApiError } from "@/api/errors";
import { useConfigFile } from "@/api/gateway";
import { useCan } from "@/api/session";
import { Icon } from "@/components/icon";
import { Button, ButtonLink, IconButton, TextButton } from "@/components/ui/button";
import { Note } from "@/components/ui/note";
import { Skeleton } from "@/components/ui/skeleton";
import { Failed, useSlow } from "@/components/ui/states";
import { count, plural } from "@/lib/format";
import { Boundary } from "@/shell/boundary";
import { type Ask, askStays, ask as slot } from "@/shell/state";
import { ChangeCard } from "./card";
import { ask, chat, type Item, maxQuestion, newChat, type Overview, restore, setDraft, stop } from "./chat";
import { Text } from "./text";
import { inTurns } from "./turns";
import { contextOf, hintsFor, namesOf } from "./words";
import "./ask.css";

type Props = { ask: Ask; onClose: () => void };

/** The Ask AI panel. The shell gives it its place and the first question */
export default function AskPanel(props: Props) {
  const box = useRef<HTMLElement>(null);
  useSheet(box);
  // closed, the focus goes back to where it was, as after a dialog
  const [before] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(
    () => () => {
      if (before?.isConnected && document.activeElement === document.body) before.focus();
    },
    [before],
  );
  return (
    <aside
      className="ai"
      aria-label="Ask AI"
      ref={box}
      onKeyDown={(e) => {
        // a dialog above the panel has its own Escape
        if (e.key === "Escape" && !e.defaultPrevented && box.current?.contains(e.target as Node)) props.onClose();
      }}
    >
      <Boundary>
        <Panel {...props} />
      </Boundary>
    </aside>
  );
}

const small = "(max-width: 640px)";

/** On a phone the panel covers everything, so nothing behind it can be reached */
function useSheet(box: { current: HTMLElement | null }) {
  useEffect(() => {
    const before = document.activeElement;
    const covers = matchMedia(small);
    const behind = [...(box.current?.parentElement?.children ?? [])].filter((one) => one !== box.current);
    const set = () => {
      for (const one of behind) one.toggleAttribute("inert", covers.matches);
    };
    set();
    covers.addEventListener("change", set);
    return () => {
      covers.removeEventListener("change", set);
      for (const one of behind) one.removeAttribute("inert");
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, [box]);
}

function Panel({ ask: { question }, onClose }: Props) {
  const client = useQueryClient();
  const now = chat.use();
  const stays = askStays.use();
  const [path] = useLocation();
  const search = useSearch();
  const overview = useQuery({
    queryKey: ["ask"],
    queryFn: async ({ signal }) => {
      const got = await api.get<Overview>("/ask", { signal });
      await restore(got);
      return got;
    },
    staleTime: 0,
  });
  const ready = overview.data?.state === "ready";
  const started = now.items.length > 0;

  // the role lost the right to ask while the panel was open
  const refused = overview.data?.may_ask === false;
  useEffect(() => {
    if (refused) slot.set({ open: false });
  }, [refused]);

  const send = (text: string) => {
    const names = namesOf({ keys: client.getQueryData(["keys"]), accounts: client.getQueryData(["accounts"]), pools: client.getQueryData(["pools"]) });
    void ask(text, contextOf(path, search, names)).then(() => client.invalidateQueries({ queryKey: ["ask"] }));
  };

  // a question another part of the page opened the panel with
  useEffect(() => {
    if (!question || !overview.isFetched || !slot.get().question) return;
    slot.set({ open: true });
    if (ready && !chat.get().running) {
      if (chat.get().items.length) newChat();
      send(question);
    } else setDraft(question);
  }, [question, overview.isFetched]);

  // the page behind a link is under the panel on a phone
  const onLink = () => {
    if (matchMedia(small).matches) onClose();
  };

  return (
    <>
      <div className="aih">
        <div className="min-w-0 grow">
          <h2>Ask AI</h2>
          {ready && overview.data?.model && <p className="sm dim truncate">{overview.data.model}</p>}
        </div>
        {started && (
          <Button small variant="ghost" disabled={stays} onClick={newChat}>
            New chat
          </Button>
        )}
        <IconButton icon="x" label="Close" variant="ghost" small disabled={stays} onClick={onClose} />
      </div>
      {started ? (
        <Talk items={now.items} running={now.running} onLink={onLink} onAgain={send} />
      ) : (
        <div className="aib">
          <Start overview={overview} onAsk={send} onLink={onLink} />
        </div>
      )}
      {(started || ready) && <Composer overview={overview.data} onSend={send} />}
    </>
  );
}

type StartProps = { overview: ReturnType<typeof useQuery<Overview>>; onAsk: (text: string) => void; onLink: () => void };

function Start({ overview, onAsk, onLink }: StartProps) {
  const can = useCan();
  const { broken } = useConfigFile();
  const slow = useSlow(overview.isPending);
  const { data, error } = overview;
  if (!data) {
    if (error instanceof ApiError && error.status === 404) {
      return <Off title="This gateway has no Ask AI">It comes with a newer version of the gateway.</Off>;
    }
    if (error) return <Failed what="Ask AI" error={error} onRetry={() => void overview.refetch()} />;
    return (
      slow && (
        <>
          <Skeleton width="70%" height={20} />
          <Skeleton />
          <Skeleton width="85%" />
        </>
      )
    );
  }
  // the panel closes right after: nothing to say in between
  if (data.may_ask === false) return null;
  if (data.state !== "ready") {
    const noKey = data.state === "no_key";
    return (
      <Off title={noKey ? "Ask AI has no key" : "Ask AI is not set up yet"}>
        <p>
          {noKey
            ? "The key it used is gone, or it no longer has a pool or accounts chosen one by one. So it can't reach a model."
            : "It answers questions about this gateway and prepares changes, which you accept or not. It needs one of your own keys and a model."}
        </p>
        {data.may_set ? (
          <span className="contents" onClick={onLink}>
            <ButtonLink variant="primary" to="/settings#ai" className="self-start">
              {noKey ? "Pick another key" : "Set it up"}
            </ButtonLink>
          </span>
        ) : (
          <p>An owner can set it up in Settings.</p>
        )}
      </Off>
    );
  }
  return (
    <>
      <p className="text-[17px]/[25px] font-semibold">What do you want to know or change?</p>
      <p className="sec">It sees usage, logs, keys, accounts and settings, as far as you may see them. It never sees a key.</p>
      <div className="mt-1 flex flex-col gap-2">
        {hintsFor(can, broken).map((text) => (
          <button key={text} type="button" className="rd items-center" onClick={() => onAsk(text)} aria-disabled={data.left_today === 0}>
            <span className="grow">{text}</span>
            <Icon name="right" size={14} className="dim" />
          </button>
        ))}
      </div>
    </>
  );
}

function Off({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <p className="text-[17px]/[25px] font-semibold">{title}</p>
      <div className="sec flex flex-col gap-4">{children}</div>
    </>
  );
}

type TalkProps = { items: Item[]; running: boolean; onLink: () => void; onAgain: (text: string) => void };

function Talk({ items, running, onLink, onAgain }: TalkProps) {
  const box = useRef<HTMLDivElement>(null);
  // follows the answer, until someone scrolls up to read
  const follow = useRef(true);
  const n = items.filter((one) => one.type === "question").length;
  useLayoutEffect(() => {
    follow.current = true;
  }, [n]);
  useLayoutEffect(() => {
    if (follow.current) box.current?.scrollTo(0, box.current.scrollHeight);
  }, [items, running]);
  const asked = items.findLast((one) => one.type === "question");
  const last = items.at(-1);
  const thinking = running && (last?.type === "question" || (last?.type === "tool" && last.state !== "started"));
  return (
    <div
      className="aib"
      role="log"
      aria-live="polite"
      // read out once the answer is complete, not word by word
      aria-busy={running}
      tabIndex={0}
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
      }}
    >
      {inTurns(items).map((turn, i, all) => (
        <div key={i} className="contents">
          {turn.question !== undefined && (
            <p className="mee whitespace-pre-wrap">
              <span className="vh">You: </span>
              {turn.question}
            </p>
          )}
          {(turn.answer.length > 0 || (thinking && i === all.length - 1)) && (
            <div className="flex flex-col gap-2.5">
              {turn.answer.map((one, k) => (
                <Entry key={one.type === "card" ? one.card.id : k} one={one} open={running && one === last} onLink={onLink} onAgain={!running && one === last && asked ? () => onAgain(asked.text) : undefined} />
              ))}
              {thinking && i === all.length - 1 && <p className="sm dim">Thinking...</p>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Entry({ one, open, onLink, onAgain }: { one: Item; open: boolean; onLink: () => void; onAgain?: () => void }) {
  switch (one.type) {
    case "tool":
      return (
        <p className="ais sm dim flex items-start gap-[7px]">
          <Icon name="log" size={13} className="mt-[3px] shrink-0" />
          <span>
            {one.says || "Looking something up"}
            {one.state === "failed" && ", which did not work"}
          </span>
        </p>
      );
    case "text":
      return <Text text={one.text} open={open} onLink={onLink} />;
    case "card":
      return <ChangeCard item={one} onLink={onLink} />;
    case "note":
      return <p className="sm dim">{one.text}</p>;
    case "error":
      return (
        <Note tone="out" role="alert">
          <p>{one.message || "This answer did not work."}</p>
          {onAgain && (
            <p className="mt-1">
              <TextButton className="underline" onClick={onAgain}>
                Ask again
              </TextButton>
            </p>
          )}
        </Note>
      );
  }
  return null;
}

function Composer({ overview, onSend }: { overview?: Overview; onSend: (text: string) => void }) {
  const { draft, running, problem } = chat.use();
  const field = useRef<HTMLTextAreaElement>(null);
  const [touch] = useState(() => matchMedia("(pointer: coarse)").matches);
  // on a phone the keyboard would hide the first suggestions
  useEffect(() => {
    if (!touch) field.current?.focus();
  }, [touch]);

  const over = draft.length > maxQuestion;
  const left = overview?.left_today;
  const none = left === 0;
  const may = !running && !over && !none && overview?.state !== "off" && overview?.state !== "no_key";
  const send = () => {
    if (may && draft.trim()) onSend(draft);
  };
  const onKey = (e: KeyboardEvent) => {
    // Enter also ends a word in Japanese or Chinese
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    send();
  };
  const said =
    problem?.text ??
    (over
      ? `This has ${count(draft.length)} characters. ${count(maxQuestion)} is the most.`
      : none
        ? `You asked ${plural(overview!.per_day, "question")} within a day, which is the most this gateway allows. Try again tomorrow.`
        : "");
  return (
    <form
      className="aif"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        send();
      }}
    >
      {said && (
        <p className={problem || over ? "sm bad" : "sm sec"} role="alert">
          {said}
        </p>
      )}
      <div className="aii">
        <textarea
          ref={field}
          rows={2}
          aria-label="Your question"
          placeholder="Ask, or say what to change"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
        />
        {running ? (
          <Button small className="ic" aria-label="Stop" title="Stop" onClick={stop}>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" fill="currentColor">
              <rect x="1" y="1" width="10" height="10" rx="1.5" />
            </svg>
          </Button>
        ) : (
          <IconButton icon="send" label="Send" variant="primary" small type="submit" disabled={!may || !draft.trim()} />
        )}
      </div>
      <p className="sm dim">
        It asks you before every change.
        {left !== undefined && left > 0 && left <= 10 && ` ${plural(left, "question")} left today.`}
      </p>
    </form>
  );
}
