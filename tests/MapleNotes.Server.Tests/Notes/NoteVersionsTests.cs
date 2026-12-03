using System.Net;
using System.Net.Http.Json;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Attachments;
using MapleNotes.Server.Features.Labels;
using MapleNotes.Server.Features.Notes;
using MapleNotes.Server.Infrastructure.Configuration;
using MapleNotes.Server.Tests.TestSupport;
using Microsoft.AspNetCore.Mvc;

namespace MapleNotes.Server.Tests.Notes;

/// <summary>
/// The versions list and batch fetch that let a device keep a copy of every active note: which notes are listed, when a
/// version changes, and that one account never sees another's notes.
/// </summary>
public sealed class NoteVersionsTests : IAsyncLifetime
{
    private readonly MapleAppFactory _app = new() { Settings = { [MapleOptions.AllowRegistrationKey] = "true" } };
    private ApiClient _client = null!;

    private static CancellationToken Ct => TestContext.Current.CancellationToken;

    public async ValueTask InitializeAsync()
    {
        _client = new ApiClient(_app);
        await _client.SignUpAsync("maple");
    }

    public async ValueTask DisposeAsync()
    {
        _client.Dispose();
        await _app.DisposeAsync();
    }

    [Fact]
    public async Task Versions_list_every_active_note_of_every_kind_newest_first()
    {
        var note = await CreateAsync("Timeline");
        var todo = await CreateAsync("- [ ] milk", NoteKind.Todo);
        var quick = await CreateAsync("Quick", NoteKind.Quick);
        var habit = await CreateAsync("Read", NoteKind.Habit);
        var budget = await CreateAsync("Kitchen", NoteKind.Budget);
        var archived = await CreateAsync("Old");
        var trashed = await CreateAsync("Gone");
        await PatchAsync(archived.Id, new PatchNoteRequest(IsArchived: true));
        await PatchAsync(trashed.Id, new PatchNoteRequest(IsTrashed: true));

        var versions = await VersionsAsync();

        Assert.Equal([budget.Id, habit.Id, quick.Id, todo.Id, note.Id], versions.Items.Select(v => v.Id));
        Assert.All(versions.Items, v => Assert.False(string.IsNullOrEmpty(v.Version)));
    }

    [Fact]
    public async Task A_version_changes_with_the_text_pin_labels_and_files_and_only_then()
    {
        var note = await CreateAsync("First");
        var start = await VersionOfAsync(note.Id);
        Assert.Equal(start, await VersionOfAsync(note.Id));

        await _client.PutJsonAsync($"/api/v1/notes/{note.Id}", new UpdateNoteRequest("Second"));
        var edited = await VersionOfAsync(note.Id);
        Assert.NotEqual(start, edited);

        await PatchAsync(note.Id, new PatchNoteRequest(IsPinned: true));
        var pinned = await VersionOfAsync(note.Id);
        Assert.NotEqual(edited, pinned);

        var labelResponse = await _client.PostJsonAsync("/api/v1/labels", new CreateLabelRequest("Work", "blue"));
        var label = (await labelResponse.Content.ReadFromJsonAsync<LabelResponse>(ApiClient.Json, Ct))!;
        await PatchAsync(note.Id, new PatchNoteRequest(LabelIds: [label.Id]));
        var labelled = await VersionOfAsync(note.Id);
        Assert.NotEqual(pinned, labelled);

        // Deleting the label takes it off the note without touching the note's own row.
        Assert.Equal(HttpStatusCode.NoContent, (await _client.DeleteAsync($"/api/v1/labels/{label.Id}")).StatusCode);
        var unlabelled = await VersionOfAsync(note.Id);
        Assert.NotEqual(labelled, unlabelled);

        var upload = (await (await _client.UploadAsync([1, 2, 3], "a.txt", "text/plain")).Content.ReadFromJsonAsync<AttachmentResponse>(ApiClient.Json, Ct))!;
        await _client.PutJsonAsync($"/api/v1/notes/{note.Id}", new UpdateNoteRequest("Second", [upload.Id]));
        var withFile = await VersionOfAsync(note.Id);
        Assert.NotEqual(unlabelled, withFile);

        Assert.Equal(HttpStatusCode.NoContent, (await _client.DeleteAsync($"/api/v1/attachments/{upload.Id}")).StatusCode);
        Assert.NotEqual(withFile, await VersionOfAsync(note.Id));
    }

    [Fact]
    public async Task A_batch_returns_the_requested_notes_of_this_account_in_any_state()
    {
        var first = await CreateAsync("One #tag");
        var second = await CreateAsync("Two", NoteKind.Todo);
        var archived = await CreateAsync("Archived");
        await PatchAsync(archived.Id, new PatchNoteRequest(IsArchived: true));
        using var other = new ApiClient(_app);
        await other.SignUpAsync("other");
        var theirs = await CreateAsync("Theirs", NoteKind.Note, other);

        var response = await _client.PostJsonAsync("/api/v1/notes/batch", new NoteBatchRequest([first.Id, second.Id, archived.Id, theirs.Id, Guid.NewGuid(), first.Id]));
        response.EnsureSuccessStatusCode();
        var notes = (await response.Content.ReadFromJsonAsync<List<NoteResponse>>(ApiClient.Json, Ct))!;

        Assert.Equal([archived.Id, second.Id, first.Id], notes.Select(n => n.Id));
        Assert.Equal("One #tag", notes[2].Content);
        Assert.Equal(["tag"], notes[2].Tags);
        Assert.True(notes[0].IsArchived);
    }

    [Fact]
    public async Task A_batch_takes_at_most_one_hundred_ids()
    {
        var response = await _client.PostJsonAsync("/api/v1/notes/batch", new NoteBatchRequest([.. Enumerable.Range(0, 101).Select(_ => Guid.NewGuid())]));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Contains("ids", (await response.Content.ReadFromJsonAsync<ValidationProblemDetails>(Ct))!.Errors.Keys);
    }

    [Fact]
    public async Task Versions_and_batches_need_a_session()
    {
        using var anonymous = _app.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await anonymous.GetAsync("/api/v1/notes/versions", Ct)).StatusCode);
    }

    private async Task<NoteResponse> CreateAsync(string content, NoteKind kind = NoteKind.Note, ApiClient? client = null)
    {
        var response = await (client ?? _client).PostJsonAsync("/api/v1/notes", new CreateNoteRequest(content, Kind: kind));
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<NoteResponse>(ApiClient.Json, Ct))!;
    }

    private async Task PatchAsync(Guid id, PatchNoteRequest request) =>
        (await _client.PatchJsonAsync($"/api/v1/notes/{id}", request)).EnsureSuccessStatusCode();

    private async Task<NoteVersionsResponse> VersionsAsync() =>
        (await _client.GetJsonAsync<NoteVersionsResponse>("/api/v1/notes/versions"))!;

    private async Task<string> VersionOfAsync(Guid id) => (await VersionsAsync()).Items.Single(v => v.Id == id).Version;
}
