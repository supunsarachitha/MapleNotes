using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Auth;
using MapleNotes.Server.Infrastructure.Storage;
using MapleNotes.Server.Infrastructure.Web;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace MapleNotes.Server.Features.Backup;

/// <summary>
/// The scheduled backup of the whole server to an SMB share (NAS or Windows PC). Administrators only. The share's
/// password is write-only: it is sealed on the server and never returned.
/// </summary>
/// <param name="backups">Settings, tests and status.</param>
/// <param name="launcher">Starts runs in the background.</param>
/// <param name="activity">The run going now.</param>
/// <param name="gate">Tells whether the database is being compacted.</param>
/// <param name="schedule">When the next run is due.</param>
[ApiController]
[Route("api/v1/admin/backup")]
[Authorize(Roles = nameof(UserRole.Admin))]
[Produces("application/json")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class BackupController(
    BackupService backups, BackupLauncher launcher, BackupActivity activity, BackupRunGate gate, BackupScheduleClock schedule) : ControllerBase
{
    /// <summary>Returns the settings (without the password), the run going now, the next run and recent runs.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The status.</returns>
    /// <response code="200">The status.</response>
    [HttpGet]
    [ProducesResponseType<BackupStatusResponse>(StatusCodes.Status200OK)]
    public async Task<BackupStatusResponse> Get(CancellationToken cancellationToken) =>
        await backups.GetStatusAsync(await schedule.NextRunAtUtcAsync(cancellationToken), cancellationToken);

    /// <summary>Sets up or changes the backup.</summary>
    /// <remarks>
    /// Without a password the saved one is kept, but only while the server, share and username stay the same: otherwise
    /// a saved password could be pointed at another server.
    /// </remarks>
    /// <param name="request">The settings.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The saved settings.</returns>
    /// <response code="200">Saved.</response>
    /// <response code="400">A value is invalid, or the password must be typed again.</response>
    [HttpPut]
    [RequiresRecentConfirmation]
    [ProducesResponseType<BackupSettingsView>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    public async Task<BackupSettingsView> Save(BackupSettingsRequest request, CancellationToken cancellationToken)
    {
        var saved = await backups.SaveAsync(request, User.Identity?.Name, cancellationToken);
        schedule.Changed();
        return saved;
    }

    /// <summary>Tests the typed settings: connects, signs in, creates the folder, writes and deletes a test file.</summary>
    /// <param name="request">The settings; time of day and zone are ignored.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>What happened, in plain words.</returns>
    /// <response code="200">The result (also when the connection failed).</response>
    /// <response code="400">A value is invalid, or the password must be typed.</response>
    /// <response code="429">More than 10 tests a minute.</response>
    [HttpPost("test")]
    [RequiresRecentConfirmation]
    [EnableRateLimiting(RateLimitPolicies.BackupTest)]
    [ProducesResponseType<BackupTestResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    public Task<BackupTestResponse> Test(BackupSettingsRequest request, CancellationToken cancellationToken) =>
        backups.TestAsync(request, User.Identity?.Name, cancellationToken);

    /// <summary>Starts a backup now (Back up now). It only writes, so it needs no fresh confirmation.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>Accepted; follow progress with GET.</returns>
    /// <response code="202">Started.</response>
    /// <response code="409">Not set up, already running, or the database is being compacted.</response>
    [HttpPost("run")]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Run(CancellationToken cancellationToken)
    {
        if ((await backups.GetStatusAsync(null, cancellationToken)).Settings is null)
        {
            return Problem(statusCode: StatusCodes.Status409Conflict, title: "Set up the backup first.");
        }

        if (gate.Holder == ExclusiveTask.Compaction)
        {
            return Problem(statusCode: StatusCodes.Status409Conflict, title: "The database is being compacted.", detail: "Try again when it has finished.");
        }

        if (activity.Current is not null || !launcher.TryStart(BackupTrigger.Manual))
        {
            return Problem(statusCode: StatusCodes.Status409Conflict, title: "A backup is already running.");
        }

        await backups.RecordManualStartAsync(User.Identity?.Name, cancellationToken);
        return Accepted();
    }

    /// <summary>Stops the backup that is running. Its partial file is removed.</summary>
    /// <returns>No content.</returns>
    /// <response code="204">Asked to stop.</response>
    /// <response code="409">No backup is running.</response>
    [HttpPost("stop")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public IActionResult Stop() =>
        activity.Stop() ? NoContent() : Problem(statusCode: StatusCodes.Status409Conflict, title: "No backup is running.");

    /// <summary>Turns the backup off and deletes the saved password. Files already on the share are kept.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">Turned off.</response>
    /// <response code="404">No backup was set up.</response>
    [HttpDelete]
    [RequiresRecentConfirmation]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> TurnOff(CancellationToken cancellationToken)
    {
        if (!await backups.TurnOffAsync(User.Identity?.Name, cancellationToken))
        {
            return NotFound();
        }

        schedule.Changed();
        return NoContent();
    }
}
