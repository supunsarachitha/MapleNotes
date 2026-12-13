import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../lib/api";
import { DEFAULT_PREFERENCES } from "../lib/preferences";
import { queryKeys } from "../lib/queries";
import type { AuthStatus, Note, Preferences } from "../lib/types";
import { NoteCard } from "./NoteCard";
import { ToastProvider } from "./Toaster";

const note: Note = {
  id: "n1",
  kind: "Note",
  content: "Call the plumber about the [sink](https://example.com)\n\n- [ ] book a time",
  isPinned: false,
  isArchived: false,
  createdAtUtc: "2026-09-29T08:00:00Z",
  updatedAtUtc: "2026-09-29T08:00:00Z",
  tags: [],
  attachments: [],
};

function renderWith(children: ReactNode, preferences: Partial<Preferences> = {}) {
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
      preferences: { ...DEFAULT_PREFERENCES, ...preferences },
    },
  });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>,
  );
}

// One tap at a point at a time in milliseconds; `move` is how far the finger slides before lifting.
function tap(element: Element, at: number, { x = 50, y = 50, move = 0 } = {}) {
  vi.spyOn(performance, "now").mockReturnValue(at);
  fireEvent.touchStart(element, { touches: [{ clientX: x, clientY: y }] });
  fireEvent.touchEnd(element, { touches: [], changedTouches: [{ clientX: x + move, clientY: y }] });
}

const editor = () => screen.queryByRole("textbox", { name: "Edit note" });

afterEach(() => vi.restoreAllMocks());

describe("Double-tap to edit", () => {
  it("opens a note for editing when it is double-clicked", async () => {
    renderWith(<NoteCard note={note} />, { doubleTapToEdit: true });

    await userEvent.dblClick(screen.getByText(/Call the plumber/));

    expect(editor()).toHaveValue(note.content);
    expect(editor()).toHaveFocus();
  });

  it("does nothing when it is turned off, or for archived notes", async () => {
    renderWith(<NoteCard note={note} />);
    await userEvent.dblClick(screen.getByText(/Call the plumber/));
    expect(editor()).not.toBeInTheDocument();

    renderWith(<NoteCard note={{ ...note, id: "n2", isArchived: true, content: "Old news" }} />, { doubleTapToEdit: true });
    await userEvent.dblClick(screen.getByText("Old news"));
    expect(editor()).not.toBeInTheDocument();
  });

  it("leaves links, checkboxes and the menu alone", async () => {
    renderWith(<NoteCard note={note} />, { doubleTapToEdit: true });

    fireEvent.doubleClick(screen.getByRole("link", { name: "sink" }));
    fireEvent.doubleClick(screen.getByRole("checkbox", { name: "book a time" }));
    fireEvent.doubleClick(screen.getByRole("button", { name: "Note actions" }));

    expect(editor()).not.toBeInTheDocument();
  });

  it("opens a note on a double-tap, cancelling the tap so nothing behind it is clicked", () => {
    renderWith(<NoteCard note={note} />, { doubleTapToEdit: true });
    const text = screen.getByText(/Call the plumber/);

    tap(text, 1000);
    expect(editor()).not.toBeInTheDocument();
    vi.spyOn(performance, "now").mockReturnValue(1200);
    fireEvent.touchStart(text, { touches: [{ clientX: 52, clientY: 49 }] });
    const lifted = fireEvent.touchEnd(text, { touches: [], changedTouches: [{ clientX: 52, clientY: 49 }] });

    expect(lifted).toBe(false); // default prevented: no click follows
    expect(editor()).toBeInTheDocument();
  });

  it("ignores slow taps, taps far apart, scrolls and taps on links", () => {
    renderWith(<NoteCard note={note} />, { doubleTapToEdit: true });
    const text = screen.getByText(/Call the plumber/);
    const link = screen.getByRole("link", { name: "sink" });

    tap(text, 1000);
    tap(text, 1500); // too slow
    tap(text, 3000, { x: 50 });
    tap(text, 3100, { x: 150 }); // too far from the first
    tap(text, 5000);
    tap(text, 5100, { move: 80 }); // a scroll, not a tap
    tap(link, 7000);
    tap(link, 7100);

    expect(editor()).not.toBeInTheDocument();
  });
});

describe("Deleting a note", () => {
  it("moves it to the trash at once, and Undo brings it back", async () => {
    const patch = vi.spyOn(api, "patchNote").mockImplementation(async (_id, changes) => ({ ...note, ...changes }));
    const remove = vi.spyOn(api, "deleteNote");
    const user = userEvent.setup();
    renderWith(<NoteCard note={note} />);

    await user.click(screen.getByRole("button", { name: "Note actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Move to trash" }));

    await waitFor(() => expect(patch).toHaveBeenCalledWith(note.id, { isTrashed: true }, expect.objectContaining({ id: note.id })));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument(); // nothing to confirm: it can be restored
    expect(await screen.findByText("Note moved to the trash.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(patch).toHaveBeenLastCalledWith(note.id, { isTrashed: false }, expect.objectContaining({ id: note.id })));
    expect(remove).not.toHaveBeenCalled();
  });

  it("asks first and deletes it for good when the trash is off", async () => {
    const remove = vi.spyOn(api, "deleteNote").mockResolvedValue();
    const patch = vi.spyOn(api, "patchNote");
    const user = userEvent.setup();
    renderWith(<NoteCard note={note} />, { trash: false });

    await user.click(screen.getByRole("button", { name: "Note actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete…" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete this note?" });
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(remove.mock.calls[0]?.[0]).toBe(note.id));
    expect(await screen.findByText("Note deleted.")).toBeInTheDocument();
    expect(patch).not.toHaveBeenCalled();
  });
});

describe("notes written offline", () => {
  it("marks a note whose change has not reached the server yet", () => {
    const { rerender } = renderWith(<NoteCard note={{ ...note, pending: true }} />);
    expect(screen.getByText("Not saved yet")).toBeInTheDocument();

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <ToastProvider>
          <NoteCard note={note} />
        </ToastProvider>
      </QueryClientProvider>,
    );
    expect(screen.queryByText("Not saved yet")).not.toBeInTheDocument();
  });
});

describe("Daily-note template", () => {
  it("makes a note the template from its menu, and stops using it the same way", async () => {
    const save = vi.spyOn(api, "setPreferences").mockImplementation(async (preferences) => preferences);
    renderWith(<NoteCard note={note} />, { dailyNotes: true });

    await userEvent.click(screen.getByRole("button", { name: "Note actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Use as daily-note template" }));

    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ dailyNoteTemplate: "n1" })));
    expect(await screen.findByText("New daily notes start with this note's text.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Note actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Stop using as daily template" }));
    await waitFor(() => expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ dailyNoteTemplate: "" })));
  });

  it("is offered only with daily notes on, and not for daily notes themselves", async () => {
    const { unmount } = renderWith(<NoteCard note={note} />, { dailyNotes: false });
    await userEvent.click(screen.getByRole("button", { name: "Note actions" }));
    expect(await screen.findByRole("menuitem", { name: "Copy text" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /daily-note template/ })).not.toBeInTheDocument();
    unmount();

    renderWith(<NoteCard note={{ ...note, id: "d1", dailyDate: "2026-09-29" }} />, { dailyNotes: true });
    await userEvent.click(screen.getByRole("button", { name: "Note actions" }));
    expect(await screen.findByRole("menuitem", { name: "Copy text" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /daily-note template/ })).not.toBeInTheDocument();
  });
});

describe("Moods and stickers", () => {
  it("shows the note's mood after its time while the mood tracker is on", () => {
    const { unmount } = renderWith(<NoteCard note={{ ...note, mood: "Good" }} />, { moodTracker: true });
    expect(screen.getByRole("img", { name: "Mood: Good" })).toHaveTextContent("🙂");
    unmount();

    renderWith(<NoteCard note={{ ...note, mood: "Good" }} />, { moodTracker: false });
    expect(screen.queryByRole("img", { name: /Mood/ })).not.toBeInTheDocument();
  });

  it("edits a note's mood with the smilies, and takes it off by choosing it again", async () => {
    const update = vi.spyOn(api, "updateNote").mockResolvedValue({ ...note, mood: "Great" });
    const user = userEvent.setup();
    renderWith(<NoteCard note={{ ...note, mood: "Bad" }} />, { moodTracker: true });
    await user.click(screen.getByRole("button", { name: "Note actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));

    const button = screen.getByRole("button", { name: "Mood: Bad" });
    await user.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    const smilies = screen.getByRole("group", { name: "Mood" });
    expect(within(smilies).getByRole("button", { name: "Bad" })).toHaveAttribute("aria-pressed", "true");
    await user.click(within(smilies).getByRole("button", { name: "Bad" }));
    expect(screen.queryByRole("group", { name: "Mood" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mood" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mood" }));
    await user.click(screen.getByRole("button", { name: "Great" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(update).toHaveBeenCalledWith("n1", note.content, [], expect.anything(), "Great"));
  });
});

describe("printing a note", () => {
  it("prints only this note, with its title as the page title, and puts everything back afterwards", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    document.title = "Maple Notes";
    renderWith(<NoteCard note={{ ...note, content: "# Shopping\n\nBuy **maple syrup**." }} />, { noteTitles: true });

    await userEvent.click(screen.getByRole("button", { name: "Note actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Print…" }));

    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    const view = document.getElementById("print-note")!;
    expect(view.parentElement).toBe(document.body); // a direct child, so the print rules can hide everything else
    expect(within(view).getByRole("heading", { name: "Shopping" })).toBeInTheDocument();
    expect(view.textContent).toContain("Buy maple syrup.");
    expect(document.body).toHaveClass("printing-note");
    expect(document.title).toBe("Shopping");

    fireEvent(window, new Event("afterprint"));
    await waitFor(() => expect(document.getElementById("print-note")).toBeNull());
    expect(document.body).not.toHaveClass("printing-note");
    expect(document.title).toBe("Maple Notes");
  });

  it("waits for the note's pictures and names its other files", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const file = (id: string, isImage: boolean, fileName: string) =>
      ({ id, fileName, contentType: isImage ? "image/png" : "application/pdf", size: 10, isImage, url: `/api/v1/attachments/${id}`, createdAtUtc: note.createdAtUtc }) as never;
    renderWith(<NoteCard note={{ ...note, attachments: [file("a1", true, "sunset.png"), file("a2", false, "ticket.pdf")] }} />);

    await userEvent.click(screen.getByRole("button", { name: "Note actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Print…" }));

    const view = await waitFor(() => document.getElementById("print-note")!);
    expect(view.textContent).toContain("Attached: ticket.pdf");
    expect(print).not.toHaveBeenCalled(); // the picture has not loaded yet
    fireEvent.load(within(view).getByRole("img", { name: "sunset.png" }));
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });
});

describe("reminders", () => {
  it("sets a reminder from the menu, shows it on the note, and removes it", async () => {
    let reminders: Array<{ noteId: string; at: string; timeZone: string; repeat: "None" | "Daily"; nextAtUtc: string; lastSentAtUtc: null }> = [];
    vi.spyOn(api.reminders, "list").mockImplementation(async () => reminders);
    const set = vi.spyOn(api.reminders, "set").mockImplementation(async (noteId, at, timeZone, repeat) => {
      const saved = { noteId, at, timeZone, repeat: repeat as "Daily", nextAtUtc: "2030-01-02T14:00:00Z", lastSentAtUtc: null };
      reminders = [saved];
      return saved;
    });
    const remove = vi.spyOn(api.reminders, "remove").mockImplementation(async () => {
      reminders = [];
    });
    renderWith(<NoteCard note={note} />);

    await userEvent.click(screen.getByRole("button", { name: "Note actions" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Remind me…" }));
    const dialog = await screen.findByRole("dialog", { name: "Remind me" });
    fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2030-01-02" } });
    fireEvent.change(within(dialog).getByLabelText("Time"), { target: { value: "09:00" } });
    await userEvent.selectOptions(within(dialog).getByLabelText("Repeat"), "Every day");
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(set).toHaveBeenCalledWith(note.id, "2030-01-02T09:00", expect.any(String), "Daily"));
    const chip = await screen.findByRole("button", { name: /^Reminder: .*every day\. Change it$/ });
    expect(chip).toHaveTextContent("Every day");

    await userEvent.click(chip);
    const change = await screen.findByRole("dialog", { name: "Change reminder" });
    await userEvent.click(within(change).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(remove).toHaveBeenCalledWith(note.id));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Reminder:/ })).not.toBeInTheDocument());
  });

  it("offers no reminder on todo lists or archived notes", async () => {
    vi.spyOn(api.reminders, "list").mockResolvedValue([]);
    renderWith(<NoteCard note={{ ...note, isArchived: true }} />);
    await userEvent.click(screen.getByRole("button", { name: "Note actions" }));
    await screen.findAllByRole("menuitem");
    expect(screen.queryByRole("menuitem", { name: "Remind me…" })).not.toBeInTheDocument();
  });
});
