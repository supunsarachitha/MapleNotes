namespace MapleNotes.Server.Tests.Hosting;

/// <summary>The docs pages show the deployment files in full; these tests keep those copies identical to the real files.</summary>
public sealed class DocumentationTests
{
    [Theory]
    [InlineData("docker-compose.yml", "docs/install.md")]
    [InlineData(".env.example", "docs/install.md")]
    [InlineData("deploy/portainer-stack.yml", "docs/install.md")]
    [InlineData("deploy/portainer-stack-https.yml", "docs/install.md")]
    [InlineData("deploy/portainer-stack-npm.yml", "docs/reverse-proxy.md")]
    [InlineData("deploy/nginx-proxy-manager.conf", "docs/reverse-proxy.md")]
    public void The_docs_show_the_current_file(string file, string page)
    {
        var root = RepositoryRoot();
        var doc = File.ReadAllText(Path.Combine(root, page)).ReplaceLineEndings("\n");
        var content = File.ReadAllText(Path.Combine(root, file)).ReplaceLineEndings("\n").TrimEnd('\n');

        Assert.Contains("\n" + content + "\n```", doc, StringComparison.Ordinal);
    }

    private static string RepositoryRoot()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory);
        while (root is not null && !File.Exists(Path.Combine(root.FullName, "MapleNotes.slnx")))
        {
            root = root.Parent;
        }

        return root!.FullName;
    }
}
