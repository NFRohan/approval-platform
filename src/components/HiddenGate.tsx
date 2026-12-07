// A page in an area switched off (src/lib/features.ts) sends you to the
// dashboard. It renders nothing until it has checked, in the browser, so the
// server's render and the browser's first one agree.
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { routeOff } from "@/lib/features";

export function HiddenGate({ path, children }: { path: string; children: ReactNode }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    if (routeOff(path)) { setOpen(false); void navigate({ to: "/", replace: true }); }
    else setOpen(true);
  }, [path, navigate]);
  return open ? <>{children}</> : null;
}
