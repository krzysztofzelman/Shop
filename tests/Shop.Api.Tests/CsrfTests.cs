using System.Net;
using Xunit;

namespace Shop.Api.Tests;

public sealed class CsrfTests
{
    [Theory]
    [InlineData(null, "XMLHttpRequest")]
    [InlineData("", "XMLHttpRequest")]
    [InlineData("null", "XMLHttpRequest")]
    [InlineData("https://evil.test", "XMLHttpRequest")]
    [InlineData("https://shop.test.evil.test", "XMLHttpRequest")]
    [InlineData("http://shop.test", "XMLHttpRequest")]
    [InlineData("https://shop.test/", "XMLHttpRequest")]
    [InlineData("https://shop.test/anything", "XMLHttpRequest")]
    [InlineData("https://user@shop.test", "XMLHttpRequest")]
    [InlineData("https://shop.test:443", "XMLHttpRequest")]
    [InlineData("https://shop.test", null)]
    [InlineData("https://shop.test", "")]
    [InlineData("https://shop.test", "XMLHttpRequest2")]
    [InlineData("https://shop.test", "xmlhttprequest")]
    public async Task Login_RejectsMissingOrInvalidOriginOrCustomHeader(string? origin, string? requestedWith)
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Session", new { login = "alice", password = TestHttp.Password }, origin: origin, requestedWith: requestedWith));

        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        Assert.False(response.Headers.Contains("Set-Cookie"));
        Assert.Equal(0, factory.CountAuthTokens());
        Assert.Equal("Forbidden: CSRF check failed", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Login_AcceptsExactAllowedOriginAndCustomHeader()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Session", new { login = "alice", password = TestHttp.Password }));

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.True(response.Headers.Contains("Set-Cookie"));
    }

    [Fact]
    public async Task Logout_RequiresCsrf_AndTokenRemainsValidWhenRejected()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage withoutCsrf = await client.SendAsync(
            TestHttp.Json(HttpMethod.Delete, "/api/Session", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.Forbidden, withoutCsrf.StatusCode);

        HttpResponseMessage wrongOrigin = await client.SendAsync(
            TestHttp.Json(HttpMethod.Delete, "/api/Session", origin: "https://evil.test", cookieToken: token));
        Assert.Equal(HttpStatusCode.Forbidden, wrongOrigin.StatusCode);

        HttpResponseMessage stillValid = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, stillValid.StatusCode);

        HttpResponseMessage logout = await client.SendAsync(
            TestHttp.Json(HttpMethod.Delete, "/api/Session", cookieToken: token));
        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);

        HttpResponseMessage revoked = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.Unauthorized, revoked.StatusCode);
    }

    [Fact]
    public async Task CookieAuthenticatedUnsafeRequests_RequireCsrf_WhileGetDoesNot()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        object product = new { name = "CSRF product", quantity = 2, price = 5.5m };

        HttpResponseMessage postWithoutHeaders = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Product", product, origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.Forbidden, postWithoutHeaders.StatusCode);

        HttpResponseMessage postWithoutCustomHeader = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Product", product, origin: ShopApiFactory.TestOrigin, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.Forbidden, postWithoutCustomHeader.StatusCode);

        HttpResponseMessage postWithoutOrigin = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Product", product, origin: null, requestedWith: OriginPolicy.RequiredHeaderValue, cookieToken: token));
        Assert.Equal(HttpStatusCode.Forbidden, postWithoutOrigin.StatusCode);

        HttpResponseMessage postWithCsrf = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Product", product, cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, postWithCsrf.StatusCode);

        HttpResponseMessage getWithoutCsrf = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, getWithoutCsrf.StatusCode);
        Assert.Contains("CSRF product", await getWithoutCsrf.Content.ReadAsStringAsync());

        HttpResponseMessage deleteWithoutCsrf = await client.SendAsync(
            TestHttp.Json(HttpMethod.Delete, "/api/Product/1", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.Forbidden, deleteWithoutCsrf.StatusCode);

        HttpResponseMessage deleteWithCsrf = await client.SendAsync(
            TestHttp.Json(HttpMethod.Delete, "/api/Product/1", cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, deleteWithCsrf.StatusCode);
    }
}
