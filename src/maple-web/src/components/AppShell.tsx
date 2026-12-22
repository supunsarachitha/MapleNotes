import * as Dialog from "@radix-ui/react-dialog";
import { LeaveDialog } from "./LeaveDialog";
import { calendarDay, localDateKey, setTimeZone } from "../lib/dates";
import { CloudOff, EyeOff, Home, LogOut, Menu, Search, Settings, X } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../lib/api";
import { useBranding } from "../lib/branding";
import { useEnabledKinds } from "../lib/kinds";
import { MENU_INFO, menuOrder, type MenuItemId } from "../lib/menu";
import { onlineAddress, serverUnreachable, useOffline } from "../lib/offline";
import { usePendingCount } from "../lib/outbox";
import { useNoteCopySync } from "../lib/noteCopySync";
import { useCopyState } from "../lib/noteCopy";
import { useOutboxSync } from "../lib/outboxSync";
import { usePreferences } from "../lib/preferences";
import { useAuthStatus, useLabels, useSignedOut, useTags } from "../lib/queries";
import { Link, navigate, useLocation, useStayOnHome, type Location } from "../lib/router";
import type { User } from "../lib/types";
import { Calendar } from "./Calendar";
import { ConfirmDialog } from "./ConfirmDialog";
import { BrandMark } from "./BrandMark";
import { LabelDot } from "./Labels";
import { BackupBanner } from "./BackupBanner";
import { SignInNotices } from "./SignInNotices";
import { useToast } from "./Toaster";
import { IconButton, cn } from "./ui";

function NavLink({ href, icon: Icon, children, active, onNavigate }: {
  href: string;
  icon: typeof Home;
  children: ReactNode;
  active: boolean;
  onNavigate?: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-(--menu-row) items-center gap-3 rounded-xl px-3 text-(length:--menu-text) font-medium transition-colors",
        active
          ? "bg-maple-50 text-maple-700 dark:bg-maple-600/15 dark:text-maple-400"
          : "text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800",
      )}
    >
      <Icon className="size-(--menu-icon) shrink-0" aria-hidden="true" />
      {children}
    </Link>
  );
}

/** Whether a menu item is the page being shown. */
function isActive(item: MenuItemId, { path, params }: Location): boolean {
  const filtered = ["tag", "q", "day", "label"].some((name) => params.has(name));
  switch (item) {
    case "home":
      return path === "/" && !filtered;
    case "tags":
      return path === "/tags" || (path === "/" && params.has("tag"));
    case "budgets":
      return path === "/budgets" || path.startsWith("/budgets/");
    default:
      return path === MENU_INFO[item].href;
  }
}

/** The account's labels with how many notes carry each, under the menu; each lists its notes. */
function LabelLinks({ onNavigate }: { onNavigate?: () => void }) {
  const { params } = useLocation();
  const labels = useLabels(useEnabledKinds());
  if (!labels.data || labels.data.length === 0) return null;
  const active = params.get("label");
  return (
    <nav aria-label="Labels" className="flex flex-col gap-0.5">
      <h2 className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">Labels</h2>
      {labels.data.map((label) => (
        <Link
          key={label.id}
          href={`/?label=${encodeURIComponent(label.id)}`}
          onClick={onNavigate}
          aria-current={active === label.id ? "page" : undefined}
          className={cn(
            "flex min-h-9 items-center gap-3 rounded-xl px-3 text-sm transition-colors",
            active === label.id
              ? "bg-maple-50 font-medium text-maple-700 dark:bg-maple-600/15 dark:text-maple-400"
              : "text-stone-700 hover:bg-stone-100 dark:text-stone-200 dark:hover:bg-stone-800",
          )}
        >
          <LabelDot color={label.color} className="ml-1 size-3" />
          <span className="min-w-0 flex-1 truncate">{label.name}</span>
          {label.hideNotes && <EyeOff className="size-3.5 shrink-0 text-stone-400" aria-label="hidden from Home and Quick notes" />}
          {label.noteCount > 0 && <span className="text-xs text-stone-400">{label.noteCount}</span>}
        </Link>
      ))}
    </nav>
  );
}

function SearchBox({ onNavigate }: { onNavigate?: () => void }) {
  const { params } = useLocation();
  const [value, setValue] = useState(params.get("q") ?? "");

  function submit(event: FormEvent) {
    event.preventDefault();
    const q = value.trim();
    navigate(q ? `/?q=${encodeURIComponent(q)}` : "/");
    onNavigate?.();
  }

  return (
    <form role="search" onSubmit={submit} className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        placeholder="Search notes"
        aria-label="Search notes"
        className="h-10 w-full rounded-full border border-stone-200 bg-stone-50 pl-9 pr-3 text-sm outline-none focus:border-maple-500 focus:bg-white dark:border-stone-700 dark:bg-stone-800 dark:focus:bg-stone-900"
      />
    </form>
  );
}

function Sidebar({ user, onNavigate }: { user: User; onNavigate?: () => void }) {
  const location = useLocation();
  const preferences = usePreferences();
  const tags = useTags(useEnabledKinds(), preferences.tags);
  const signedOut = useSignedOut();
  const { appName } = useBranding();
  const toast = useToast();
  const items = menuOrder(preferences.menuOrder).filter((item) => MENU_INFO[item].shown(preferences));
  const pending = usePendingCount();
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);

  async function signOut() {
    setConfirmingSignOut(false);
    try {
      await api.logout();
      navigate("/", { replace: true });
      signedOut();
    } catch {
      toast.error("Could not sign out. Please try again.");
    }
  }

  return (
    <div className="flex h-full flex-col" data-menu={preferences.menuTextSize.toLowerCase()}>
      <div className="flex flex-col gap-4 p-4 pb-3 short:gap-3 short:pb-2">
        <Link href="/" onClick={onNavigate} className="flex min-w-0 items-center gap-3 px-1">
          <BrandMark className="size-9 shrink-0" />
          <span className="truncate text-lg font-semibold tracking-tight">{appName}</span>
        </Link>

        <SearchBox onNavigate={onNavigate} />
      </div>

      {/* The menu and the calendar scroll when the window is too short for them; the account row below always shows. */}
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-1 short:gap-2">
        <nav aria-label="Main" className="flex flex-col gap-1 short:gap-0">
          {items.map((item) => {
            const { label, href, icon } = MENU_INFO[item];
            return (
              <NavLink key={item} href={href} icon={icon} active={isActive(item, location)} onNavigate={onNavigate}>
                {label}
                {item === "tags" && tags.data && tags.data.length > 0 && (
                  <span className="ml-auto text-xs font-normal text-stone-400">{tags.data.length}</span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {preferences.labels && <LabelLinks onNavigate={onNavigate} />}

        {preferences.calendar && <Calendar onNavigate={onNavigate} />}
      </div>

      <div className="mx-4 mb-4 mt-3 flex items-center gap-3 border-t border-stone-200 pt-4 short:mb-3 short:mt-2 short:pt-3 dark:border-stone-800">
        <div
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-maple-100 text-sm font-semibold uppercase text-maple-700 dark:bg-maple-600/20 dark:text-maple-400"
        >
          {user.displayName.slice(0, 1)}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{user.displayName}</p>
          <p className="truncate text-xs text-stone-500 dark:text-stone-400">@{user.username}</p>
        </div>
        <IconButton label="Sign out" onClick={() => (pending > 0 ? setConfirmingSignOut(true) : void signOut())}>
          <LogOut className="size-5" />
        </IconButton>
      </div>
      <ConfirmDialog
        open={confirmingSignOut}
        onOpenChange={setConfirmingSignOut}
        title="Sign out and lose unsaved changes?"
        description={`Changes to ${pending === 1 ? "1 note" : `${pending} notes`} made offline have not reached the server yet. Signing out deletes them from this device. To keep them, stay signed in until you are back online.`}
        confirmLabel="Sign out anyway"
        onConfirm={() => void signOut()}
      />
    </div>
  );
}

/**
 * Says that the notes shown are copies saved on this device, and what happens to changes: kept here and saved later
 * on a device that keeps notes (lib/outbox.ts), otherwise they need a connection. Also says when changes made offline
 * are still waiting.
 */
function OfflineNotice() {
  const offline = useOffline();
  const pending = usePendingCount();
  const keepsChanges = useAuthStatus().data?.sessionPersistent === true;
  const copy = useCopyState();
  if (!offline && pending === 0) return null;
  // With every note kept on this device (lib/noteCopy.ts), all of them can be read and searched.
  const readable =
    copy.active && copy.complete ? "Every note is saved on this device, so you can read and search all of them." : "You can read notes you opened recently on this device.";
  const waiting = pending === 1 ? "1 note has changes waiting to be saved." : `${pending} notes have changes waiting to be saved.`;
  return (
    <p
      role="status"
      className="mb-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200"
    >
      <CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        {!offline
          ? `Saving changes made offline. ${waiting}`
          : keepsChanges
            ? `You are offline. ${readable} New notes, edits, pinning, archiving and the trash are kept here and saved when you are back online.${pending > 0 ? ` ${waiting}` : ""}`
            : "You are offline. You can read notes you opened recently on this device; changes cannot be saved until you are back online."}
        {offline && serverUnreachable() && (
          <>
            {" "}
            Your device is online but your server did not answer. If a sign-in page in front of it has expired, open it
            from the server:{" "}
            <a href={onlineAddress()} className="inline-flex min-h-11 items-center font-medium underline underline-offset-2">
              Sign in again
            </a>
          </>
        )}
      </span>
    </p>
  );
}

/** Formats today's date in the account's time zone: long on wide screens, short on phones. */
function todayText(now: Date) {
  const day = calendarDay(now);
  return {
    long: day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }),
    short: day.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }),
  };
}

/** Today's date, at the right of the title bar on phones and at the top right of the page on wide screens. */
function TodayDate({ className }: { className?: string }) {
  const [now, setNow] = useState(() => new Date());
  // Checked every minute, so the date turns over at midnight while the app stays open.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const { long, short } = todayText(now);
  return (
    <time
      dateTime={localDateKey(calendarDay(now))}
      title={long}
      className={cn("shrink-0 whitespace-nowrap text-sm font-medium text-maple-700 dark:text-maple-400", className)}
    >
      <span className="sm:hidden" aria-hidden="true">{short}</span>
      <span className="max-sm:sr-only">{long}</span>
    </time>
  );
}

/** The gear that opens Settings, after the date. Marked while Settings, or the trash reached from it, shows. */
function SettingsButton({ className }: { className?: string }) {
  const { path } = useLocation();
  const active = path === "/settings" || path.startsWith("/settings/") || path === "/trash";
  return (
    <Link
      href="/settings"
      aria-label="Settings"
      title="Settings"
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-maple-500",
        active
          ? "bg-maple-50 text-maple-700 dark:bg-maple-600/15 dark:text-maple-400"
          : "text-stone-600 hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-100",
        className,
      )}
    >
      <Settings className="size-5" aria-hidden="true" />
    </Link>
  );
}

/**
 * The signed-in layout. Phones: a top bar with a slide-in navigation drawer. Wide screens (≥1024 px): a fixed
 * sidebar next to a centred reading column.
 */
export function AppShell({ user, children }: { user: User; children: ReactNode }) {
  // The shell shows only once the account's notes can be read and written, which sending changes made offline needs.
  useOutboxSync(true);
  useNoteCopySync(true);
  useStayOnHome();
  const { appName } = useBranding();
  const { path } = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Settings lists its sections beside the open one, so it gets a wider column than the notes.
  const wide = path === "/settings" || path.startsWith("/settings/");
  // Before anything below renders a day or a time (a module setting, so plain functions such as formatRelative see it).
  setTimeZone(user.preferences.timeZone);

  return (
    <div
      className="min-h-dvh bg-stone-100 text-stone-900 dark:bg-stone-950 dark:text-stone-100"
      data-note-text={user.preferences.noteTextSize.toLowerCase()}
    >
      <LeaveDialog />
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>

      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-stone-200 bg-white/90 px-2 pt-[env(safe-area-inset-top)] backdrop-blur lg:hidden dark:border-stone-800 dark:bg-stone-900/90">
        <IconButton label="Open navigation" onClick={() => setDrawerOpen(true)}>
          <Menu className="size-6" />
        </IconButton>
        <Link href="/" className="flex min-w-0 items-center gap-2">
          <BrandMark className="size-7 shrink-0" />
          <span className="truncate font-semibold">{appName}</span>
        </Link>
        <TodayDate className="ml-auto" />
        <SettingsButton />
      </header>

      <div className="mx-auto flex max-w-6xl">
        <aside className="sticky top-0 hidden h-dvh w-72 shrink-0 border-r border-stone-200 bg-white lg:block dark:border-stone-800 dark:bg-stone-900">
          <Sidebar user={user} />
        </aside>
        <main id="main" className="relative min-w-0 flex-1 px-4 pb-24 pt-4 lg:px-10 lg:pt-8">
          {/* Sits in the top padding, above the page's own heading and buttons; phones show it in the title bar. */}
          <div className="absolute right-8 top-0 hidden items-center gap-1 lg:flex">
            <TodayDate className="mr-1" />
            <SettingsButton className="size-8" />
          </div>
          <div className={cn("mx-auto", wide ? "max-w-4xl" : "max-w-2xl")}>
            <OfflineNotice />
            <BackupBanner />
            <SignInNotices />
            {children}
          </div>
        </main>
      </div>

      <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 lg:hidden" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-y-0 left-0 z-50 w-[min(20rem,85vw)] bg-white shadow-xl lg:hidden dark:bg-stone-900"
          >
            <Dialog.Title className="sr-only">Navigation</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton label="Close navigation" className="absolute right-2 top-3">
                <X className="size-5" />
              </IconButton>
            </Dialog.Close>
            <Sidebar user={user} onNavigate={() => setDrawerOpen(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
