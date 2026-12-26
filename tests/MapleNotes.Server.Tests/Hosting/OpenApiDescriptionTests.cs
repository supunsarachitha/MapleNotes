using System.Text.Json;
using MapleNotes.Server.Tests.TestSupport;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace MapleNotes.Server.Tests.Hosting;

/// <summary>
/// The OpenAPI description that the web app's wire types are generated from (docs/openapi.json, written by Debug
/// builds). Development serves the same document at /openapi/v1.json, which these tests read.
/// </summary>
public sealed class OpenApiDescriptionTests(MapleAppFactory factory) : IClassFixture<MapleAppFactory>
{
    [Fact]
    public async Task Enums_are_described_as_the_names_the_api_writes()
    {
        var schemas = (await DocumentAsync()).GetProperty("components").GetProperty("schemas");

        var kind = schemas.GetProperty("NoteKind");
        Assert.Equal("string", kind.GetProperty("type").GetString());
        Assert.Equal(["Note", "Todo", "Quick", "Habit", "Budget"], kind.GetProperty("enum").EnumerateArray().Select(v => v.GetString()));

        // A nullable use of an enum says so on the property, not by adding null to the enum's names.
        Assert.DoesNotContain(schemas.GetProperty("BackupError").GetProperty("enum").EnumerateArray(), v => v.ValueKind == JsonValueKind.Null);
    }

    [Fact]
    public async Task Numbers_are_described_as_numbers_only()
    {
        var usage = (await DocumentAsync()).GetProperty("components").GetProperty("schemas").GetProperty("StorageUsageResponse");

        var noteCount = usage.GetProperty("properties").GetProperty("noteCount");
        Assert.Equal("integer", noteCount.GetProperty("type").GetString());
        Assert.False(noteCount.TryGetProperty("pattern", out _));
    }

    [Theory]
    [InlineData("/api/v1/notes/{id}", "delete", "204")]
    [InlineData("/api/v1/admin/backup/run", "post", "202")]
    public async Task Responses_without_a_body_have_no_content(string path, string method, string status)
    {
        var response = (await DocumentAsync()).GetProperty("paths").GetProperty(path).GetProperty(method).GetProperty("responses").GetProperty(status);

        Assert.False(response.TryGetProperty("content", out _));
    }

    [Fact]
    public async Task File_downloads_are_described_as_binary()
    {
        var response = (await DocumentAsync()).GetProperty("paths").GetProperty("/api/v1/attachments/{id}").GetProperty("get")
            .GetProperty("responses").GetProperty("200");

        var content = Assert.Single(response.GetProperty("content").EnumerateObject());
        Assert.Equal("application/octet-stream", content.Name);
        Assert.Equal("binary", content.Value.GetProperty("schema").GetProperty("format").GetString());
    }

    [Fact]
    public async Task Production_maps_no_openapi_route()
    {
        // Only the build writes the description: an instance outside Development (with MAPLE_API_DOCS unset) maps no
        // /openapi or /scalar endpoint, so the document is not reachable.
        await using var app = new MapleAppFactory();
        var production = app.WithWebHostBuilder(builder => builder.UseEnvironment("Production"));
        using var client = production.CreateClient();

        var response = await client.GetAsync("/openapi/v1.json", TestContext.Current.CancellationToken);

        Assert.Equal(System.Net.HttpStatusCode.NotFound, response.StatusCode);
        var routes = production.Services.GetRequiredService<EndpointDataSource>().Endpoints.OfType<RouteEndpoint>()
            .Select(endpoint => endpoint.RoutePattern.RawText ?? string.Empty);
        Assert.DoesNotContain(routes, route => route.TrimStart('/').StartsWith("openapi", StringComparison.OrdinalIgnoreCase)
            || route.TrimStart('/').StartsWith("scalar", StringComparison.OrdinalIgnoreCase));
    }

    private async Task<JsonElement> DocumentAsync()
    {
        using var client = factory.CreateClient();
        var json = await client.GetStringAsync("/openapi/v1.json", TestContext.Current.CancellationToken);
        return JsonDocument.Parse(json).RootElement.Clone();
    }
}
