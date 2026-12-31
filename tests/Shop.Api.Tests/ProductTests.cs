using System.Net;
using System.Text.Json;
using Xunit;

namespace Shop.Api.Tests;

public sealed class ProductTests
{
    [Fact]
    public async Task GetProducts_ReturnsPagedItemsAndTotalCountHeader()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        for (int i = 1; i <= 12; i++)
        {
            factory.SeedProduct($"Product {i:00}", i, i * 1.5m);
        }
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage firstPage = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product?page=1", origin: null, requestedWith: null, cookieToken: token));

        Assert.Equal(HttpStatusCode.OK, firstPage.StatusCode);
        Assert.Equal("12", Assert.Single(firstPage.Headers.GetValues("X-Total-Count")));
        JsonElement firstItems = await TestHttp.ReadJson(firstPage);
        Assert.Equal(10, firstItems.GetArrayLength());
        Assert.Equal("Product 01", firstItems[0].GetProperty("name").GetString());
        Assert.Equal("Product 10", firstItems[9].GetProperty("name").GetString());

        HttpResponseMessage secondPage = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product?page=2", origin: null, requestedWith: null, cookieToken: token));

        Assert.Equal(HttpStatusCode.OK, secondPage.StatusCode);
        Assert.Equal("12", Assert.Single(secondPage.Headers.GetValues("X-Total-Count")));
        JsonElement secondItems = await TestHttp.ReadJson(secondPage);
        Assert.Equal(2, secondItems.GetArrayLength());
        Assert.Equal("Product 11", secondItems[0].GetProperty("name").GetString());
        Assert.Equal("Product 12", secondItems[1].GetProperty("name").GetString());
    }

    [Fact]
    public async Task GetProducts_FiltersBySearchAndReturnsFilteredTotal()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        factory.SeedProduct("Alpha one", 1, 10);
        factory.SeedProduct("Alpha two", 1, 10);
        factory.SeedProduct("Alpha three", 1, 10);
        factory.SeedProduct("Beta one", 1, 10);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product?page=1&search=alpha", origin: null, requestedWith: null, cookieToken: token));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("3", Assert.Single(response.Headers.GetValues("X-Total-Count")));
        JsonElement items = await TestHttp.ReadJson(response);
        Assert.Equal(3, items.GetArrayLength());
        Assert.All(items.EnumerateArray(), item => Assert.Contains("Alpha", item.GetProperty("name").GetString()));
    }

    [Fact]
    public async Task GetProducts_NonPositivePage_IsClampedToFirstPage()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        factory.SeedProduct("First", 1, 10);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product?page=0", origin: null, requestedWith: null, cookieToken: token));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("1", Assert.Single(response.Headers.GetValues("X-Total-Count")));
        JsonElement items = await TestHttp.ReadJson(response);
        Assert.Equal("First", items[0].GetProperty("name").GetString());
    }

    [Fact]
    public async Task GetProducts_RequiresAuthentication()
    {
        using ShopApiFactory factory = new();
        using HttpClient client = factory.CreateRawClient();

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Theory]
    [InlineData("", 1, 10, "Name is required")]
    [InlineData("   ", 1, 10, "Name is required")]
    [InlineData("Valid", 0, 10, "Quantity must be greater than zero.")]
    [InlineData("Valid", 1, 0, "Price must be greater then zero")]
    public async Task AddProduct_InvalidPayload_ReturnsExistingValidationMessages(
        string name, int quantity, decimal price, string expectedMessage)
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Product", new { name, quantity, price }, cookieToken: token));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(expectedMessage, await response.Content.ReadAsStringAsync());
        Assert.Equal(0, factory.CountProducts());
    }

    [Fact]
    public async Task ProductCrud_WithSessionCookieAndCsrf_WorksEndToEnd()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage create = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Product", new { name = "Widget", quantity = 3, price = 12.5m }, cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, create.StatusCode);

        HttpResponseMessage list = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, cookieToken: token));
        JsonElement items = await TestHttp.ReadJson(list);
        Assert.Equal(1, items.GetArrayLength());
        int id = items[0].GetProperty("id").GetInt32();
        Assert.Equal("Widget", items[0].GetProperty("name").GetString());
        Assert.Equal(3, items[0].GetProperty("quantity").GetInt32());
        Assert.Equal(12.5m, items[0].GetProperty("price").GetDecimal());

        HttpResponseMessage update = await client.SendAsync(
            TestHttp.Json(HttpMethod.Put, $"/api/Product/{id}", new { name = "Widget Pro", quantity = 5, price = 19.99m }, cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);

        HttpResponseMessage afterUpdate = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product", origin: null, requestedWith: null, cookieToken: token));
        JsonElement updatedItems = await TestHttp.ReadJson(afterUpdate);
        Assert.Equal("Widget Pro", updatedItems[0].GetProperty("name").GetString());
        Assert.Equal(5, updatedItems[0].GetProperty("quantity").GetInt32());
        Assert.Equal(19.99m, updatedItems[0].GetProperty("price").GetDecimal());

        HttpResponseMessage delete = await client.SendAsync(
            TestHttp.Json(HttpMethod.Delete, $"/api/Product/{id}", cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, delete.StatusCode);
        Assert.Equal(0, factory.CountProducts());

        HttpResponseMessage deleteMissing = await client.SendAsync(
            TestHttp.Json(HttpMethod.Delete, $"/api/Product/{id}", cookieToken: token));
        Assert.Equal(HttpStatusCode.NotFound, deleteMissing.StatusCode);
    }

    [Fact]
    public async Task ProductCrud_WithLegacyXToken_StaysCompatibleWithBlazor()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("blazor-user", TestHttp.Password);
        factory.SeedProduct("Existing", 2, 4.5m);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LegacyLoginToken(client, "blazor-user");

        HttpResponseMessage list = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product?page=1&search=Exist", origin: null, requestedWith: null, xToken: token));

        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        Assert.Equal("1", Assert.Single(list.Headers.GetValues("X-Total-Count")));
        JsonElement items = await TestHttp.ReadJson(list);
        Assert.Equal(1, items.GetArrayLength());

        HttpResponseMessage update = await client.SendAsync(
            TestHttp.Json(HttpMethod.Put, "/api/Product/1", new { name = "Existing 2", quantity = 4, price = 5.25m }, origin: null, requestedWith: null, xToken: token));
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);

        HttpResponseMessage add = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/Product", new { name = "Legacy product", quantity = 1, price = 10 }, origin: null, requestedWith: null, xToken: token));
        Assert.Equal(HttpStatusCode.OK, add.StatusCode);

        HttpResponseMessage delete = await client.SendAsync(
            TestHttp.Json(HttpMethod.Delete, "/api/Product/1", origin: null, requestedWith: null, xToken: token));
        Assert.Equal(HttpStatusCode.OK, delete.StatusCode);
        Assert.Equal(1, factory.CountProducts());
    }
}
