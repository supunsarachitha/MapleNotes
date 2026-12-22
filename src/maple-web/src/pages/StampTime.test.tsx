import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeaveDialog } from "../components/LeaveDialog";
import { NoteCard } from "../components/NoteCard";
import { ToastProvider } from "../components/Toaster";
import { api } from "../lib/api";
import { setTimeZone } from "../lib/dates";
import { formatClock } from "../lib/format";
import { DEFAULT_PREFERENCES } from "../lib/preferences";
import { queryKeys } from "../lib/queries";
import { navigate, useLocation } from "../lib/router";
import { stampText } from "../lib/timeStamp";
import type { AuthStatus, Note, Preferences } from "../lib/types";
import { NewNoteButton } from "./HomePage";
import { QuickNotesPage } from "./QuickNotesPage";

const note: Note = {
  id: "n1",
  kind: "Note",
  content: "Walked to the lake\n\n",
  isPinned: false,
  isArchived: false,
  createdAtUtc: "2026-12-21T12:00:00Z",
  updatedAtUtc: "2026-12-21T12:00:00Z",
  tags: [],
  attachments: [],
};

// 19:00 UTC is 2:00 PM in New York and 4:00 AM the next day in Tokyo.
const NOW = new Date("2026-12-21T19:00:00Z");

function Where() {
  return <p data-testid="where">{useLocation().path}</p>;
}

function renderWith(children: ReactNode, preferences: Partial<Preferences> = { stampTimeOnOpen: true }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData<AuthStatus>(queryKeys.status, {
    setupRequired: false,
    registrationOpen: false,
    user: {
      id: "u",
      username: "maple",
      displayName: "Maple",
      role: "User",
      encryptionMode: "AtRest",
      hasEndToEndKey: false,
      createdAtUtc: "2026-09-28T12:00:00Z",
      preferences: { ...DEFAULT_PREFERENCES, noteTitles: false, ...preferences },
    },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <LeaveDialog />
        <Where />
        {children}
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const newNote = () => screen.getByLabelText("New note") as HTMLTextAreaElement;
const editor = () => screen.getByRole("textbox", { name: "Edit note" }) as HTMLTextAreaElement;
const where = () => screen.getByTestId("where").textContent;

beforeEach(() => {
  // Only the clock is faked, so user-event's own timers still run.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  setTimeZone("America/New_York");
  vi.spyOn(api, "listTags").mockResolvedValue([]);
  navigate("/", { force: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  setTimeZone("");
});

describe("the time format", () => {
  it("is the time only, in the chosen time zone", () => {
    expect(formatClock()).toMatch(/^0?2[:.]00/);
    expect(formatClock()).not.toMatch(/2026|Dec/);
    setTimeZone("Asia/Tokyo");
    expect(formatClock()).toMatch(/^0?4[:.]00/);
    setTimeZone("Asia/Colombo"); // +5:30
    expect(formatClock()).toMatch(/12[:.]30|0?0[:.]30/);
  });

  it("starts an empty note with the time, and adds a blank line before it after text", () => {
    expect(stampText("", "2:00 PM")).toBe("2:00 PM\n");
    expect(stampText("Walked\n\n\n", "2:00 PM")).toBe("Walked\n\n2:00 PM\n");
    expect(stampText("Walked", "2:00 PM")).toBe("Walked\n\n2:00 PM\n");
  });
});

describe("Add the time when a note opens", () => {
  it("starts a new note from Home's + with the time, the caret on the next line", async () => {
    const user = userEvent.setup();
    renderWith(<NewNoteButton stampTime />);
    const time = formatClock();

    await user.click(screen.getByRole("button", { name: "New note (N)" }));

    expect(newNote()).toHaveValue(`${time}\n`);
    expect(newNote()).toHaveFocus();
    expect([newNote().selectionStart, newNote().selectionEnd]).toEqual([time.length + 1, time.length + 1]);
  });

  it("is off by default", async () => {
    const user = userEvent.setup();
    renderWith(<NewNoteButton stampTime />, {});
    await user.click(screen.getByRole("button", { name: "New note (N)" }));
    expect(newNote()).toHaveValue("");

    renderWith(<NoteCard note={note} stampTime />, { doubleTapToEdit: true });
    await user.dblClick(screen.getByText("Walked to the lake"));
    expect(editor()).toHaveValue(note.content);
  });

  it("drops an untouched time on close: no draft, no question, and a fresh time next time", async () => {
    const create = vi.spyOn(api, "createNote");
    const user = userEvent.setup();
    renderWith(<NewNoteButton stampTime />);

    await user.click(screen.getByRole("button", { name: "New note (N)" }));
    expect(screen.getByRole("button", { name: "Post" })).toBeDisabled(); // a note of only the time is not posted
    act(() => navigate("/todo"));
    expect(where()).toBe("/todo"); // left without the Save your note? dialog
    expect(screen.queryByRole("dialog", { name: "Save your note?" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close (Esc); the draft is kept" }));
    expect(screen.getByRole("button", { name: "New note (N)" })).toBeInTheDocument(); // no draft dot
    expect(newNote()).toHaveValue("");

    vi.setSystemTime(new Date("2026-12-21T19:05:00Z"));
    await user.click(screen.getByRole("button", { name: "New note (N)" }));
    expect(newNote()).toHaveValue(`${formatClock()}\n`); // replaced, not stacked
    expect(formatClock()).toMatch(/0?2[:.]05/);
    expect(create).not.toHaveBeenCalled();
  });

  it("keeps the time once something is typed after it", async () => {
    const create = vi.spyOn(api, "createNote").mockResolvedValue({ ...note, content: "x" });
    const user = userEvent.setup();
    renderWith(<NewNoteButton stampTime />);
    const time = formatClock();

    await user.click(screen.getByRole("button", { name: "New note (N)" }));
    await user.type(newNote(), "Coffee with Sam");
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "New note (N), draft kept" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New note (N), draft kept" }));
    const later = formatClock();
    expect(newNote()).toHaveValue(`${time}\nCoffee with Sam\n\n${later}\n`);
    // The first time stays with what was typed after it; the second, untouched, is left out.
    await user.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(create).toHaveBeenCalledWith(`${time}\nCoffee with Sam`, []));
  });

  it("adds a blank line and the time to a note opened for editing on Home", async () => {
    const user = userEvent.setup();
    renderWith(<NoteCard note={note} stampTime />, { stampTimeOnOpen: true, doubleTapToEdit: true });
    const time = formatClock();

    await user.dblClick(screen.getByText("Walked to the lake"));

    const expected = `Walked to the lake\n\n${time}\n`;
    expect(editor()).toHaveValue(expected);
    expect(editor()).toHaveFocus();
    expect([editor().selectionStart, editor().selectionEnd]).toEqual([expected.length, expected.length]);
  });

  it("leaves a note unchanged when the edit is saved, cancelled or left without typing", async () => {
    const update = vi.spyOn(api, "updateNote");
    const user = userEvent.setup();
    renderWith(<NoteCard note={note} stampTime />, { stampTimeOnOpen: true, doubleTapToEdit: true });

    await user.dblClick(screen.getByText("Walked to the lake"));
    act(() => navigate("/todo"));
    expect(where()).toBe("/todo");
    expect(screen.queryByRole("dialog", { name: "Save your note?" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("textbox", { name: "Edit note" })).not.toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();

    await user.dblClick(screen.getByText("Walked to the lake"));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("textbox", { name: "Edit note" })).not.toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();

    // The next opening gets the time of that moment, once.
    vi.setSystemTime(new Date("2026-12-21T20:30:00Z"));
    await user.dblClick(screen.getByText("Walked to the lake"));
    expect(editor()).toHaveValue(`Walked to the lake\n\n${formatClock()}\n`);
  });

  it("saves the time with an edit once something is typed", async () => {
    const update = vi.spyOn(api, "updateNote").mockResolvedValue(note);
    const user = userEvent.setup();
    renderWith(<NoteCard note={note} stampTime />, { stampTimeOnOpen: true, doubleTapToEdit: true });
    const time = formatClock();

    await user.dblClick(screen.getByText("Walked to the lake"));
    await user.type(editor(), "Saw a heron");
    act(() => navigate("/todo"));
    const dialog = await screen.findByRole("dialog", { name: "Save your note?" });
    await user.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Save your note?" })).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith("n1", `Walked to the lake\n\n${time}\nSaw a heron`, [], expect.objectContaining({ id: "n1" })),
    );
  });

  it("does not stamp notes elsewhere: Quick notes' + and cards without the Home opt-in", async () => {
    vi.spyOn(api, "listNotes").mockResolvedValue({ items: [], nextCursor: null });
    const user = userEvent.setup();
    renderWith(<QuickNotesPage />);
    await user.click(screen.getByRole("button", { name: "New quick note (N)" }));
    expect(screen.getByPlaceholderText("Jot something down…")).toHaveValue("");

    renderWith(<NoteCard note={{ ...note, id: "n2", content: "Elsewhere" }} />, { stampTimeOnOpen: true, doubleTapToEdit: true });
    await user.dblClick(screen.getByText("Elsewhere"));
    expect(editor()).toHaveValue("Elsewhere");
  });
});
