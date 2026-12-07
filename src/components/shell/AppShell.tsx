import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { MobileNav, TAB_BAR_HEIGHT } from "./MobileNav";
import { AppInstall } from "./AppInstall";
import { CuTaskHost } from "@/components/cu/TaskHost";

export function AppShell({
  children,
  hideTopBar = false,
  sidebarDefaultCollapsed = false,
  noScroll = false,
}: {
  children: ReactNode;
  hideTopBar?: boolean;
  sidebarDefaultCollapsed?: boolean;
  noScroll?: boolean;
}) {
  // An action taken in the request panel re-keys the page under it, so its
  // lists load again and show the change.
  const [contentKey, setContentKey] = useState(0);
  useEffect(() => {
    const h = () => setContentKey((k) => k + 1);
    window.addEventListener("cu-task-done", h);
    return () => window.removeEventListener("cu-task-done", h);
  }, []);
  return (
    <div className="h-dvh flex overflow-hidden app-shell">
      {/* On a phone the sidebar gives way to the tab bar and its drawer. */}
      <div className="hidden md:flex h-full print-hide">
        <Sidebar defaultCollapsed={sidebarDefaultCollapsed} />
      </div>
      <div className="flex-1 flex flex-col min-w-0">
        {!hideTopBar && <div className="print-hide"><TopBar /></div>}
        <main
          className={(noScroll ? "flex-1 overflow-hidden min-h-0" : "scroll-thin flex-1 overflow-auto") + " app-main"}
          style={{ background: "var(--color-zinc-50)", ["--tab-bar" as string]: `${TAB_BAR_HEIGHT}px` }}
        >
          <Fragment key={contentKey}>{children}</Fragment>
        </main>
      </div>
      <div className="print-hide"><CuTaskHost /><MobileNav /><AppInstall /></div>
    </div>
  );
}
