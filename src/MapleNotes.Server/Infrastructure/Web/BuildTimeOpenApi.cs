using System.Reflection;
using MapleNotes.Server.Infrastructure.Configuration;
using MapleNotes.Server.Infrastructure.Crypto;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace MapleNotes.Server.Infrastructure.Web;

/// <summary>
/// Build-time OpenAPI generation: Debug builds run the <c>Microsoft.Extensions.ApiDescription.Server</c> build tool,
/// which loads this program inside its own <c>GetDocument.Insider</c> process, reads the endpoints and writes
/// <c>docs/openapi.json</c>. The web app's TypeScript wire types are generated from that file. No running instance
/// serves the document unless <see cref="MapleOptions.ApiDocsKey"/> or Development switches the API reference on.
/// </summary>
internal static class BuildTimeOpenApi
{
    /// <summary>Whether this process is the build tool reading the endpoints, rather than a server.</summary>
    public static bool IsGenerating => Assembly.GetEntryAssembly()?.GetName().Name == "GetDocument.Insider";

    /// <summary>
    /// Prepares the builder for document generation: a throwaway all-zero master key and data folder (nothing is
    /// encrypted or stored with them) and no hosted services, so no database is opened and no background job starts.
    /// </summary>
    /// <param name="builder">The application builder, after every service has been registered.</param>
    public static void Configure(WebApplicationBuilder builder)
    {
        builder.Configuration.AddInMemoryCollection(new Dictionary<string, string?>
        {
            [MasterKey.ValueKey] = Convert.ToBase64String(new byte[MasterKey.SizeBytes]),
            [MasterKey.FileKey] = null,
            [MapleOptions.DataDirectoryKey] = Path.Combine(Path.GetTempPath(), "maple-notes-openapi"),
        });
        builder.Services.RemoveAll<IHostedService>();
    }
}
