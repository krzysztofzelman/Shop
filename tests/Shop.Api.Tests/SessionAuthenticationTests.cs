using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Shop.Api.Tests;

public sealed class SessionAuthenticationTests
{
    [Fact]
    public async Task Login_SetsStrictHttpOnlyCookie_WithoutTokenInBody_AndStoresOnlyHash()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Session", new { login = "alice", password = TestHttp.Password }));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Equal("", await response.Content.ReadAsStringAsync());
        string setCookie = TestHttp.GetSetCookie(response).ToLowerInvariant();
        Assert.Contains("shop_session=", setCookie);
        Assert.Contains("httponly", setCookie);
        Assert.Contains("samesite=strict", setCookie);
        Assert.Contains("path=/", setCookie);
        Assert.DoesNotContain("domain=", setCookie);
        Assert.DoesNotContain("secure", setCookie);

        string token = await TestHttp.LoginCookieToken(factory.CreateRawClient(), "alice");
        Assert.Equal(64, token.Length);
        Assert.True(factory.GetTokenRow(token) is not null);
        (string tokenHash, string createdAt, string expiresAt, string? revokedAt) = factory.GetTokenRow(token)!.Value;
        Assert.NotEqual(token, tokenHash);
        Assert.Equal(AuthTokens.Hash(token), tokenHash);
        Assert.Null(revokedAt);

        DateTime created = DateTime.Parse(createdAt, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind);
        DateTime expires = DateTime.Parse(expiresAt, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind);
        Assert.InRange((expires - created).TotalHours, 7.99, 8.01);
    }

    [Fact]
    public async Task ProductionLogin_SetsSecureCookie()
    {
        using ShopApiFactory factory = new(production: true);
        factory.SeedUser("prod-user", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Session", new { login = "prod-user", password = TestHttp.Password }));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        string setCookie = TestHttp.GetSetCookie(response).ToLowerInvariant();
        Assert.Contains("secure", setCookie);
        Assert.Contains("httponly", setCookie);
        Assert.Contains("samesite=strict", setCookie);
        Assert.Contains("path=/", setCookie);
        Assert.DoesNotContain("domain=", setCookie);
    }

    [Fact]
    public async Task Session_ReturnsCurrentLoginAndExpiry()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Session", origin: null, requestedWith: null, cookieToken: token));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        JsonElement json = await TestHttp.ReadJson(response);
        Assert.Equal("alice", json.GetProperty("login").GetString());
        DateTime expiresAt = DateTime.Parse(json.GetProperty("expiresAt").GetString()!, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind);
        Assert.True(expiresAt > DateTime.UtcNow.AddHours(7));
        Assert.True(response.Headers.CacheControl?.NoStore == true || response.Headers.TryGetValues("Cache-Control", out IEnumerable<string>? cc) && cc.Any(v => v.Contains("no-store")));
    }

    [Fact]
    public async Task Session_WithoutCookieOrWithUnknownToken_ReturnsUnauthorized()
    {
        using ShopApiFactory factory = new();
        using HttpClient client = factory.CreateRawClient();

        HttpResponseMessage withoutCookie = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Session", origin: null, requestedWith: null));
        Assert.Equal(HttpStatusCode.Unauthorized, withoutCookie.StatusCode);

        HttpResponseMessage unknown = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Session", origin: null, requestedWith: null, cookieToken: new string('a', 64)));
        Assert.Equal(HttpStatusCode.Unauthorized, unknown.StatusCode);
        Assert.Contains("shop_session=;", TestHttp.GetSetCookie(unknown));
    }

    [Fact]
    public async Task Logout_RevokesTokenAndClearsCookie()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage beforeLogout = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, beforeLogout.StatusCode);

        HttpResponseMessage logout = await client.SendAsync(
            TestHttp.Json(HttpMethod.Delete, "/api/Session", cookieToken: token));
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        string clearCookie = TestHttp.GetSetCookie(logout).ToLowerInvariant();
        Assert.Contains("shop_session=;", clearCookie);
        Assert.Contains("expires=thu, 01 jan 1970", clearCookie);
        Assert.Contains("httponly", clearCookie);
        Assert.Contains("samesite=strict", clearCookie);

        Assert.NotNull(factory.GetTokenRow(token)!.Value.RevokedAt);

        HttpResponseMessage productAfterLogout = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.Unauthorized, productAfterLogout.StatusCode);

        HttpResponseMessage sessionAfterLogout = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Session", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.Unauthorized, sessionAfterLogout.StatusCode);
    }

    [Fact]
    public async Task Logout_WithoutSession_IsIdempotentWhenCsrfPasses()
    {
        using ShopApiFactory factory = new();
        using HttpClient client = factory.CreateRawClient();

        HttpResponseMessage logout = await client.SendAsync(
            TestHttp.Json(HttpMethod.Delete, "/api/Session"));

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        Assert.Contains("shop_session=;", TestHttp.GetSetCookie(logout));
    }

    [Fact]
    public async Task ExpiredSession_IsRejectedAndCookieCleared()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        factory.ExpireToken(token, DateTime.UtcNow.AddMinutes(-1));

        HttpResponseMessage product = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.Unauthorized, product.StatusCode);

        HttpResponseMessage session = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Session", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.Unauthorized, session.StatusCode);
        Assert.Contains("shop_session=;", TestHttp.GetSetCookie(session));
    }

    [Fact]
    public async Task FailedLogin_DoesNotSetCookieOrCreateToken()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();

        HttpResponseMessage wrongPassword = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Session", new { login = "alice", password = "WrongPassword1!" }));
        Assert.Equal(HttpStatusCode.Unauthorized, wrongPassword.StatusCode);
        Assert.False(wrongPassword.Headers.Contains("Set-Cookie"));

        HttpResponseMessage missingFields = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Session", new { login = "", password = "" }));
        Assert.Equal(HttpStatusCode.BadRequest, missingFields.StatusCode);
        Assert.False(missingFields.Headers.Contains("Set-Cookie"));
        Assert.Equal(0, factory.CountAuthTokens());
    }

    [Fact]
    public async Task Login_LockoutIsSharedWithLegacyLogin()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();

        for (int i = 0; i < 5; i++)
        {
            HttpResponseMessage failed = await client.SendAsync(
                TestHttp.Json(HttpMethod.Post, "/api/Session", new { login = "alice", password = "WrongPassword1!" }));
            Assert.Equal(HttpStatusCode.Unauthorized, failed.StatusCode);
        }

        HttpResponseMessage locked = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Session", new { login = "alice", password = TestHttp.Password }));
        Assert.Equal(HttpStatusCode.TooManyRequests, locked.StatusCode);
        Assert.True(locked.Headers.TryGetValues("Retry-After", out IEnumerable<string>? retryValues));
        string retryAfter = Assert.Single(retryValues);
        Assert.True(int.Parse(retryAfter, CultureInfo.InvariantCulture) > 0);
        Assert.False(locked.Headers.Contains("Set-Cookie"));

        HttpResponseMessage legacyLocked = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/User/Login", new { login = "alice", password = TestHttp.Password }, origin: null, requestedWith: null));
        Assert.Equal(HttpStatusCode.TooManyRequests, legacyLocked.StatusCode);
    }

    [Fact]
    public async Task LegacySha256Password_IsMigratedOnSessionLogin()
    {
        using ShopApiFactory factory = new();
        factory.SeedUserWithLegacySha256("legacy-user", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();

        string token = await TestHttp.LoginCookieToken(client, "legacy-user");

        Assert.Equal(64, token.Length);
        string migratedHash = factory.GetStoredPasswordHash("legacy-user");
        Assert.NotEqual(64, migratedHash.Length);
    }

    [Fact]
    public async Task LegacyBlazorLoginAndXToken_StillWork_WithoutCsrfHeaders()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("blazor-user", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();

        HttpResponseMessage legacyLogin = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/User/Login", new { login = "blazor-user", password = TestHttp.Password }, origin: null, requestedWith: null));
        Assert.Equal(HttpStatusCode.OK, legacyLogin.StatusCode);
        Assert.False(legacyLogin.Headers.Contains("Set-Cookie"));
        string token = (await legacyLogin.Content.ReadAsStringAsync()).Trim();
        Assert.Equal(64, token.Length);

        HttpResponseMessage getProducts = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, xToken: token));
        Assert.Equal(HttpStatusCode.OK, getProducts.StatusCode);

        HttpResponseMessage addProduct = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Product", new { name = "Legacy product", quantity = 1, price = 10 }, origin: null, requestedWith: null, xToken: token));
        Assert.Equal(HttpStatusCode.OK, addProduct.StatusCode);

        HttpResponseMessage logout = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/User/Logout", origin: null, requestedWith: null, xToken: token));
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);

        HttpResponseMessage afterLogout = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, xToken: token));
        Assert.Equal(HttpStatusCode.Unauthorized, afterLogout.StatusCode);
    }

    [Fact]
    public async Task LegacyXTokenExpiry_IsStillRejected()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LegacyLoginToken(client, "alice");

        factory.ExpireToken(token, DateTime.UtcNow.AddMinutes(-1));

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, xToken: token));
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task MixingCookieAndXToken_IsRejected_AndDoesNotBypassCsrf()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();
        string legacyToken = await TestHttp.LegacyLoginToken(client, "alice");
        string cookieToken = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage getWithBoth = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, cookieToken: cookieToken, xToken: legacyToken));
        Assert.Equal(HttpStatusCode.BadRequest, getWithBoth.StatusCode);

        HttpResponseMessage postWithBothWithoutCsrf = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Product", new { name = "X", quantity = 1, price = 1 }, origin: null, requestedWith: null, cookieToken: cookieToken, xToken: legacyToken));
        Assert.Equal(HttpStatusCode.BadRequest, postWithBothWithoutCsrf.StatusCode);

        HttpResponseMessage postWithBothWithCsrf = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Product", new { name = "X", quantity = 1, price = 1 }, cookieToken: cookieToken, xToken: legacyToken));
        Assert.Equal(HttpStatusCode.BadRequest, postWithBothWithCsrf.StatusCode);

        HttpResponseMessage sessionGetWithXToken = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Session", origin: null, requestedWith: null, cookieToken: cookieToken, xToken: legacyToken));
        Assert.Equal(HttpStatusCode.BadRequest, sessionGetWithXToken.StatusCode);

        HttpResponseMessage sessionLoginWithXToken = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Session", new { login = "alice", password = TestHttp.Password }, xToken: legacyToken));
        Assert.Equal(HttpStatusCode.BadRequest, sessionLoginWithXToken.StatusCode);
    }
}
