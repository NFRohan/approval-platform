import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { toast } from "sonner";
import { Bell, KeyRound, ShieldCheck, Smartphone } from "lucide-react";
import { canInstall, disablePush, enablePush, install, isIos, isStandalone, onInstallChange, pushState, type PushState } from "@/lib/push-client";
import { testPush } from "@/lib/push-fn";
import {
  changePassword, confirmMfaSetup, disableMfa, mfaStatus, startMfaSetup, type MfaStatus,
} from "@/lib/auth-fn";
import { useCurrentUser } from "@/contexts/CurrentUserContext";
import { PasswordRules } from "@/components/PasswordRules";
import { passwordProblem, PASSWORD_MAX_AGE_DAYS } from "@/lib/password-policy";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button, Card, Field, Notice, Page, Pill, PERMISSION_LABELS, inputStyle } from "@/components/admin/kit";

export const Route = createFileRoute("/account")({
  head: () => ({ meta: [{ title: "Account · Admin Services Portal" }] }),
  component: AccountPage,
});

function AccountPage() {
  const { currentUser, session } = useCurrentUser();
  const router = useRouter();
  const navigate = useNavigate();
  const [mfa, setMfa] = useState<MfaStatus | null>(null);

  useEffect(() => { void mfaStatus().then(setMfa); }, []);

  const must = session?.mustChangePassword === true;

  return (
    <Page
      title="Account"
      intro={session?.canSwitch
        ? "This evaluation's login can act as any of its people. The password and two-step sign-in below belong to the login itself."
        : "Your password, two-step sign-in, and what your roles let you do."}
    >
      {must && (
        <Notice tone="amber">
          Choose a new password before going on — either this is your first sign-in, or your password is
          more than {PASSWORD_MAX_AGE_DAYS} days old.
        </Notice>
      )}
      {session?.mfaSetupRequired && (
        <Notice tone="amber">
          Your organisation requires two-step sign-in to administer accounts, roles or the org chart.
          Until you set it up, those permissions are held back.
        </Notice>
      )}

      {!must && (
        <Card title="Who you are">
          <div className="flex flex-col gap-2" style={{ fontSize: 13.5, color: "#27272A" }}>
            <div><span style={{ color: "#6B6B76" }}>Signed in as</span> <strong>{session?.username}</strong></div>
            {currentUser.employee_id && (
              <div>
                <span style={{ color: "#6B6B76" }}>{session?.canSwitch ? "Acting as" : "Employee"}</span>{" "}
                <strong>{currentUser.name}</strong> · {currentUser.designation} · {currentUser.employee_id}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5" style={{ marginTop: 4 }} data-testid="my-permissions">
              {currentUser.permissions.length === 0
                ? <span style={{ color: "#6B6B76" }}>No administrative permissions — raise and approve requests.</span>
                : currentUser.permissions.map((p) => <Pill key={p} tone="brand">{PERMISSION_LABELS[p] ?? p}</Pill>)}
            </div>
          </div>
        </Card>
      )}

      {!must && <DeviceCard />}

      {mfa?.directory ? (
        <Card title="Password">
          <p style={{ fontSize: 13, color: "#3F3F46", margin: 0 }}>
            You sign in with your directory password. Change it the way your organisation changes it.
          </p>
        </Card>
      ) : must ? (
        // A password that must change before going on stays open on the page.
        <PasswordCard
          username={session?.username ?? ""}
          onChanged={async () => {
            await router.invalidate();
            if (must) navigate({ to: session?.isStaff ? "/staff" : "/" });
          }}
        />
      ) : (
        // Otherwise it is a row with a button; the form opens in a dialog.
        <PasswordLauncher username={session?.username ?? ""} onChanged={async () => { await router.invalidate(); }} />
      )}

      {!must && mfa && (
        <MfaCard status={mfa} username={session?.username ?? ""} onChange={async () => {
          setMfa(await mfaStatus());
          await router.invalidate();
        }} />
      )}
    </Page>
  );
}

function PasswordLauncher({ username, onChanged }: { username: string; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rd-row-card" style={{ background: "#FFFFFF", borderRadius: 20, padding: "18px 20px", display: "flex", alignItems: "center", gap: 14, boxShadow: "0 1px 2px rgba(40,16,27,.04),0 8px 24px -12px rgba(40,16,27,.08)" }}>
      <span style={{ width: 40, height: 40, borderRadius: 12, background: "#EEF4FB", color: "#3F3F46", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <KeyRound size={18} />
      </span>
      <span className="flex flex-col" style={{ flex: 1, gap: 2 }}>
        <span style={{ fontSize: 15, fontWeight: 600, color: "#0F0F12" }}>Password</span>
      </span>
      <button type="button" onClick={() => setOpen(true)} className="rd-btn-secondary"
        style={{ height: 38, padding: "0 16px", borderRadius: 10, fontSize: 13.5, fontWeight: 500, cursor: "pointer" }}>
        Change password
      </button>
      {/* .pw-modal strips the card chrome from the PasswordCard inside. */}
      <Dialog open={open} onOpenChange={(v) => setOpen(!!v)}>
        <DialogContent className="deleg-modal pw-modal" style={{ maxWidth: 520, borderRadius: 20, border: 0, maxHeight: "calc(100vh - 48px)", overflowY: "auto" }}>
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription>{null}</DialogDescription>
          </DialogHeader>
          <PasswordCard username={username} onChanged={async () => { setOpen(false); await onChanged(); }} />
        </DialogContent>
      </Dialog>
    </section>
  );
}

function PasswordCard({ username, onChanged }: { username: string; onChanged: () => Promise<void> }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (next !== again) return setError("Those two passwords are not the same.");
    const problem = passwordProblem(next, username);
    if (problem) return setError(problem);
    setBusy(true);
    const r = await changePassword({ data: { current, next } });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "Could not change it.");
    setCurrent(""); setNext(""); setAgain("");
    toast.success("Password changed");
    await onChanged();
  }

  return (
    <Card title={<span className="inline-flex items-center gap-2"><KeyRound size={15} /> Password</span>}>
      <form onSubmit={save} className="flex flex-col gap-3.5" style={{ maxWidth: 420 }}>
        <Field label="Current password">
          <input name="current" type="password" autoComplete="current-password" style={inputStyle} value={current} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label="New password">
          <input name="next" type="password" autoComplete="new-password" style={inputStyle} value={next} onChange={(e) => setNext(e.target.value)} />
        </Field>
        <Field label="Confirm new password">
          <input name="again" type="password" autoComplete="new-password" style={inputStyle} value={again} onChange={(e) => setAgain(e.target.value)} />
        </Field>
        <PasswordRules password={next} username={username} />
        {error && <Notice tone="red">{error}</Notice>}
        <div><Button type="submit" tone="brand" busy={busy}>Change password</Button></div>
      </form>
    </Card>
  );
}

function MfaCard({ status, username, onChange }: { status: MfaStatus; username: string; onChange: () => Promise<void> }) {
  const [setup, setSetup] = useState<{ secret: string; url: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function begin() {
    setError(null);
    setBusy(true);
    const r = await startMfaSetup();
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setSetup({ secret: r.secret, url: r.url });
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const r = await confirmMfaSetup({ data: { code } });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "That code is not right.");
    setSetup(null); setCode("");
    toast.success("Two-step sign-in is on");
    await onChange();
  }

  async function turnOff(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const r = await disableMfa({ data: { code } });
    setBusy(false);
    if (!r.ok) return setError(r.error ?? "That code is not right.");
    setCode("");
    toast.success("Two-step sign-in is off");
    await onChange();
  }

  return (
    <Card
      title={<span className="inline-flex items-center gap-2"><ShieldCheck size={15} /> Two-step sign-in</span>}
      aside={status.enabled ? <Pill tone="green">On</Pill> : <Pill>Off</Pill>}
    >
      {status.enabled ? (
        <form onSubmit={turnOff} className="flex flex-col gap-3" style={{ maxWidth: 420 }}>
          <p style={{ fontSize: 13, color: "#3F3F46", margin: 0 }}>
            Signing in as {username} asks for a code from your authenticator app. To turn it off, or to move it to
            another phone, enter a current code.
          </p>
          <Field label="Code">
            <input name="code" inputMode="numeric" autoComplete="one-time-code" style={inputStyle} value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          {error && <Notice tone="red">{error}</Notice>}
          <div><Button type="submit" tone="danger" busy={busy}>Turn off</Button></div>
        </form>
      ) : setup ? (
        <form onSubmit={confirm} className="flex flex-col gap-3">
          <p style={{ fontSize: 13, color: "#3F3F46", margin: 0 }}>
            Scan this with an authenticator app (Microsoft Authenticator, Google Authenticator, 1Password…),
            then enter the six-digit code it shows.
          </p>
          <div className="flex items-start gap-5 flex-wrap">
            <div style={{ padding: 10, background: "#fff", border: "1px solid #EAEAEC", borderRadius: 8 }}>
              <QRCodeSVG value={setup.url} size={164} />
            </div>
            <div style={{ fontSize: 12, color: "#6B6B76", maxWidth: 260 }}>
              Can't scan? Enter this key by hand:
              <code data-testid="mfa-secret" style={{ display: "block", marginTop: 6, fontSize: 13, color: "#0F0F12", wordBreak: "break-all", letterSpacing: "0.05em" }}>
                {setup.secret}
              </code>
            </div>
          </div>
          <div style={{ maxWidth: 260 }}>
            <Field label="Code from the app">
              <input name="code" inputMode="numeric" autoComplete="one-time-code" style={inputStyle} value={code} onChange={(e) => setCode(e.target.value)} />
            </Field>
          </div>
          {error && <Notice tone="red">{error}</Notice>}
          <div className="flex gap-2">
            <Button type="submit" tone="brand" busy={busy}>Turn on</Button>
            <Button onClick={() => { setSetup(null); setCode(""); }}>Cancel</Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <p style={{ fontSize: 13, color: "#3F3F46", margin: 0 }}>
            {status.required && " Your organisation requires it for your administrative roles."}
          </p>
          {error && <Notice tone="red">{error}</Notice>}
          <div><Button tone="brand" busy={busy} onClick={begin}>Set up two-step sign-in</Button></div>
        </div>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------
// This phone or computer: the app installed, and notifications on it.
// ---------------------------------------------------------------------
function DeviceCard() {
  const [state, setState] = useState<PushState | null>(null);
  const [installable, setInstallable] = useState(false);
  const [busy, setBusy] = useState(false);
  const refresh = async () => { setState(await pushState().catch(() => "unsupported" as const)); setInstallable(canInstall()); };
  useEffect(() => { void refresh(); return onInstallChange(() => setInstallable(canInstall())); }, []);

  const WORD: Record<PushState, { tone: "green" | "zinc" | "red" | "amber"; text: string }> = {
    on: { tone: "green", text: "On" }, off: { tone: "zinc", text: "Off" }, blocked: { tone: "amber", text: "Blocked" }, unsupported: { tone: "amber", text: "Not here" },
  };
  return (
    <Card
      title={<span className="inline-flex items-center gap-2"><Smartphone size={15} /> This phone or computer</span>}
      aside={state ? <Pill tone={WORD[state].tone}>Notifications {WORD[state].text.toLowerCase()}</Pill> : undefined}
    >
      <div className="flex flex-col gap-3" style={{ fontSize: 13, color: "#3F3F46" }} data-testid="device-card">
        <p style={{ margin: 0 }}>
          {isStandalone() ? "This is the installed app." : null}
        </p>
        {state === "blocked" && <Notice tone="zinc">Notifications are blocked for this site. Allow them in the browser's settings, then turn them on here.</Notice>}
        {state === "unsupported" && (
          <Notice tone="amber">{isIos() && !isStandalone()
            ? "On an iPhone: tap Share, then Add to Home Screen, open the app from there, and turn notifications on in this card."
            : "This browser cannot show notifications."}</Notice>
        )}
        <div className="flex gap-2 flex-wrap">
          {installable && !isStandalone() && (
            <Button onClick={async () => { if (await install()) toast.success("Installed — open it from the home screen"); }}>Install the app</Button>
          )}
          {state === "off" && (
            <Button tone="brand" busy={busy} onClick={async () => {
              setBusy(true);
              const r = await enablePush();
              setBusy(false);
              if (r.ok) toast.success("Notifications are on for this device"); else toast.error(r.error ?? "That did not work");
              await refresh();
            }}><Bell size={13} /> Turn on notifications</Button>
          )}
          {state === "on" && (
            <>
              <Button busy={busy} onClick={async () => {
                setBusy(true);
                const r = await testPush();
                setBusy(false);
                if (r.ok && r.sent) toast.success("Sent — it should arrive in a moment");
                else toast.error(r.ok ? "No device took it; turn notifications off and on again" : r.error);
              }}>Send a test</Button>
              <Button onClick={async () => { await disablePush(); toast.success("Notifications are off for this device"); await refresh(); }}>Turn off</Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}
