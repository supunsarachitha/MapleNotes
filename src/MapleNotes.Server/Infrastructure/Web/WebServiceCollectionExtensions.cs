using System.Security.Claims;
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using MapleNotes.Server.Domain;
using MapleNotes.Server.Features.Admin;
using MapleNotes.Server.Features.Auth;
using MapleNotes.Server.Infrastructure.Configuration;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Authorization;
using Microsoft.AspNetCore.RateLimiting;

namespace MapleNotes.Server.Infrastructure.Web;

/// <summary>Registers the HTTP layer: API controllers, authentication, antiforgery and rate limiting.</summary>
internal static class WebServiceCollectionExtensions
{
    /// <summary>Name of the session cookie.</summary>
    public const string SessionCookieName = "maple.session";

    /// <summary>Name of the antiforgery cookie.</summary>
    public const string AntiforgeryCookieName = "maple.antiforgery";

    /// <summary>Header that carries the antiforgery token.</summary>
    public const string AntiforgeryHeaderName = "X-XSRF-TOKEN";

    /// <summary>Adds the HTTP layer services.</summary>
    /// <param name="services">The service collection.</param>
    /// <returns>The same service collection.</returns>
    public static IServiceCollection AddMapleWeb(this IServiceCollection services)
    {
        services.AddProblemDetails();
        services
            .AddControllers(mvc =>
            {
                // Secure by default: every API endpoint requires a signed-in user unless marked [AllowAnonymous],
                // and every state-changing request must carry a valid antiforgery token.
                mvc.Filters.Add(new AuthorizeFilter());

                // A session the second-factor rule restricts reaches only endpoints marked [AllowDuringEnrolment].
                mvc.Filters.Add<SecondFactorEnrolmentFilter>();
                mvc.Filters.Add<AntiforgeryValidationFilter>();
                mvc.Filters.Add<ApiExceptionFilter>();
            })
            .AddJsonOptions(json => json.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));

        services.AddAntiforgery(antiforgery =>
        {
            antiforgery.HeaderName = AntiforgeryHeaderName;
            antiforgery.Cookie.Name = AntiforgeryCookieName;
            antiforgery.Cookie.SameSite = SameSiteMode.Strict;
            antiforgery.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
        });

        services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
            .AddCookie(cookie =>
            {
                cookie.Cookie.Name = SessionCookieName;
                cookie.Cookie.HttpOnly = true;
                cookie.Cookie.SameSite = SameSiteMode.Strict;
                cookie.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest; // Secure over HTTPS (incl. via a trusted proxy)
                cookie.ExpireTimeSpan = TimeSpan.FromDays(InstanceSettingsService.DefaultSessionDays);
                cookie.SlidingExpiration = true;
                cookie.Events = new CookieAuthenticationEvents
                {
                    OnValidatePrincipal = UserPrincipal.ValidateAsync,

                    // The session's length is an administrator's setting. Sliding renewal keeps the length a session
                    // was issued with, so it applies from each sign-in on.
                    OnSigningIn = async context =>
                    {
                        var settings = context.HttpContext.RequestServices.GetRequiredService<InstanceSettingsService>();
                        var days = await settings.GetSessionDaysAsync(context.HttpContext.RequestAborted);
                        context.Properties.ExpiresUtc = (context.Properties.IssuedUtc ?? DateTimeOffset.UtcNow).AddDays(days);
                    },

                    // An API answers with status codes; redirects to a login page are for server-rendered sites.
                    OnRedirectToLogin = context =>
                    {
                        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                        return Task.CompletedTask;
                    },
                    OnRedirectToAccessDenied = context =>
                    {
                        context.Response.StatusCode = StatusCodes.Status403Forbidden;
                        return Task.CompletedTask;
                    },
                };
            });
        services.AddAuthorization();

        services.Configure<PasswordHasherOptions>(hasher =>
        {
            hasher.CompatibilityMode = PasswordHashing.Options.CompatibilityMode;
            hasher.IterationCount = PasswordHashing.IterationCount;
        });
        services.AddSingleton<IPasswordHasher<User>, PasswordHasher<User>>();
        services.AddSingleton<CredentialVerifier>();

        // A lambda, not a method group: the XML-comment generator only hooks AddOpenApi calls written this way.
        services.AddOpenApi(options => OpenApiDescription.Configure(options));
        services.ConfigureHttpJsonOptions(OpenApiDescription.ConfigureJson);

        services.AddRateLimiter(_ => { });
        services.AddOptions<RateLimiterOptions>().Configure<MapleOptions>((limiter, options) =>
        {
            limiter.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            limiter.GlobalLimiter = RateLimitPolicies.CreateGlobalLimiter(RateLimitPolicies.GlobalConcurrencyLimit, RateLimitPolicies.GlobalQueueLimit);
            foreach (var policy in new[] { RateLimitPolicies.Authentication, RateLimitPolicies.Prelogin })
            {
                limiter.AddPolicy(policy, context => RateLimitPartition.GetFixedWindowLimiter(
                    RateLimitPolicies.ClientPartition(context.Connection.RemoteIpAddress),
                    _ => new FixedWindowRateLimiterOptions
                    {
                        PermitLimit = options.AuthenticationRateLimit,
                        Window = TimeSpan.FromMinutes(1),
                        QueueLimit = 0,
                    }));
            }

            limiter.AddPolicy(RateLimitPolicies.LinkPreview, context => RateLimitPartition.GetFixedWindowLimiter(
                context.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? RateLimitPolicies.ClientPartition(context.Connection.RemoteIpAddress),
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 60, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));

            limiter.AddPolicy(RateLimitPolicies.BackupCheck, context => RateLimitPartition.GetFixedWindowLimiter(
                context.User.FindFirstValue(ClaimTypes.NameIdentifier) ?? RateLimitPolicies.ClientPartition(context.Connection.RemoteIpAddress),
                _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
        });

        // Behind a reverse proxy, the client address and scheme arrive in X-Forwarded-* headers. They are trusted only
        // from the proxies listed in MAPLE_TRUSTED_PROXIES; with none listed they are ignored.
        services.AddOptions<ForwardedHeadersOptions>().Configure<MapleOptions>((forwarded, options) =>
        {
            forwarded.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
            forwarded.KnownIPNetworks.Clear();
            forwarded.KnownProxies.Clear();
            foreach (var network in options.TrustedProxies)
            {
                forwarded.KnownIPNetworks.Add(network);
            }
        });

        return services;
    }
}
