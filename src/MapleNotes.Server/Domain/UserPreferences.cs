namespace MapleNotes.Server.Domain;

/// <summary>
/// An account's writing and feature preferences, shared by all of its devices. They are layout choices, not content,
/// so they are stored in plain form in every encryption mode (docs/threat-model.md).
/// </summary>
public sealed record UserPreferences
{
    /// <summary>The date formats a user can choose, as .NET-style patterns; the web app formats dates with them.</summary>
    public static IReadOnlyList<string> DateFormats { get; } =
    [
        "yyyy-MM-dd",
        "dd/MM/yyyy",
        "MM/dd/yyyy",
        "dd.MM.yyyy",
        "d MMM yyyy",
        "MMM d, yyyy",
        "dddd, d MMMM yyyy",
        "dddd, MMMM d, yyyy",
    ];

    /// <summary>Light or dark: follow the device (<c>System</c>), or always <c>Light</c> or <c>Dark</c>.</summary>
    public static IReadOnlyList<string> Themes { get; } = ["System", "Light", "Dark"];

    /// <summary>The accent colours a user can choose.</summary>
    public static IReadOnlyList<string> Accents { get; } = ["Maple", "Ocean", "Forest", "Teal", "Plum", "Amber", "Slate"];

    /// <summary>How far photos shrink before they upload, largest first; the web app maps each to a size and quality.</summary>
    public static IReadOnlyList<string> PhotoSizes { get; } = ["Large", "Medium", "Small"];

    /// <summary>The text sizes a user can choose for the side menu.</summary>
    public static IReadOnlyList<string> MenuTextSizes { get; } = ["Small", "Medium", "Large"];

    /// <summary>How many days notes can stay in the trash; 0 keeps them until the trash is emptied by hand.</summary>
    public static IReadOnlyList<int> TrashDayChoices { get; } = [0, 7, 14, 30, 90, 365];

    /// <summary>The note text sizes offered in Settings → Appearance.</summary>
    public static IReadOnlyList<string> NoteTextSizes { get; } = ["Small", "Medium", "Large"];

    /// <summary>The first days of the week a user can choose; <c>Auto</c> follows the browser's language settings.</summary>
    public static IReadOnlyList<string> WeekStarts { get; } = ["Auto", "Sunday", "Monday", "Saturday"];

    /// <summary>The items of the side menu, in their default order; <see cref="MenuOrder"/> rearranges them.</summary>
    public static IReadOnlyList<string> MenuItems { get; } = ["home", "todo", "quick", "habits", "budgets", "reminders", "tags", "archive", "settings", "help"];

    /// <summary>
    /// Show a title field when writing notes. A title is stored as the note's first line, written as a Markdown
    /// heading, so turning this off never changes a note.
    /// </summary>
    public bool NoteTitles { get; init; }

    /// <summary>With titles on, start the title of a new note with today's date.</summary>
    public bool DateInTitles { get; init; }

    /// <summary>With titles on, give quick notes a title field too; off by default.</summary>
    public bool QuickNoteTitles { get; init; }

    /// <summary>How dates are written in titles and daily notes: one of <see cref="DateFormats"/>.</summary>
    public string DateFormat { get; init; } = "yyyy-MM-dd";

    /// <summary>Show the Todo tab. Turning it off hides the tab but keeps the lists.</summary>
    public bool TodoLists { get; init; } = true;

    /// <summary>Show the Quick notes tab. Turning it off hides the tab but keeps the notes.</summary>
    public bool QuickNotes { get; init; } = true;

    /// <summary>Show today's daily note at the top of Home.</summary>
    public bool DailyNotes { get; init; }

    /// <summary>
    /// The ID of one of the account's notes whose text starts each new daily note, or empty (the default) for none. Only
    /// the ID is kept here: the template is an ordinary note, so its text is protected like any other note, also in
    /// end-to-end mode.
    /// </summary>
    public string DailyNoteTemplate { get; init; } = "";

    /// <summary>Show a month calendar in the side menu for finding notes by date.</summary>
    public bool Calendar { get; init; } = true;

    /// <summary>
    /// Show the Habits tab, for ticking off daily habits and seeing progress in a chart. Turning it off hides the tab
    /// but keeps the habits; off by default.
    /// </summary>
    public bool HabitTracker { get; init; }

    /// <summary>
    /// Show the Budgets page, for projects with a budget and a spending forecast. Turning it off hides the page but keeps
    /// the projects; off by default.
    /// </summary>
    public bool Budgets { get; init; }

    /// <summary>
    /// The currency of every budget: an ISO 4217 code such as <c>LKR</c>, or empty until the user chooses one (the app
    /// then suggests one from the browser's region). Amounts are never converted when it changes.
    /// </summary>
    public string BudgetCurrency { get; init; } = "";

    /// <summary>
    /// The allowance for surprises that new budget projects start with: a percentage (0 to 100) of the costs still
    /// expected, added to their forecast. Each project keeps its own percentage, so changing this leaves them alone.
    /// </summary>
    public int BudgetSurprisePercent { get; init; } = 10;

    /// <summary>
    /// Show the Archive page, and the Archive action on notes and todo lists. Turning it off hides them but keeps the
    /// archived notes; on by default.
    /// </summary>
    public bool Archive { get; init; } = true;

    /// <summary>Show the Tags page. Turning it off hides the page; tags in notes still work. On by default.</summary>
    public bool Tags { get; init; } = true;

    /// <summary>Show Help in the side menu. Turning it off hides the item; the guide stays at <c>/help</c>. On by default.</summary>
    public bool HelpMenu { get; init; } = true;

    /// <summary>
    /// Shrink photos in the browser before they upload: at most 2560 pixels on their longest side, re-saved as JPEG.
    /// The original is not kept; off by default.
    /// </summary>
    public bool ShrinkPhotos { get; init; }

    /// <summary>
    /// With <see cref="ShrinkPhotos"/> on, how far: one of <see cref="PhotoSizes"/>. <c>Large</c> (the default) is at most
    /// 2560 pixels, <c>Medium</c> 1920 and <c>Small</c> 1280, each at a lower JPEG quality than the one before.
    /// </summary>
    public string PhotoSize { get; init; } = "Large";

    /// <summary>
    /// Show previews of links in notes. The server then fetches the linked pages, so it learns those links, also for
    /// end-to-end accounts; off by default.
    /// </summary>
    public bool LinkPreviews { get; init; }

    /// <summary>Double-tap (or double-click) a note to edit it, as well as choosing Edit from its menu; off by default.</summary>
    public bool DoubleTapToEdit { get; init; }

    /// <summary>
    /// Add the current time on its own line when a note opens for writing on Home (a new note from the + button, or a
    /// note opened for editing there); off by default. Only the web app reads it.
    /// </summary>
    public bool StampTimeOnOpen { get; init; }

    /// <summary>
    /// Open the note editor in full screen: when an existing note is edited, and when the new-note box is focused; off by
    /// default.
    /// </summary>
    public bool OpenFullScreen { get; init; }

    /// <summary>Suggest the account's existing tags while a <c>#tag</c> is being typed; off by default.</summary>
    public bool TagSuggestions { get; init; }

    /// <summary>
    /// Coloured labels: put labels on notes from their menu and list a label's notes. Turning it off hides them but keeps
    /// them; off by default.
    /// </summary>
    public bool Labels { get; init; }

    /// <summary>
    /// Offer five smilies where a note or quick note is written, and show the one chosen on the note. Turning it off
    /// hides the smilies but keeps the moods; off by default.
    /// </summary>
    public bool MoodTracker { get; init; }

    /// <summary>
    /// Offer a sticker button where a note or quick note is written, with the sticker packs added in this browser.
    /// Turning it off hides the button; stickers already on notes still show. Off by default.
    /// </summary>
    public bool Stickers { get; init; }

    /// <summary>
    /// Deleting moves notes to the trash, where they can be restored for <see cref="TrashDays"/>; on by default. Off,
    /// deleting is immediate and permanent.
    /// </summary>
    public bool Trash { get; init; } = true;

    /// <summary>
    /// How many days deleted notes stay in the trash before they are deleted for good: one of
    /// <see cref="TrashDayChoices"/>, where 0 keeps them until the trash is emptied by hand. Applies to what is already
    /// in the trash too.
    /// </summary>
    public int TrashDays { get; init; } = 30;

    /// <summary>Light or dark: one of <see cref="Themes"/>.</summary>
    public string Theme { get; init; } = "System";

    /// <summary>The interface's accent colour: one of <see cref="Accents"/>.</summary>
    public string Accent { get; init; } = "Maple";

    /// <summary>The side menu's text size: one of <see cref="MenuTextSizes"/>.</summary>
    public string MenuTextSize { get; init; } = "Medium";

    /// <summary>The size of note text: one of <see cref="NoteTextSizes"/>.</summary>
    public string NoteTextSize { get; init; } = "Medium";

    /// <summary>The first day of the week in the calendars and the weekly habit chart: one of <see cref="WeekStarts"/>.</summary>
    public string WeekStart { get; init; } = "Auto";

    /// <summary>
    /// The IANA time zone (such as <c>Asia/Colombo</c>) every device uses for dates, times, daily notes and habits;
    /// empty for Automatic, where each device uses its own. The server only stores it: days are worked out in the
    /// browser, which passes its zone to the calendar and export endpoints.
    /// </summary>
    public string TimeZone { get; init; } = "";

    /// <summary>
    /// The side menu's items in the order the user chose, separated by commas (<c>todo,home,help</c>): items of
    /// <see cref="MenuItems"/>, each at most once. Items left out follow in their default order, so an empty value (the
    /// default) is the default order. A string rather than a list, so that preferences compare by value.
    /// </summary>
    public string MenuOrder { get; init; } = "";

    /// <summary>
    /// The labels every new note written from Home's + button starts with: label IDs separated by commas, at most
    /// <see cref="Label.MaxPerNote"/>; empty (the default) for none. The writer can take them off a note before saving
    /// it. IDs of labels deleted since are skipped by the browser. A string rather than a list, so that preferences
    /// compare by value.
    /// </summary>
    public string DefaultLabels { get; init; } = "";
}
