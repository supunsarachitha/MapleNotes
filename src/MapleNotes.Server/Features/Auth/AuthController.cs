using System.Diagnostics;
using System.Globalization;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Admin;
using MapleNotes.Server.Features.Audit;
using MapleNotes.Server.Features.EndToEnd;
using MapleNotes.Server.Infrastructure.Configuration;
using MapleNotes.Server.Infrastructure.Web;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace MapleNotes.Server.Features.Auth;

/// <summary>Account sign-up, sign-in and session management.</summary>
/// <remarks>
/// <para>
/// The password never leaves the browser. To sign in, the browser asks <c>POST /api/v1/auth/prelogin</c> for the
/// account's Argon2id parameters, derives an authentication key from the password, and sends only that key
/// (docs/e2ee-spec.md §1). Registration and password changes send a key in the same way.
/// </para>
/// <para>
/// Sessions use an HttpOnly, SameSite=Strict cookie. Every state-changing request (POST, PUT, PATCH, DELETE) must
/// carry the antiforgery token from <c>GET /api/v1/auth/antiforgery</c> in the <c>X-XSRF-TOKEN</c> header; fetch a
/// new token after signing in or out, because tokens are bound to the signed-in user.
/// </para>
/// </remarks>
/// <param name="accounts">Account operations.</param>
/// <param name="instanceSettings">Instance settings.</param>
/// <param name="antiforgery">Antiforgery token service.</param>
/// <param name="time">Clock.</param>
/// <param name="options">Instance settings (whether link previews are allowed).</param>
/// <param name="audit">The audit log (sign-ins and administrators' actions).</param>
/// <param name="sessions">The server-side sessions (signed-in devices).</param>
/// <param name="secondFactor">The second-factor rule.</param>
/// <param name="devices">Sign-ins from new devices.</param>
/// <param name="backups">The backup's health, for administrators' status.</param>
[ApiController]
[Route("api/v1/auth")]
[Produces("application/json")]
public sealed class AuthController(
    AccountService accounts, InstanceSettingsService instanceSettings, IAntiforgery antiforgery, TimeProvider time, MapleOptions options,
    AuditLog audit, SessionService sessions, SecondFactorPolicy secondFactor, SignInDevices devices, Backup.BackupStateStore backups)
    : ControllerBase
{
    /// <summary>Returns the visitor's sign-in state and what the instance allows.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>Whether setup is required, whether registration is open, and the signed-in user if any.</returns>
    /// <response code="200">The current state.</response>
    [HttpGet("status")]
    [AllowAnonymous]
    [ProducesResponseType<AuthStatusResponse>(StatusCodes.Status200OK)]
    public async Task<AuthStatusResponse> GetStatus(CancellationToken cancellationToken)
    {
        UserResponse? current = null;
        var persistent = false;
        if (User.Identity?.IsAuthenticated == true && await accounts.FindAsync(User.GetUserId(), cancellationToken) is { } user)
        {
            current = await DescribeAsync(user, cancellationToken);
            var session = await HttpContext.AuthenticateAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            persistent = session.Properties?.IsPersistent ?? false;
        }

        var setupRequired = await accounts.IsSetupRequiredAsync(cancellationToken);
        var registrationOpen = setupRequired || await instanceSettings.IsRegistrationOpenAsync(cancellationToken);
        var iconVersion = await instanceSettings.GetIconVersionAsync(cancellationToken);
        var branding = new BrandingResponse(
            await instanceSettings.GetAppNameAsync(cancellationToken) ?? InstanceSettingsService.DefaultAppName,
            iconVersion is null ? null : $"/api/v1/branding/icon?v={iconVersion}");
        var version = current is null ? null : typeof(AuthController).Assembly.GetName().Version?.ToString(3);
        var backupProblem = current?.Role == UserRole.Admin
            ? Backup.BackupService.Problem(
                await backups.GetSettingsAsync(cancellationToken), await backups.GetRunsAsync(cancellationToken), time.GetUtcNow().UtcDateTime)
            : null;
        return new AuthStatusResponse(setupRequired, registrationOpen, current, options.LinkPreviews, branding, version, persistent, backupProblem);
    }

    /// <summary>Issues an antiforgery token for the current visitor and sets its companion cookie.</summary>
    /// <returns>The token and the header to send it in.</returns>
    /// <response code="200">A token bound to the current visitor.</response>
    [HttpGet("antiforgery")]
    [AllowAnonymous]
    [ProducesResponseType<AntiforgeryTokenResponse>(StatusCodes.Status200OK)]
    public AntiforgeryTokenResponse GetAntiforgeryToken()
    {
        var tokens = antiforgery.GetAndStoreTokens(HttpContext);
        return new AntiforgeryTokenResponse(tokens.RequestToken!, tokens.HeaderName!);
    }

    /// <summary>Returns the key-derivation parameters the browser needs to sign in to an account.</summary>
    /// <remarks>
    /// The answer has the same shape for unknown usernames (default parameters and a stable pseudo-salt), so it does
    /// not reveal which accounts exist. The only exception is <c>upgrade: true</c>, which marks an account created
    /// before version 1.1 until its owner next signs in.
    /// </remarks>
    /// <param name="request">The username.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The parameters.</returns>
    /// <response code="200">The parameters to derive the authentication key with.</response>
    /// <response code="429">Too many requests from this address; retry later.</response>
    [HttpPost("prelogin")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.Prelogin)]
    [ProducesResponseType<PreloginResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    public Task<PreloginResponse> Prelogin(PreloginRequest request, CancellationToken cancellationToken) =>
        accounts.GetPreloginAsync(request.Username, cancellationToken);

    /// <summary>Creates an account and signs it in. The first account on an instance becomes the administrator.</summary>
    /// <param name="request">Username, key-derivation parameters, authentication key and optional display name.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The new account.</returns>
    /// <response code="201">The account was created and is signed in.</response>
    /// <response code="400">A field is invalid.</response>
    /// <response code="403">Registration is closed.</response>
    /// <response code="409">The username is taken.</response>
    /// <response code="429">Too many attempts from this address; retry later.</response>
    [HttpPost("register")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.Authentication)]
    [ProducesResponseType<UserResponse>(StatusCodes.Status201Created)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<UserResponse>> Register(RegisterRequest request, CancellationToken cancellationToken)
    {
        var result = await accounts.RegisterAsync(request, cancellationToken);
        switch (result.Error)
        {
            case AccountError.None:
                await SignInAsync(result.User!, isPersistent: false);
                return CreatedAtAction(nameof(GetCurrentUser), UserResponse.From(result.User!));
            case AccountError.InvalidInput:
                return ValidationProblem(new ValidationProblemDetails(result.ValidationErrors!.ToDictionary()));
            case AccountError.RegistrationClosed:
                return Problem(statusCode: StatusCodes.Status403Forbidden, title: "Registration is closed on this instance.");
            case AccountError.UsernameTaken:
                return Problem(statusCode: StatusCodes.Status409Conflict, title: "That username is already taken.");
            default:
                throw new UnreachableException();
        }
    }

    /// <summary>Signs in with a username and the authentication key derived from the password.</summary>
    /// <remarks>
    /// After 5 consecutive failures the account is locked for 15 minutes. For an account with two-factor sign-in, a right
    /// password without <c>twoFactorCode</c> gets 401 with <c>twoFactorRequired: true</c>; a wrong code gets the same
    /// answer with another title and counts as a failure.
    /// </remarks>
    /// <param name="request">Credentials and whether to keep the session for 30 days.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The signed-in account.</returns>
    /// <response code="200">Signed in; the session cookie is set.</response>
    /// <response code="400">The authentication key is malformed.</response>
    /// <response code="401">Unknown username or wrong password, or a two-factor code is needed or wrong.</response>
    /// <response code="403">The account is disabled.</response>
    /// <response code="429">Locked out or rate-limited; see the Retry-After header.</response>
    [HttpPost("login")]
    [AllowAnonymous]
    [EnableRateLimiting(RateLimitPolicies.Authentication)]
    [ProducesResponseType<UserResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status401Unauthorized)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status403Forbidden)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<UserResponse>> Login(LoginRequest request, CancellationToken cancellationToken)
    {
        var result = await accounts.ValidateCredentialsAsync(request, cancellationToken);
        // The audit log names the account by the username given (it may not exist); a sign-in that only still needs
        // its two-factor code is not recorded until the code is sent.
        Task Failed(string detail) => audit.RecordAsync(AuditEvent.SignInFailed, request.Username, detail, cancellationToken, method: "Password");
        switch (result.Error)
        {
            case AccountError.None:
                await SignInAsync(result.User!, request.RememberMe);
                await audit.RecordAsync(
                    AuditEvent.SignIn, result.User!.Username,
                    result.User.TwoFactorSecret is null ? "Signed in with the password." : "Signed in with the password and a two-factor code.",
                    cancellationToken, method: "Password");
                return await DescribeAsync(result.User!, cancellationToken);
            case AccountError.InvalidInput:
                return ValidationProblem(new ValidationProblemDetails(result.ValidationErrors!.ToDictionary()));
            case AccountError.LockedOut:
                await Failed("Too many failed attempts: the account is locked for a while.");
                return LockedOut(this, result, time);
            case AccountError.Disabled:
                await Failed("The account is disabled.");
                return Problem(statusCode: StatusCodes.Status403Forbidden, title: "This account has been disabled by an administrator.");
            case AccountError.TwoFactorRequired:
                return TwoFactorProblem(this, result.Error);
            case AccountError.InvalidTwoFactorCode:
                await Failed("The two-factor code was wrong.");
                return TwoFactorProblem(this, result.Error);
            default:
                await Failed("Wrong username or password.");
                return Problem(statusCode: StatusCodes.Status401Unauthorized, title: "Incorrect username or password.");
        }
    }

    /// <summary>Signs out of the current session and ends it on the server, so a copy of the cookie stops working.</summary>
    /// <returns>No content.</returns>
    /// <response code="204">Signed out (also returned when not signed in).</response>
    [HttpPost("logout")]
    [AllowAnonymous]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> Logout()
    {
        await SessionSignIn.SignOutAsync(HttpContext);
        return NoContent();
    }

    /// <summary>Returns the signed-in account.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The account.</returns>
    /// <response code="200">The account.</response>
    /// <response code="401">Not signed in.</response>
    [HttpGet("me")]
    [AllowDuringEnrolment]
    [ProducesResponseType<UserResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<UserResponse>> GetCurrentUser(CancellationToken cancellationToken) =>
        await accounts.FindAsync(User.GetUserId(), cancellationToken) is { } user ? await DescribeAsync(user, cancellationToken) : Unauthorized();

    /// <summary>The account as the API shows it, with whether it must still set up a second factor.</summary>
    private async Task<UserResponse> DescribeAsync(User user, CancellationToken cancellationToken) =>
        UserResponse.From(user) with { SecondFactorEnrolmentRequired = await secondFactor.IsEnrolmentRequiredAsync(user, cancellationToken) };

    /// <summary>Changes the password. Every other session of the account is signed out; this one stays signed in.</summary>
    /// <remarks>
    /// The browser proves the current password with its authentication key, then sends the parameters (with a new
    /// salt) and the authentication key of the new password. Password strength rules are applied by the web app.
    /// </remarks>
    /// <param name="request">Proof of the current password; new parameters and authentication key.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The password was changed.</response>
    /// <response code="400">The current password is wrong, or the new parameters or key are invalid.</response>
    [HttpPut("password")]
    [EnableRateLimiting(RateLimitPolicies.Authentication)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ValidationProblemDetails>(StatusCodes.Status400BadRequest)]
    public async Task<IActionResult> ChangePassword(ChangePasswordRequest request, CancellationToken cancellationToken)
    {
        var result = await accounts.ChangePasswordAsync(User.GetUserId(), request, cancellationToken);
        if (!result.Succeeded)
        {
            return ValidationProblem(new ValidationProblemDetails(result.ValidationErrors!.ToDictionary()));
        }

        // Same session, same secret: the key this browser saved stays usable, while every other session ends.
        await SessionSignIn.ReissueAsync(HttpContext, result.User!);
        await audit.RecordAsync(AuditEvent.PasswordChanged, result.User!.Username, "Changed the password (other sessions were signed out).", cancellationToken);
        return NoContent();
    }

    /// <summary>Returns this session's secret, which the browser uses to keep its unlocked end-to-end key encrypted.</summary>
    /// <remarks>
    /// The secret lives only in the encrypted, HttpOnly session cookie, and is handed out only while the server-side
    /// session exists. A key saved in the browser under it becomes useless when the session ends, and the server alone has nothing to decrypt. A session from before version 1.1
    /// gets a secret now.
    /// </remarks>
    /// <returns>The secret.</returns>
    /// <response code="200">The secret (never cached).</response>
    /// <response code="401">Not signed in.</response>
    [HttpGet("session-key")]
    [AllowDuringEnrolment]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ProducesResponseType<SessionKeyResponse>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<SessionKeyResponse> GetSessionKey()
    {
        if (User.GetSessionKey() is not { } sessionKey)
        {
            var user = await accounts.FindAsync(User.GetUserId(), HttpContext.RequestAborted)
                ?? throw new InvalidOperationException("The signed-in account no longer exists.");
            sessionKey = Convert.ToBase64String(System.Security.Cryptography.RandomNumberGenerator.GetBytes(32));
            await SessionSignIn.ReissueAsync(HttpContext, user, sessionKey);
        }

        return new SessionKeyResponse(Convert.FromBase64String(sessionKey));
    }

    /// <summary>Signs out every session of the account, including this one.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">All sessions were ended.</response>
    [HttpPost("sign-out-everywhere")]
    [AllowDuringEnrolment]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<IActionResult> SignOutEverywhere(CancellationToken cancellationToken)
    {
        await accounts.RevokeSessionsAsync(User.GetUserId(), cancellationToken);
        await sessions.EndAllAsync(User.GetUserId(), cancellationToken);
        await devices.DismissAllAsync(User.GetUserId(), cancellationToken);
        await audit.RecordAsync(AuditEvent.SignedOutEverywhere, User.Identity?.Name, "Signed out of every browser and device.", cancellationToken);
        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return NoContent();
    }

    /// <summary>Lists the account's signed-in browsers and devices, most recently used first.</summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The live sessions; the one making the request has <c>current: true</c>.</returns>
    /// <response code="200">The sessions (never cached).</response>
    /// <response code="401">Not signed in.</response>
    [HttpGet("sessions")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ProducesResponseType<IReadOnlyList<SessionResponse>>(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<IReadOnlyList<SessionResponse>>> ListSessions(CancellationToken cancellationToken)
    {
        if (await accounts.FindAsync(User.GetUserId(), cancellationToken) is not { } user)
        {
            return Unauthorized();
        }

        var current = User.GetSessionId();
        return (await sessions.ListAsync(user, cancellationToken)).Select(s => SessionResponse.From(s, s.Id == current)).ToList();
    }

    /// <summary>Signs one of the account's sessions out. Ending the current one also clears this browser's cookie.</summary>
    /// <param name="id">The session.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The session was ended.</response>
    /// <response code="404">The account has no such session.</response>
    [HttpDelete("sessions/{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> EndSession(Guid id, CancellationToken cancellationToken)
    {
        if (!await sessions.EndAsync(User.GetUserId(), id, cancellationToken))
        {
            return Problem(statusCode: StatusCodes.Status404NotFound, title: "That session has already ended.");
        }

        if (User.GetSessionId() == id)
        {
            await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        }

        return NoContent();
    }

    /// <summary>
    /// Lists sign-ins from new devices the owner has not dismissed yet, for the banner shown when the app opens. The
    /// session asking is left out, so a new device is not warned about itself.
    /// </summary>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>The notices, newest first.</returns>
    /// <response code="200">The notices (never cached).</response>
    [HttpGet("sign-in-notices")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ProducesResponseType<IReadOnlyList<SignInNoticeResponse>>(StatusCodes.Status200OK)]
    public async Task<ActionResult<IReadOnlyList<SignInNoticeResponse>>> SignInNotices(CancellationToken cancellationToken) =>
        Ok(await devices.PendingAsync(User.GetUserId(), User.GetSessionId(), cancellationToken));

    /// <summary>Dismisses a new-device notice ("It was me"); it then shows on none of the account's devices.</summary>
    /// <param name="id">The notice.</param>
    /// <param name="cancellationToken">Cancels the request.</param>
    /// <returns>No content.</returns>
    /// <response code="204">The notice was dismissed.</response>
    /// <response code="404">The account has no such pending notice.</response>
    [HttpPost("sign-in-notices/{id:guid}/dismiss")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType<ProblemDetails>(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DismissSignInNotice(Guid id, CancellationToken cancellationToken) =>
        await devices.DismissAsync(User.GetUserId(), id, cancellationToken)
            ? NoContent()
            : Problem(statusCode: StatusCodes.Status404NotFound, title: "That notice has already been dismissed.");

    /// <summary>The answer to a sign-in refused because of repeated failures, with a Retry-After header.</summary>
    /// <param name="controller">The controller answering.</param>
    /// <param name="result">The refusal, with the end of the lockout.</param>
    /// <param name="time">Clock.</param>
    /// <returns>A 429 problem.</returns>
    internal static ObjectResult LockedOut(ControllerBase controller, AccountResult result, TimeProvider time) =>
        LockedOut(controller.Response, result.LockedUntilUtc!.Value, time);

    /// <summary>The 429 answer for a locked account, shared by sign-ins and password confirmations.</summary>
    /// <param name="response">The response, which gets the Retry-After header.</param>
    /// <param name="lockedUntilUtc">When the lockout ends.</param>
    /// <param name="time">Clock.</param>
    /// <returns>A 429 problem.</returns>
    internal static ObjectResult LockedOut(HttpResponse response, DateTime lockedUntilUtc, TimeProvider time)
    {
        var seconds = Math.Max(1, (int)Math.Ceiling((lockedUntilUtc - time.GetUtcNow().UtcDateTime).TotalSeconds));
        response.Headers.RetryAfter = seconds.ToString(CultureInfo.InvariantCulture);
        return new ObjectResult(new ProblemDetails
        {
            Status = StatusCodes.Status429TooManyRequests,
            Title = "Too many failed sign-in attempts.",
            Detail = $"Try again in {Math.Ceiling(seconds / 60.0)} minute(s).",
        })
        {
            StatusCode = StatusCodes.Status429TooManyRequests,
        };
    }

    /// <summary>
    /// The answer when a two-factor code is missing or wrong: 401 with <c>twoFactorRequired: true</c>, which tells the
    /// browser to ask for the code and send the request again with it.
    /// </summary>
    /// <param name="controller">The controller answering.</param>
    /// <param name="error"><see cref="AccountError.TwoFactorRequired"/> or <see cref="AccountError.InvalidTwoFactorCode"/>.</param>
    /// <returns>A 401 problem.</returns>
    internal static ObjectResult TwoFactorProblem(ControllerBase controller, AccountError error)
    {
        var result = (ObjectResult)controller.Problem(
            statusCode: StatusCodes.Status401Unauthorized,
            title: error == AccountError.TwoFactorRequired
                ? "Enter the code from your authenticator app."
                : "That code is not correct.");
        ((ProblemDetails)result.Value!).Extensions["twoFactorRequired"] = true;
        return result;
    }

    private Task SignInAsync(User user, bool isPersistent) => SessionSignIn.SignInAsync(HttpContext, user, isPersistent);
}
