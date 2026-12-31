public sealed class OriginPolicy
{
    public const string RequiredHeaderName = "X-Requested-With";
    public const string RequiredHeaderValue = "XMLHttpRequest";

    private readonly List<Uri> _allowedOrigins = new();

    public OriginPolicy(IConfiguration configuration)
    {
        List<string> entries = new();
        IConfigurationSection section = configuration.GetSection("Auth:AllowedOrigins");
        if (section.GetChildren().Any())
        {
            foreach (IConfigurationSection child in section.GetChildren())
            {
                if (!string.IsNullOrWhiteSpace(child.Value))
                {
                    entries.AddRange(SplitEntries(child.Value));
                }
            }
        }
        if (!string.IsNullOrWhiteSpace(section.Value))
        {
            entries.AddRange(SplitEntries(section.Value));
        }

        foreach (string entry in entries)
        {
            string trimmed = entry.Trim().TrimEnd('/');
            if (!Uri.TryCreate(trimmed, UriKind.Absolute, out Uri? uri)
                || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
                || !string.IsNullOrEmpty(uri.UserInfo)
                || uri.AbsolutePath != "/"
                || !string.IsNullOrEmpty(uri.Query)
                || !string.IsNullOrEmpty(uri.Fragment))
            {
                throw new InvalidOperationException($"Invalid Auth:AllowedOrigins entry: {entry}");
            }

            string authority = uri.GetLeftPart(UriPartial.Authority);
            Uri normalized = new(authority);
            if (!_allowedOrigins.Any(existing =>
                string.Equals(existing.Scheme, normalized.Scheme, StringComparison.OrdinalIgnoreCase)
                && string.Equals(existing.Host, normalized.Host, StringComparison.OrdinalIgnoreCase)
                && existing.Port == normalized.Port))
            {
                _allowedOrigins.Add(normalized);
            }
        }

        if (_allowedOrigins.Count == 0)
        {
            throw new InvalidOperationException("Auth:AllowedOrigins must contain at least one allowed origin");
        }
    }

    public bool IsAllowedOrigin(string? origin)
    {
        if (string.IsNullOrWhiteSpace(origin))
        {
            return false;
        }

        origin = origin.Trim();
        if (origin.Equals("null", StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        if (!Uri.TryCreate(origin, UriKind.Absolute, out Uri? uri)
            || (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
            || !string.IsNullOrEmpty(uri.UserInfo)
            || uri.AbsolutePath != "/"
            || !string.IsNullOrEmpty(uri.Query)
            || !string.IsNullOrEmpty(uri.Fragment))
        {
            return false;
        }

        string authority = uri.GetLeftPart(UriPartial.Authority);
        if (!string.Equals(origin, authority, StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        return _allowedOrigins.Any(allowed =>
            string.Equals(allowed.Scheme, uri.Scheme, StringComparison.OrdinalIgnoreCase)
            && string.Equals(allowed.Host, uri.Host, StringComparison.OrdinalIgnoreCase)
            && allowed.Port == uri.Port);
    }

    private static IEnumerable<string> SplitEntries(string value)
    {
        return value.Split(new[] { ';', ',' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
    }
}
