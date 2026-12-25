import { type ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";
import { Link } from "wouter";
import { useConfigFile } from "@/api/gateway";
import { Icon } from "@/components/icon";
import { cn } from "@/lib/cn";
import { BrokenBanner } from "./broken";
import { thumb } from "./state";

type Props = {
  title: string;
  sub?: ReactNode;
  /** next to the title: a status */
  mark?: ReactNode;
  /** buttons on the right. On a phone they go below the title, see `main` */
  actions?: ReactNode;
  /** the main button. On a phone it sits above the tab bar */
  main?: ReactNode;
  /** the list this page was opened from */
  back?: { to: string; label: string };
  /** while the config file is broken: the banner, and no button inside works */
  locks?: boolean;
  /** false for a page that says it itself */
  banner?: boolean;
  className?: string;
  children: ReactNode;
};

/** The frame of every page: address title, heading, banner for a broken file */
export function Page({ title, sub, mark, actions, main, back, locks, banner = true, className, children }: Props) {
  const { broken } = useConfigFile();
  const slot = thumb.use();
  useEffect(() => {
    document.title = `${title} - ay-gateway`;
  }, [title]);
  const locked = locks && broken;
  return (
    <div className={cn("flex min-w-0 flex-col gap-5", className)}>
      {back && (
        <Link href={back.to} className="lnk sec st -mb-2 self-start font-medium">
          <Icon name="left" size={14} />
          {back.label}
        </Link>
      )}
      <div className={cn("head", mark && "dt")}>
        <div>
          <div className="flex flex-wrap items-center gap-x-3.5">
            <h1>{title}</h1>
            {mark && <span className="text-[15px]">{mark}</span>}
          </div>
          {sub && <p className="sub">{sub}</p>}
        </div>
        {actions}
        {main && <div className={cn("hm flex gap-2.5", locked && "ro")}>{main}</div>}
      </div>
      {main && slot && createPortal(<div className={cn("contents", locked && "ro")}>{main}</div>, slot)}
      {banner && broken && <BrokenBanner locked={!!locks} />}
      <div className={cn(locked ? "ro" : "contents")}>
        {locked ? <div className="flex min-w-0 flex-col gap-5">{children}</div> : children}
      </div>
    </div>
  );
}

/** True while nothing can be saved because the config file is broken */
export function useLocked() {
  return useConfigFile().broken;
}
