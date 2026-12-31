public static class SessionCookie
{
    public const string Name = "shop_session";

    public static CookieOptions CreateOptions(bool secure, DateTime expiresAtUtc)
    {
        DateTimeOffset expiration = new(expiresAtUtc, TimeSpan.Zero);
        TimeSpan remaining = expiresAtUtc - DateTime.UtcNow;
        if (remaining < TimeSpan.Zero)
        {
            remaining = TimeSpan.Zero;
        }

        return new CookieOptions
        {
            HttpOnly = true,
            Secure = secure,
            SameSite = SameSiteMode.Strict,
            Path = "/",
            Expires = expiration,
            MaxAge = remaining,
            IsEssential = true
        };
    }

    public static CookieOptions DeleteOptions(bool secure)
    {
        return new CookieOptions
        {
            HttpOnly = true,
            Secure = secure,
            SameSite = SameSiteMode.Strict,
            Path = "/",
            Expires = DateTimeOffset.UnixEpoch,
            MaxAge = TimeSpan.Zero,
            IsEssential = true
        };
    }
}
