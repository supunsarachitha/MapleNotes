namespace MapleNotes.Server.Domain;

/// <summary>What the server needs to know about one <see cref="NoteKind"/>.</summary>
/// <param name="Kind">The kind.</param>
/// <param name="Plural">What notes of this kind are called in messages, in lower case: "todo lists".</param>
/// <param name="ExportFolder">The export's top-level folder for the kind; empty keeps the notes at the top.</param>
/// <param name="MenuItem">The side-menu item (<see cref="UserPreferences.MenuItems"/>) that opens the kind's page.</param>
/// <param name="FeatureSwitch">The <see cref="UserPreferences"/> switch that turns the page on, or null when it is
/// always on. The server does not read it; the web app's registry names the same preference.</param>
/// <param name="FixedShape">Whether the text has a fixed shape (a habit's days, a budget's cost lines), so a note of
/// this kind never becomes another kind, nor another note this kind.</param>
/// <param name="CountedByDefault">Whether tag, label and calendar counts include the kind when they name no kinds.</param>
/// <param name="CanBeDaily">Whether a note of this kind can be the daily note of a day.</param>
/// <param name="CanHaveMood">Whether a note of this kind can have a mood (written like a diary).</param>
/// <param name="CanHaveReminder">Whether a reminder can be set on a note of this kind.</param>
/// <param name="HiddenByLabels">Whether labels that hide their notes hide notes of this kind from the feed.</param>
public sealed record NoteKindInfo(
    NoteKind Kind,
    string Plural,
    string ExportFolder,
    string MenuItem,
    string? FeatureSwitch,
    bool FixedShape,
    bool CountedByDefault,
    bool CanBeDaily,
    bool CanHaveMood,
    bool CanHaveReminder,
    bool HiddenByLabels);

/// <summary>
/// The registry of note kinds: every rule that depends on a note's kind reads it from here. The web app keeps the same
/// facts in <c>src/maple-web/src/lib/noteKinds.ts</c>. <c>NoteKindRegistryTests</c> fails when an enum value has no
/// entry, so a new kind is registered here first (see docs/architecture.md, "Adding a note kind").
/// </summary>
public static class NoteKinds
{
    /// <summary>Every kind, in the order of the enum.</summary>
    public static IReadOnlyList<NoteKindInfo> All { get; } =
    [
        new(NoteKind.Note, "notes", ExportFolder: "", MenuItem: "home", FeatureSwitch: null,
            FixedShape: false, CountedByDefault: true, CanBeDaily: true, CanHaveMood: true, CanHaveReminder: true, HiddenByLabels: true),
        new(NoteKind.Todo, "todo lists", ExportFolder: "todo", MenuItem: "todo", FeatureSwitch: nameof(UserPreferences.TodoLists),
            FixedShape: false, CountedByDefault: true, CanBeDaily: false, CanHaveMood: false, CanHaveReminder: false, HiddenByLabels: false),
        new(NoteKind.Quick, "quick notes", ExportFolder: "quick-notes", MenuItem: "quick", FeatureSwitch: nameof(UserPreferences.QuickNotes),
            FixedShape: false, CountedByDefault: true, CanBeDaily: false, CanHaveMood: true, CanHaveReminder: true, HiddenByLabels: true),
        new(NoteKind.Habit, "habits", ExportFolder: "habits", MenuItem: "habits", FeatureSwitch: nameof(UserPreferences.HabitTracker),
            FixedShape: true, CountedByDefault: false, CanBeDaily: false, CanHaveMood: false, CanHaveReminder: false, HiddenByLabels: false),
        new(NoteKind.Budget, "budgets", ExportFolder: "budgets", MenuItem: "budgets", FeatureSwitch: nameof(UserPreferences.Budgets),
            FixedShape: true, CountedByDefault: false, CanBeDaily: false, CanHaveMood: false, CanHaveReminder: false, HiddenByLabels: false),
    ];

    private static readonly Dictionary<NoteKind, NoteKindInfo> ByKind = All.ToDictionary(info => info.Kind);

    /// <summary>The kinds that counts leave out when they name no kinds: habits and budgets.</summary>
    public static NoteKind[] NotCountedByDefault { get; } = Kinds(info => !info.CountedByDefault);

    /// <summary>The kinds that labels which hide their notes hide from the feed: notes and quick notes.</summary>
    public static NoteKind[] HiddenByLabels { get; } = Kinds(info => info.HiddenByLabels);

    /// <summary>The error for a kind that is not one: "The kind must be Note, Todo, Quick, Habit or Budget."</summary>
    public static string UnknownKindMessage { get; } = $"The kind must be {JoinOr(All.Select(info => info.Kind.ToString()))}.";

    /// <summary>
    /// The error for a move to or from a fixed-shape kind: "Habits and budgets cannot become other kinds of notes, and
    /// notes cannot become habits or budgets."
    /// </summary>
    public static string FixedShapeMessage { get; } =
        $"{Capitalized(JoinAnd(Plurals(info => info.FixedShape)))} cannot become other kinds of notes, and notes cannot become {JoinOr(Plurals(info => info.FixedShape))}.";

    /// <summary>The error for a mood on a kind that has none: "Only notes and quick notes can have a mood."</summary>
    public static string MoodMessage { get; } = $"Only {JoinAnd(Plurals(info => info.CanHaveMood))} can have a mood.";

    /// <summary>The error for a reminder on a kind that takes none: "Reminders can be set on notes and quick notes."</summary>
    public static string ReminderMessage { get; } = $"Reminders can be set on {JoinAnd(Plurals(info => info.CanHaveReminder))}.";

    /// <summary>What the server knows about a kind.</summary>
    /// <param name="kind">The kind.</param>
    /// <returns>Its entry.</returns>
    /// <exception cref="ArgumentOutOfRangeException">The kind is not registered.</exception>
    public static NoteKindInfo Of(NoteKind kind) =>
        ByKind.TryGetValue(kind, out var info) ? info : throw new ArgumentOutOfRangeException(nameof(kind), kind, "This note kind is not registered in NoteKinds.");

    private static NoteKind[] Kinds(Func<NoteKindInfo, bool> rule) => All.Where(rule).Select(info => info.Kind).ToArray();

    private static string[] Plurals(Func<NoteKindInfo, bool> rule) => All.Where(rule).Select(info => info.Plural).ToArray();

    private static string JoinAnd(IEnumerable<string> words) => Join(words.ToArray(), "and");

    private static string JoinOr(IEnumerable<string> words) => Join(words.ToArray(), "or");

    private static string Join(string[] words, string last) =>
        words.Length < 2 ? string.Concat(words) : $"{string.Join(", ", words[..^1])} {last} {words[^1]}";

    private static string Capitalized(string text) => text.Length == 0 ? text : char.ToUpperInvariant(text[0]) + text[1..];
}
