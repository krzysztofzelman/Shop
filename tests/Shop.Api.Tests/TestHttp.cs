using System.Net.Http.Json;
using System.Text.Json;
using Xunit;

namespace Shop.Api.Tests;

internal static class TestHttp
{
    public const string Password = "Password123!";

    public static HttpRequestMessage Json(
        HttpMethod method,
        string path,
        object? body = null,
        string? origin = ShopApiFactory.TestOrigin,
        string? requestedWith = OriginPolicy.RequiredHeaderValue,
        string? cookieToken = null,
        string? xToken = null)
    {
        HttpRequestMessage request = new(method, path);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }
        if (origin is not null)
        {
            request.Headers.TryAddWithoutValidation("Origin", origin);
        }
        if (requestedWith is not null)
        {
            request.Headers.TryAddWithoutValidation(OriginPolicy.RequiredHeaderName, requestedWith);
        }
        if (cookieToken is not null)
        {
            request.Headers.TryAddWithoutValidation("Cookie", $"{SessionCookie.Name}={cookieToken}");
        }
        if (xToken is not null)
        {
            request.Headers.TryAddWithoutValidation("X-Token", xToken);
        }
        return request;
    }

    public static async Task<string> LoginCookieToken(HttpClient rawClient, string login, string password = Password)
    {
        HttpResponseMessage response = await rawClient.SendAsync(
            Json(HttpMethod.Post, "/api/Session", new { login, password }));
        Assert.Equal(System.Net.HttpStatusCode.NoContent, response.StatusCode);
        string setCookie = GetSetCookie(response);
        string firstPart = setCookie.Split(';')[0];
        int separator = firstPart.IndexOf('=');
        return firstPart[(separator + 1)..];
    }

    public static string GetSetCookie(HttpResponseMessage response)
    {
        Assert.True(response.Headers.TryGetValues("Set-Cookie", out IEnumerable<string>? values));
        string value = Assert.Single(values);
        return value;
    }

    public static async Task<string> LegacyLoginToken(HttpClient client, string login, string password = Password)
    {
        HttpResponseMessage response = await client.SendAsync(
            Json(HttpMethod.Post, "/api/User/Login", new { login, password }, origin: null, requestedWith: null));
        Assert.Equal(System.Net.HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadAsStringAsync()).Trim();
    }

    public static async Task<JsonElement> ReadJson(HttpResponseMessage response)
    {
        string text = await response.Content.ReadAsStringAsync();
        using JsonDocument document = JsonDocument.Parse(text);
        return document.RootElement.Clone();
    }
}
