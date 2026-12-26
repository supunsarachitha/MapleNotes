using MapleNotes.Server.Domain;

namespace MapleNotes.Server.Tests.Notes;

/// <summary>
/// The note-kind registry (<see cref="NoteKinds"/>): every value of <see cref="NoteKind"/> is registered exactly once,
/// so a new kind fails here until it says what it needs, and the rules and messages read from it are the ones the API
/// has always had.
/// </summary>
public sealed class NoteKindRegistryTests
{
    [Fact]
    public void Every_kind_is_registered_once_in_enum_order()
    {
        Assert.Equal(Enum.GetValues<NoteKind>(), NoteKinds.All.Select(info => info.Kind));
        foreach (var kind in Enum.GetValues<NoteKind>())
        {
            Assert.Equal(kind, NoteKinds.Of(kind).Kind);
        }
    }

    [Fact]
    public void An_unregistered_kind_is_an_error_rather_than_a_silent_default()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => NoteKinds.Of((NoteKind)99));
    }

    [Fact]
    public void Each_kind_names_a_menu_item_the_preferences_know_and_a_real_feature_switch()
    {
        Assert.Equal(["home", "todo", "quick", "habits", "budgets"], NoteKinds.All.Select(info => info.MenuItem));
        foreach (var info in NoteKinds.All)
        {
            Assert.Contains(info.MenuItem, UserPreferences.MenuItems);
            if (info.FeatureSwitch is { } name)
            {
                Assert.Equal(typeof(bool), typeof(UserPreferences).GetProperty(name)?.PropertyType);
            }
        }

        Assert.Null(NoteKinds.Of(NoteKind.Note).FeatureSwitch);
    }

    [Fact]
    public void Rules_match_the_kinds_they_always_applied_to()
    {
        NoteKind[] diary = [NoteKind.Note, NoteKind.Quick];
        NoteKind[] fixedShape = [NoteKind.Habit, NoteKind.Budget];

        Assert.Equal(fixedShape, NoteKinds.All.Where(info => info.FixedShape).Select(info => info.Kind));
        Assert.Equal(fixedShape, NoteKinds.NotCountedByDefault);
        Assert.Equal(diary, NoteKinds.HiddenByLabels);
        Assert.Equal(diary, NoteKinds.All.Where(info => info.CanHaveMood).Select(info => info.Kind));
        Assert.Equal(diary, NoteKinds.All.Where(info => info.CanHaveReminder).Select(info => info.Kind));
        Assert.Equal([NoteKind.Note], NoteKinds.All.Where(info => info.CanBeDaily).Select(info => info.Kind));
        Assert.Equal(diary, Enum.GetValues<NoteKind>().Where(NoteMoods.Allowed));
        Assert.Equal(["", "todo", "quick-notes", "habits", "budgets"], NoteKinds.All.Select(info => info.ExportFolder));
    }

    [Fact]
    public void Messages_built_from_the_registry_keep_their_wording()
    {
        Assert.Equal("The kind must be Note, Todo, Quick, Habit or Budget.", NoteKinds.UnknownKindMessage);
        Assert.Equal(
            "Habits and budgets cannot become other kinds of notes, and notes cannot become habits or budgets.", NoteKinds.FixedShapeMessage);
        Assert.Equal("Only notes and quick notes can have a mood.", NoteKinds.MoodMessage);
        Assert.Equal("Reminders can be set on notes and quick notes.", NoteKinds.ReminderMessage);
    }
}
