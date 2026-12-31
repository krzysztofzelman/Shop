using System.Net;
using System.Text.Json;
using Xunit;

namespace Shop.Api.Tests;

public sealed class OrderTests
{
    [Fact]
    public async Task GetOrders_ReturnsStoredOrdersOrderedById()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        int firstId = factory.SeedOrder("2026-12-30 10:15:00");
        int secondId = factory.SeedOrder("2026-12-31 08:00:00");
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Order", origin: null, requestedWith: null, cookieToken: token));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        JsonElement orders = await TestHttp.ReadJson(response);
        Assert.Equal(2, orders.GetArrayLength());
        Assert.Equal(firstId, orders[0].GetProperty("id").GetInt32());
        Assert.StartsWith("2026-12-30", orders[0].GetProperty("date").GetString());
        Assert.Equal(secondId, orders[1].GetProperty("id").GetInt32());
        Assert.StartsWith("2026-12-31", orders[1].GetProperty("date").GetString());
    }

    [Fact]
    public async Task GetOrder_ReturnsOrderAndValidatesIdentifier()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        int orderId = factory.SeedOrder("2026-12-30 10:15:00");
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage found = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, $"/api/Order/{orderId}", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, found.StatusCode);
        JsonElement order = await TestHttp.ReadJson(found);
        Assert.Equal(orderId, order.GetProperty("id").GetInt32());
        Assert.StartsWith("2026-12-30", order.GetProperty("date").GetString());

        HttpResponseMessage missing = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Order/999", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.NotFound, missing.StatusCode);

        HttpResponseMessage invalid = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Order/0", origin: null, requestedWith: null, cookieToken: token));
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal("Order id must be greater than zero.", await invalid.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task GetOrderItems_ReturnsProductNamesBeyondFirstPageAndStoredHistoricalPrice()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        for (int i = 1; i <= 12; i++)
        {
            factory.SeedProduct($"Product {i:00}", 5, 99.99m);
        }
        int orderId = factory.SeedOrder("2026-12-30 10:15:00");
        factory.SeedOrderItem(orderId, 12, 2, 4.50m);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, $"/api/OrderItem/{orderId}", origin: null, requestedWith: null, cookieToken: token));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        JsonElement items = await TestHttp.ReadJson(response);
        Assert.Equal(1, items.GetArrayLength());
        JsonElement item = items[0];
        Assert.Equal(12, item.GetProperty("productId").GetInt32());
        Assert.Equal("Product 12", item.GetProperty("productName").GetString());
        Assert.Equal(2, item.GetProperty("quantity").GetInt32());
        Assert.Equal(4.50m, item.GetProperty("price").GetDecimal());
    }

    [Fact]
    public async Task GetOrderItems_ValidatesOrderIdentifier()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage invalid = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/OrderItem/0", origin: null, requestedWith: null, cookieToken: token));

        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        Assert.Equal("Order id must be greater than zero.", await invalid.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task AddOrderItem_UsesProductPriceFromDatabaseAndIgnoresClientPrice()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        int productId = factory.SeedProduct("Widget", 5, 12.50m);
        int orderId = factory.SeedOrder("2026-12-30 10:15:00");
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage add = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/OrderItem", new { orderId, productId, quantity = 2, price = 0.01m }, cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, add.StatusCode);

        HttpResponseMessage itemsResponse = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, $"/api/OrderItem/{orderId}", origin: null, requestedWith: null, cookieToken: token));
        JsonElement items = await TestHttp.ReadJson(itemsResponse);
        Assert.Equal(1, items.GetArrayLength());
        Assert.Equal(12.50m, items[0].GetProperty("price").GetDecimal());
        Assert.Equal(2, items[0].GetProperty("quantity").GetInt32());
        Assert.Equal("Widget", items[0].GetProperty("productName").GetString());
    }

    [Fact]
    public async Task ExistingOrderItems_KeepHistoricalPriceWhenProductPriceChanges()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        int productId = factory.SeedProduct("Widget", 5, 10m);
        int orderId = factory.SeedOrder("2026-12-30 10:15:00");
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage update = await client.SendAsync(
            TestHttp.Json(HttpMethod.Put, $"/api/Product/{productId}", new { name = "Widget", quantity = 5, price = 25m }, cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, update.StatusCode);

        factory.SeedOrderItem(orderId, productId, 3, 8m);

        HttpResponseMessage add = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/OrderItem", new { orderId, productId, quantity = 1, price = 0.01m }, cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, add.StatusCode);

        HttpResponseMessage itemsResponse = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, $"/api/OrderItem/{orderId}", origin: null, requestedWith: null, cookieToken: token));
        JsonElement items = await TestHttp.ReadJson(itemsResponse);
        Assert.Equal(2, items.GetArrayLength());
        Assert.Equal(8m, items[0].GetProperty("price").GetDecimal());
        Assert.Equal(25m, items[1].GetProperty("price").GetDecimal());
    }

    [Theory]
    [InlineData(0, 1, 1, "Order id must be greater than zero.")]
    [InlineData(-1, 1, 1, "Order id must be greater than zero.")]
    [InlineData(1, 0, 1, "Product id must be greater than zero.")]
    [InlineData(1, -2, 1, "Product id must be greater than zero.")]
    [InlineData(1, 1, 0, "Quantity must be greater than zero.")]
    [InlineData(1, 1, -3, "Quantity must be greater than zero.")]
    [InlineData(999, 1, 1, "Order does not exist.")]
    [InlineData(1, 999, 1, "Product does not exist.")]
    public async Task AddOrderItem_RejectsInvalidPayload(int orderId, int productId, int quantity, string expectedMessage)
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        factory.SeedProduct("Widget", 5, 10m);
        factory.SeedOrder("2026-12-30 10:15:00");
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/OrderItem", new { orderId, productId, quantity, price = 1m }, cookieToken: token));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal(expectedMessage, await response.Content.ReadAsStringAsync());
        Assert.Equal(0, factory.CountOrderItems());
    }

    [Fact]
    public async Task AddOrderItem_RequiresAuthentication()
    {
        using ShopApiFactory factory = new();
        using HttpClient client = factory.CreateRawClient();

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Post, "/api/OrderItem", new { orderId = 1, productId = 1, quantity = 1 }, origin: null, requestedWith: null));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(0, factory.CountOrderItems());
    }

    [Fact]
    public async Task AddOrderItem_WithLegacyXToken_StaysCompatibleWithBlazor()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("blazor-user", TestHttp.Password);
        int productId = factory.SeedProduct("Legacy", 5, 7.25m);
        int orderId = factory.SeedOrder("2026-12-30 10:15:00");
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LegacyLoginToken(client, "blazor-user");

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(
                HttpMethod.Post,
                "/api/OrderItem",
                new { orderId, productId, quantity = 4, price = 0.01m },
                origin: null,
                requestedWith: null,
                xToken: token));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        HttpResponseMessage itemsResponse = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, $"/api/OrderItem/{orderId}", origin: null, requestedWith: null, xToken: token));
        JsonElement items = await TestHttp.ReadJson(itemsResponse);
        Assert.Equal(1, items.GetArrayLength());
        Assert.Equal(7.25m, items[0].GetProperty("price").GetDecimal());
    }

    [Fact]
    public async Task DeletedProduct_KeepsOrderItemAndHistoricalPrice()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        int productId = factory.SeedProduct("Temporary", 5, 6.75m);
        int orderId = factory.SeedOrder("2026-12-30 10:15:00");
        factory.SeedOrderItem(orderId, productId, 2, 6.75m);
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage delete = await client.SendAsync(
            TestHttp.Json(HttpMethod.Delete, $"/api/Product/{productId}", cookieToken: token));
        Assert.Equal(HttpStatusCode.OK, delete.StatusCode);

        HttpResponseMessage itemsResponse = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, $"/api/OrderItem/{orderId}", origin: null, requestedWith: null, cookieToken: token));
        JsonElement items = await TestHttp.ReadJson(itemsResponse);
        Assert.Equal(1, items.GetArrayLength());
        Assert.Equal(JsonValueKind.Null, items[0].GetProperty("productName").ValueKind);
        Assert.Equal(6.75m, items[0].GetProperty("price").GetDecimal());
        Assert.Equal(2, items[0].GetProperty("quantity").GetInt32());
    }

    [Fact]
    public async Task GetProductOptions_ReturnsAllProductsBeyondFirstPage()
    {
        using ShopApiFactory factory = new();
        factory.SeedUser("alice", TestHttp.Password);
        for (int i = 1; i <= 12; i++)
        {
            factory.SeedProduct($"Product {i:00}", i, i * 1.5m);
        }
        using HttpClient client = factory.CreateRawClient();
        string token = await TestHttp.LoginCookieToken(client, "alice");

        HttpResponseMessage response = await client.SendAsync(
            TestHttp.Json(HttpMethod.Get, "/api/Product/options", origin: null, requestedWith: null, cookieToken: token));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        JsonElement products = await TestHttp.ReadJson(response);
        Assert.Equal(12, products.GetArrayLength());
        Assert.Equal("Product 01", products[0].GetProperty("name").GetString());
        Assert.Equal("Product 12", products[11].GetProperty("name").GetString());
        Assert.Equal(18m, products[11].GetProperty("price").GetDecimal());
    }
}
