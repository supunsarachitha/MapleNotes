import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppShell } from "./components/AppShell";
import { BrandMark } from "./components/BrandMark";
import { ConfirmationPrompt } from "./components/ConfirmIdentityDialog";
import { LazyPageFrame, lazyPage } from "./components/LazyPage";
import { Button, Spinner } from "./components/ui";
import { api, ENROLMENT_REQUIRED_EVENT } from "./lib/api";
import { useAppearance } from "./lib/appearance";
import { applyBranding, useBranding } from "./lib/branding";
import { useConversionRunner } from "./lib/conversion";
import { e2ee, useEndToEndKeys } from "./lib/e2ee";
import { onFirstWorkerControl, registerServiceWorker } from "./lib/mediaWorker";
import { forgetMode, TrustedModeContext, useTrustedMode } from "./lib/modeRecord";
import { setContentSession } from "./lib/noteCrypto";
import { useOffline } from "./lib/offline";
import { forgetCopy, setCopyOwner } from "./lib/noteCopy";
import { setOutboxOwner } from "./lib/outbox";
import { hasWebCrypto } from "./lib/secureContext";
import { queryKeys, useAuthStatus, useSignedOut } from "./lib/queries";
import { useLocation } from "./lib/router";
import { AuthPage } from "./pages/AuthPage";
import { EnrolmentPage } from "./pages/EnrolmentPage";
import { ArchivePage, HomePage } from "./pages/HomePage";
import { RecoverPage } from "./pages/RecoverPage";
import { RemindersPage } from "./pages/RemindersPage";
import { TagsPage } from "./pages/TagsPage";
import { QuickNotesPage } from "./pages/QuickNotesPage";
import { TodoPage } from "./pages/TodoPage";
import { TrashPage } from "./pages/TrashPage";
import { UnlockPage } from "./pages/UnlockPage";

// Pages with the most code that are not the first screen: loaded on first use (see vite.config.ts).
const SettingsPage = lazyPage(() => import("./pages/SettingsPage").then((m) => m.SettingsPage));
const BudgetsPage = lazyPage(() => import("./pages/BudgetsPage").then((m) => m.BudgetsPage));
const HabitsPage = lazyPage(() => import("./pages/HabitsPage").then((m) => m.HabitsPage));
const HelpPage = lazyPage(() => import("./pages/HelpPage").then((m) => m.HelpPage));
const LAZY_ROUTES = ["settings", "budgets", "habits", "help"];

function FullScreen({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-stone-100 p-4 text-center text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      <BrandMark className="size-12" />
      {children}
    </main>
  );
}

/**
 * Shown instead of the app when the server says an account has no end-to-end key although this browser last saw it in
 * end-to-end mode. That is what turning end-to-end encryption off on another device looks like, but also what a
 * compromised server would do to make the app send new notes unencrypted, so the owner confirms before writing anything.
 */
function EndToEndGone({ userId }: { userId: string }) {
  const { appName } = useBranding();
  const signedOut = useSignedOut();
  return (
    <div role="alertdialog" aria-labelledby="e2ee-gone-title" className="flex max-w-md flex-col gap-3 text-left">
      <h1 id="e2ee-gone-title" className="text-center text-xl font-semibold">
        End-to-end encryption is off
      </h1>
      <p className="text-sm text-stone-600 dark:text-stone-300">
        The server says this account no longer uses end-to-end encryption, so from now on {appName} would send what you
        write without encrypting it in your browser. This browser last saw the account end-to-end encrypted.
      </p>
      <p className="text-sm text-stone-600 dark:text-stone-300">
        If you turned it off on another device, continue. If you did not, do not write anything: your server may have
        been tampered with. Sign out and tell its administrator.
      </p>
      <div className="flex justify-center gap-2">
        <Button
          onClick={() => {
            forgetMode(userId);
            window.location.reload();
          }}
        >
          I turned it off
        </Button>
        <Button variant="secondary" onClick={() => void api.logout().finally(signedOut)}>
          Sign out
        </Button>
      </div>
    </div>
  );
}

/** Shown instead of the app on a plain-HTTP page, where the browser offers no Web Crypto (see lib/secureContext.ts). */
function InsecureConnection() {
  const port = window.location.port ? `:${window.location.port}` : "";
  const { appName } = useBranding();
  return (
    <div className="flex max-w-md flex-col gap-3 text-left">
      <h1 className="text-center text-xl font-semibold">{appName} needs a secure connection</h1>
      <p className="text-sm text-stone-600 dark:text-stone-300">
        This page was opened over plain HTTP at <strong>{window.location.host}</strong>. {appName} encrypts your password
        and notes in your browser, and browsers only allow that on HTTPS pages, or on the server itself as{" "}
        <code>localhost</code>. So signing in cannot work at this address.
      </p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-stone-600 dark:text-stone-300">
        <li>
          Open {appName} through <strong>HTTPS</strong>, for example behind a reverse proxy such as Caddy, Nginx Proxy
          Manager or Traefik (the project's documentation, docs/reverse-proxy.md, shows complete setups).
        </li>
        <li>
          Or, on the computer running it, open <code>http://localhost{port}</code>.
        </li>
      </ul>
    </div>
  );
}

/**
 * How long the app may wait at start (the sign-in status, an end-to-end key) before it says it cannot reach the
 * server: a network that neither answers nor fails would otherwise leave a spinner that looks like a launch screen.
 */
export const STARTUP_WAIT_MS = 8_000;

/** True once `waiting` has stayed true for `ms`; false again as soon as it stops. */
function useWaitedLong(waiting: boolean, ms: number): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    if (!waiting) {
      setLong(false);
      return;
    }
    const timer = setTimeout(() => setLong(true), ms);
    return () => clearTimeout(timer);
  }, [waiting, ms]);
  return waiting && long;
}

/** Shown when the app opens without a connection and has nothing saved to show. */
function CannotReachServer({ offline, onRetry }: { offline: boolean; onRetry: () => void }) {
  const { appName } = useBranding();
  return (
    <>
      <p>{offline ? "You are offline." : `${appName} cannot reach its server right now.`}</p>
      {offline && (
        <p className="max-w-md text-sm text-stone-600 dark:text-stone-300">
          Notes you read recently open without a connection only on a device where you signed in with “Keep me signed
          in”.
        </p>
      )}
      <Button variant="secondary" className="h-11 min-w-32" onClick={onRetry}>
        Try again
      </Button>
    </>
  );
}

/** The start-up spinner, which turns into CannotReachServer when the start takes longer than STARTUP_WAIT_MS. */
function Starting({ waitedLong, offline }: { waitedLong: boolean; offline: boolean }) {
  return (
    <FullScreen>
      {waitedLong ? (
        <CannotReachServer offline={offline} onRetry={() => window.location.reload()} />
      ) : (
        <Spinner className="size-6 text-maple-600" />
      )}
    </FullScreen>
  );
}

/**
 * Chooses between the sign-in screens, the unlock screen (end-to-end accounts whose key this browser does not hold)
 * and the app, then routes within the app.
 */
export function App() {
  const status = useAuthStatus();
  const { path } = useLocation();
  const user = status.data?.user ?? null;
  useAppearance(user?.preferences.theme, user?.preferences.accent);
  const branding = useBranding();
  const { appName, iconUrl } = branding;
  useEffect(() => applyBranding({ appName, iconUrl }), [appName, iconUrl]);
  const keys = useEndToEndKeys(user);
  const signedOut = status.data !== undefined && !status.data.user;
  const client = useQueryClient();
  const offline = useOffline();
  const waitedLong = useWaitedLong(status.isPending || (user !== null && keys.status === "checking"), STARTUP_WAIT_MS);

  // The mode this browser encrypts for: the server's word is not enough to leave end-to-end mode (lib/modeRecord.ts).
  const trusted = useTrustedMode(user, keys);

  // A session the server restricts until the account sets up a second factor reaches nothing but that set-up.
  const enrolling = user?.secondFactorEnrolmentRequired === true;

  // Converts existing content to or from end-to-end encryption while the app is open (lib/conversion.ts).
  useConversionRunner(user, keys.status === "unlocked" && !enrolling, trusted?.mode);

  // The server can start requiring a second factor while the app is open (an administrator changed the rule): a refused
  // request fetches the account again, which then shows the set-up screen.
  useEffect(() => {
    const refetch = () => void client.invalidateQueries({ queryKey: queryKeys.status });
    window.addEventListener(ENROLMENT_REQUIRED_EVENT, refetch);
    return () => window.removeEventListener(ENROLMENT_REQUIRED_EVENT, refetch);
  }, [client]);

  // A key saved during a session that has ended cannot be opened any more; remove it.
  useEffect(() => {
    if (!signedOut) return;
    setContentSession(null);
    setOutboxOwner(null);
    // The server says no one is signed in here (the session ended): the copy of every note goes, as the worker's do.
    setCopyOwner(null);
    void forgetCopy();
    void e2ee.forget();
  }, [signedOut]);

  // The service worker saves what the account reads for offline use (src/sw/offline.ts). When it first takes over, the
  // status is fetched again through it, which tells it whose reads to keep, and then everything shown, to save it.
  useEffect(() => {
    registerServiceWorker();
    return onFirstWorkerControl(() => {
      void client
        .refetchQueries({ queryKey: queryKeys.status })
        .then(() => client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "auth" }));
    });
  }, [client]);

  // Unlocking offline needs the password settings and the wrapped key, which a session that restored its key never
  // asks for: fetch them once per visit, through the worker, which keeps them when this device keeps notes.
  const unlockSaved = useRef<string | null>(null);
  const keepsNotes =
    status.data?.sessionPersistent === true && user?.hasEndToEndKey === true && keys.status === "unlocked" && !enrolling;
  useEffect(() => {
    if (!keepsNotes || !user || offline || unlockSaved.current === user.id) return;
    unlockSaved.current = user.id;
    void Promise.allSettled([api.prelogin(user.username), api.e2ee.key()]);
  }, [keepsNotes, user, offline]);

  if (!hasWebCrypto()) {
    return (
      <FullScreen>
        <InsecureConnection />
      </FullScreen>
    );
  }

  if (status.isPending) {
    return <Starting waitedLong={waitedLong} offline={offline} />;
  }

  if (status.isError) {
    return (
      <FullScreen>
        <CannotReachServer offline={offline} onRetry={() => void status.refetch()} />
      </FullScreen>
    );
  }

  const { setupRequired, registrationOpen } = status.data;
  // Reachable signed in or out: finishing a reset signs in, and the new recovery key must stay on screen until saved.
  if (path === "/recover" && !setupRequired) {
    return <RecoverPage />;
  }

  if (!user) {
    const mode = setupRequired ? "setup" : path === "/register" && registrationOpen ? "register" : "login";
    return <AuthPage mode={mode} registrationOpen={registrationOpen} />;
  }

  // Before the unlock screen: the end-to-end key cannot be fetched from a restricted session anyway.
  if (enrolling) {
    return (
      <>
        <EnrolmentPage user={user} />
        <ConfirmationPrompt user={user} />
      </>
    );
  }

  if (keys.status === "checking") {
    return <Starting waitedLong={waitedLong} offline={offline} />;
  }

  if (keys.status === "locked") {
    return <UnlockPage user={user} />;
  }

  // Set while rendering, not in an effect: the note lists below start loading in their own effects, which run
  // before this component's, and must already encrypt and decrypt for this account. The assignment is idempotent.
  if (trusted?.warning === "key-missing") {
    setContentSession(null); // nothing is written until the owner confirms
    return (
      <FullScreen>
        <EndToEndGone userId={user.id} />
      </FullScreen>
    );
  }

  setContentSession({ userId: user.id, mode: trusted?.mode ?? user.encryptionMode, keys: keys.status === "unlocked" ? keys.keys : null });
  // Only a device that keeps notes for offline reading keeps changes made offline, under the same rules.
  setOutboxOwner({ userId: user.id, keepsNotes: status.data.sessionPersistent === true });
  // The same rules decide whether this device keeps a copy of every note (lib/noteCopy.ts), with its own switch.
  setCopyOwner({
    userId: user.id,
    username: user.username,
    mode: user.encryptionMode,
    persistent: status.data.sessionPersistent === true,
    labelsOn: user.preferences.labels,
  });

  return (
    <TrustedModeContext.Provider value={trusted}>
      <AppShell user={user}>
        <LazyPageFrame page={LAZY_ROUTES.find((route) => path === `/${route}` || path.startsWith(`/${route}/`)) ?? "app"}>
          {path === "/archive" ? (
            <ArchivePage />
          ) : path === "/settings" || path.startsWith("/settings/") ? (
            <SettingsPage user={user} />
          ) : path === "/trash" ? (
            <TrashPage />
          ) : path === "/todo" ? (
            <TodoPage />
          ) : path === "/quick" ? (
            <QuickNotesPage />
          ) : path === "/habits" ? (
            <HabitsPage />
          ) : path === "/budgets" || path.startsWith("/budgets/") ? (
            <BudgetsPage />
          ) : path === "/reminders" ? (
            <RemindersPage />
          ) : path === "/tags" ? (
            <TagsPage />
          ) : path === "/help" ? (
            <HelpPage />
          ) : (
            <HomePage />
          )}
        </LazyPageFrame>
      </AppShell>
      <ConfirmationPrompt user={user} />
    </TrustedModeContext.Provider>
  );
}
