// =====================================================================
// The request panel (design v32): a request opens as a task over the list
// it was picked from, with previous/next through that list, instead of
// leaving it. Mounted once in the app shell. It opens on the
// "cu-open-task" event (openTask) and on a plain left click of a request
// link inside the page. A route change closes it; so does an action taken
// in it ("cu-task-done"), which also re-keys the page under it so its
// lists reload.
//
// localStorage "cu-no-taskmodal" = "1" (the browser walks set it) turns it
// off: clicks are left alone and openTask goes to the request's page.
// =====================================================================

import { lazy, Suspense, useEffect, useState } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, ExternalLink, X } from "lucide-react";
import { CuTaskCtx } from "./Task";

// Its own chunk, shared with the /status route: the shell stays light.
const RequestPage = lazy(() => import("./RequestPage").then((m) => ({ default: m.RequestPage })));

const STATUS_HREF = /\/status\/([^/?#]+)/;

function panelOff() {
  try { return localStorage.getItem("cu-no-taskmodal") === "1"; } catch { return false; }
}

export function CuTaskHost() {
  const [id, setId] = useState<string | null>(null);
  // The requests of the list it was opened from, in order, for previous/next.
  const [list, setList] = useState<string[]>([]);
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => { setId(null); }, [path]);

  useEffect(() => {
    const h = (ev: Event) => {
      const sid = (ev as CustomEvent<string>).detail;
      if (!sid) return;
      if (panelOff()) { void navigate({ to: "/status/$submissionId", params: { submissionId: sid } }); return; }
      setList([]);
      setId(sid);
    };
    window.addEventListener("cu-open-task", h);
    return () => window.removeEventListener("cu-open-task", h);
  }, [navigate]);

  useEffect(() => {
    const onClick = (ev: MouseEvent) => {
      if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.defaultPrevented) return;
      if (panelOff()) return;
      // On a request's own page, its links go where they say.
      if (/^\/status\//.test(window.location.pathname)) return;
      const t = ev.target;
      if (!(t instanceof Element)) return;
      let a = t.closest<HTMLAnchorElement>('a[href*="/status/"]');
      // A button, field or label in a row does its own thing.
      const ctl = t.closest("button,[role=button],input,select,textarea,label");
      if (ctl && (!a || a.contains(ctl))) return;
      // A click anywhere on a table row that links to a request opens it.
      if (!a) {
        const tr = t.closest(".app-main tr");
        if (tr) a = tr.querySelector<HTMLAnchorElement>('a[href*="/status/"]');
      }
      if (!a || !a.closest(".app-main,.cu-taskmodal") || a.target === "_blank") return;
      const m = (a.getAttribute("href") || "").match(STATUS_HREF);
      if (!m) return;
      ev.preventDefault();
      ev.stopPropagation();
      // From the page (not a link inside the panel): the page's requests, for previous/next.
      if (!a.closest(".cu-taskmodal")) {
        const ids: string[] = [];
        document.querySelectorAll('.app-main a[href*="/status/"]').forEach((x) => {
          if (x.closest(".cu-taskmodal")) return;
          const k = (x.getAttribute("href") || "").match(STATUS_HREF)?.[1];
          if (k && !ids.includes(k)) ids.push(k);
        });
        setList(ids);
      }
      setId(decodeURIComponent(m[1]));
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    if (!id) return;
    // Escape closes the panel unless a dialog opened from it is on top.
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape" && !document.querySelector("[role=dialog]:not(.cu-taskmodal)")) setId(null);
    };
    const done = () => setId(null);
    window.addEventListener("keydown", key);
    window.addEventListener("cu-task-done", done);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("cu-task-done", done);
      document.body.style.overflow = overflow;
    };
  }, [id]);

  if (!id) return null;
  const i = list.indexOf(id);
  const prev = i > 0 ? list[i - 1] : null;
  const next = i >= 0 && i < list.length - 1 ? list[i + 1] : null;

  return (
    <div className="cu-tm-overlay" onMouseDown={(ev) => { if (ev.target === ev.currentTarget) setId(null); }}>
      <div className="cu-taskmodal" role="dialog" aria-modal="true" aria-label="Request">
        <div className="cu-tm-bar">
          <button type="button" className="cu-tm-btn" disabled={!prev} onClick={() => prev && setId(prev)} aria-label="Previous request" title="Previous">
            <ChevronUp size={16} />
          </button>
          <button type="button" className="cu-tm-btn" disabled={!next} onClick={() => next && setId(next)} aria-label="Next request" title="Next">
            <ChevronDown size={16} />
          </button>
          {i >= 0 && list.length > 1 && <span className="cu-tm-pos">{i + 1} of {list.length}</span>}
          <span style={{ flex: 1 }} />
          <button type="button" className="cu-tm-btn cu-tm-wide" onClick={() => void navigate({ to: "/status/$submissionId", params: { submissionId: id } })} title="Open full page">
            <ExternalLink size={15} />Open
          </button>
          <button type="button" className="cu-tm-btn" onClick={() => setId(null)} aria-label="Close" title="Close">
            <X size={17} />
          </button>
        </div>
        <div className="cu-tm-body app-main scroll-thin">
          <CuTaskCtx.Provider value={id} key={id}>
            <Suspense fallback={<div className="p-10 text-sm text-zinc-500">Loading submission…</div>}>
              <RequestPage submissionId={id} />
            </Suspense>
          </CuTaskCtx.Provider>
        </div>
      </div>
    </div>
  );
}
