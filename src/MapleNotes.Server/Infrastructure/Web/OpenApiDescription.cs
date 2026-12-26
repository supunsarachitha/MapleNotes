using System.Text.Json.Serialization;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;

namespace MapleNotes.Server.Infrastructure.Web;

/// <summary>
/// Makes the OpenAPI description (<c>docs/openapi.json</c>, from which the web app's wire types are generated) describe
/// what the API really sends. It changes only the description, never a request or a response.
/// </summary>
internal static class OpenApiDescription
{
    /// <summary>
    /// The description's JSON settings, which must match how the controllers write JSON: enums as their names (the
    /// controllers' <see cref="JsonStringEnumConverter"/>), and numbers only as numbers (the API never writes a number
    /// as a string, although it accepts one).
    /// </summary>
    /// <param name="json">The minimal-API JSON options, which the OpenAPI generator reads. No endpoint of this app
    /// reads or writes a JSON body through them; the controllers have their own.</param>
    public static void ConfigureJson(Microsoft.AspNetCore.Http.Json.JsonOptions json)
    {
        json.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
        json.SerializerOptions.NumberHandling = JsonNumberHandling.Strict;
    }

    /// <summary>Adds the transformers to the document options.</summary>
    /// <param name="options">The OpenAPI options.</param>
    public static void Configure(OpenApiOptions options)
    {
        options.AddDocumentTransformer((document, _, _) =>
        {
            // A fixed title and no server list: the file is committed, so it must not depend on the build machine.
            document.Info = new OpenApiInfo
            {
                Title = "Maple Notes API",
                Version = "v1",
                Description = "Generated from the server code at build time (docs/openapi.json; see docs/development.md).",
            };
            document.Servers = [];
            DescribeEnums(document);
            return Task.CompletedTask;
        });
        options.AddOperationTransformer((operation, _, _) =>
        {
            DescribeBodilessResponses(operation);
            return Task.CompletedTask;
        });
    }

    /// <summary>
    /// Enums are written as their names, so their shared schemas are strings. The generator adds <c>null</c> to an
    /// enum's values when any property of that enum type is nullable; that property already says so itself (as
    /// <c>oneOf: [null, …]</c>), so the shared schema lists only the names.
    /// </summary>
    /// <param name="document">The document to correct.</param>
    internal static void DescribeEnums(OpenApiDocument document)
    {
        foreach (var schema in document.Components?.Schemas?.Values ?? [])
        {
            if (schema is OpenApiSchema { Enum: { Count: > 0 } values } concrete)
            {
                concrete.Enum = values.Where(value => value is not null).ToList();
                concrete.Type = JsonSchemaType.String;
            }
        }
    }

    /// <summary>
    /// Responses declared without a type (<c>[ProducesResponseType(StatusCodes.Status204NoContent)]</c>) inherit the
    /// controller's <c>[Produces("application/json")]</c> and appear as JSON of any shape. Describe them as they are:
    /// 204 No Content and 202 Accepted have no body, and other successes without a type are files.
    /// </summary>
    /// <param name="operation">The operation to correct.</param>
    internal static void DescribeBodilessResponses(OpenApiOperation operation)
    {
        foreach (var (status, response) in operation.Responses ?? [])
        {
            if (response is not OpenApiResponse { Content: { Count: > 0 } content } concrete)
            {
                continue;
            }

            if (content.Values.Any(media => media.Schema is not null))
            {
                // A typed response: drop media types listed without a schema next to it.
                foreach (var key in content.Where(entry => entry.Value.Schema is null).Select(entry => entry.Key).ToList())
                {
                    content.Remove(key);
                }

                continue;
            }

            if (status is "202" or "204")
            {
                concrete.Content = null;
                continue;
            }

            var types = content.Keys.Where(type => type != "application/json").DefaultIfEmpty("application/octet-stream").ToList();
            concrete.Content = types.ToDictionary(
                type => type,
                _ => new OpenApiMediaType { Schema = new OpenApiSchema { Type = JsonSchemaType.String, Format = "binary" } });
        }
    }
}
