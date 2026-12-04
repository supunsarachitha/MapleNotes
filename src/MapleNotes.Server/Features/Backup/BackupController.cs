using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Auth;
using MapleNotes.Server.Infrastructure.Storage;
using MapleNotes.Server.Infrastructure.Web;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace MapleNotes.Server.Features.Backup;

/// <summary>
/// The scheduled backup of the whole server to a folder (<c>MAPLE_BACKUP_DIR</c>), normally a network share that Docker
/// mounts into the container. Administrators only. The share's address and password live in the Docker or Portainer
/// configuration, never in the app.
/// </summary>
/// <param name="backups">Settings, checks and status.</param>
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
    /// <summary>Returns the folder, the schedule, the run going now, the next run and recent runs.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The status.</returns>
    /// <response code="200">The status.</response>
    [HttpGet]
    [ProducesResponseType<BackupStatusResponse>(StatusCodes.Status200OK)]
    public async Task<BackupStatusResponse> Get(CancellationToken cancellationToken) =>
        await backups.GetStatusAsync(await schedule.NextRunAtUtcAsync(cancellationToken), cancellationToken);

    /// <summary>Turns daily backups on, or changes their time or the read-back check.</summary>
    /// <param name="request">The settings.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The saved settings.</returns>
    /// <response code="200">Saved.</response>
    /// <response code="400">A value is invalid, or no backup folder is configured.</response>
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

    /// <summary>Check folder: writes, reads back and deletes a small test file in the backup folder.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>What happened, in plain words.</returns>
    /// <response code="200">The result (also when the folder failed).</response>
    /// <response code="429">More than 10 checks a minute.</response>
    [HttpPost("check")]
    [EnableRateLimiting(RateLimitPolicies.BackupCheck)]
    [ProducesResponseType<BackupCheckResponse>(StatusCodes.Status200OK)]
    public Task<BackupCheckResponse> Check(CancellationToken cancellationToken) => backups.CheckAsync(User.Identity?.Name, cancellationToken);

    /// <summary>Starts a backup now (Back up now). It only writes, so it needs no fresh confirmation.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>Accepted; follow progress with GET.</returns>
    /// <response code="202">Started.</response>
    /// <response code="409">Daily backups are off, one is already running, or the database is being compacted.</response>
    [HttpPost("run")]
    [ProducesResponseType(StatusCodes.Status202Accepted)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Run(CancellationToken cancellationToken)
    {
        if ((await backups.GetStatusAsync(null, cancellationToken)).Settings is null)
        {
            return Problem(statusCode: StatusCodes.Status409Conflict, title: "Turn on daily backups first.");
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

    /// <summary>Turns daily backups off. Files already in the folder are kept.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">Turned off.</response>
    /// <response code="404">Daily backups were off.</response>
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
