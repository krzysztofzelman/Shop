using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Hosting;

namespace Shop.Api.Tests;

public sealed class ShopApiFactory : WebApplicationFactory<Program>
{
    public const string TestOrigin = "https://shop.test";

    private static readonly (string Name, string? Value)[] EnvironmentVariables =
    {
        ("ASPNETCORE_ENVIRONMENT", null),
        ("ConnectionStrings__ShopDb", null),
        ("Auth__AllowedOrigins", TestOrigin),
        ("Auth__TokenLifetimeHours", "8"),
        ("Auth__MaxFailedLoginAttempts", "5"),
        ("Auth__LoginAttemptWindowMinutes", "15"),
        ("Auth__LoginLockoutMinutes", "15")
    };

    private readonly string _environmentName;
    private readonly string _tempDirectory;
    private readonly Dictionary<string, string?> _previousEnvironmentValues = new();

    public string ConnectionString { get; }

    public ShopApiFactory(bool production = false)
    {
        _environmentName = production ? Environments.Production : Environments.Development;
        _tempDirectory = Path.Combine(Path.GetTempPath(), "shop-api-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(_tempDirectory);
        ConnectionString = $"Data Source={Path.Combine(_tempDirectory, "shop-test.db")}";

        foreach ((string name, string? value) in EnvironmentVariables)
        {
            _previousEnvironmentValues[name] = Environment.GetEnvironmentVariable(name);
            string actualValue = value ?? (name == "ASPNETCORE_ENVIRONMENT" ? _environmentName : ConnectionString);
            Environment.SetEnvironmentVariable(name, actualValue);
        }
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment(_environmentName);
        builder.UseSetting("ConnectionStrings:ShopDb", ConnectionString);
        builder.UseSetting("Auth:AllowedOrigins", TestOrigin);
        builder.UseSetting("Auth:TokenLifetimeHours", "8");
        builder.UseSetting("Auth:MaxFailedLoginAttempts", "5");
        builder.UseSetting("Auth:LoginAttemptWindowMinutes", "15");
        builder.UseSetting("Auth:LoginLockoutMinutes", "15");
        builder.ConfigureAppConfiguration((_, configuration) =>
        {
            configuration.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:ShopDb"] = ConnectionString,
                ["Auth:AllowedOrigins"] = TestOrigin,
                ["Auth:TokenLifetimeHours"] = "8",
                ["Auth:MaxFailedLoginAttempts"] = "5",
                ["Auth:LoginAttemptWindowMinutes"] = "15",
                ["Auth:LoginLockoutMinutes"] = "15"
            });
        });
    }

    protected override IHost CreateHost(IHostBuilder builder)
    {
        IHost host = base.CreateHost(builder);
        if (!DatabaseFileExists())
        {
            host.Dispose();
            throw new InvalidOperationException("Test host did not create the temporary database; refusing to run against repository database.");
        }
        return host;
    }

    public HttpClient CreateCookieClient()
    {
        return CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://localhost"),
            HandleCookies = true,
            AllowAutoRedirect = false
        });
    }

    public HttpClient CreateRawClient()
    {
        return CreateClient(new WebApplicationFactoryClientOptions
        {
            BaseAddress = new Uri("https://localhost"),
            HandleCookies = false,
            AllowAutoRedirect = false
        });
    }

    public void SeedUser(string login, string password)
    {
        ShopDatabase.EnsureSchema(ConnectionString);
        using SqliteConnection connection = new(ConnectionString);
        connection.Open();
        PasswordHasher<User> hasher = new();
        string hash = hasher.HashPassword(new User { Login = login }, password);
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "INSERT INTO Users (Login, Password) VALUES (@Login, @Password)";
        command.Parameters.AddWithValue("@Login", login);
        command.Parameters.AddWithValue("@Password", hash);
        command.ExecuteNonQuery();
    }

    public int SeedProduct(string name, int quantity, decimal price)
    {
        ShopDatabase.EnsureSchema(ConnectionString);
        using SqliteConnection connection = new(ConnectionString);
        connection.Open();
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "INSERT INTO Products (Name, Quantity, Price) VALUES (@Name, @Quantity, @Price); SELECT last_insert_rowid();";
        command.Parameters.AddWithValue("@Name", name);
        command.Parameters.AddWithValue("@Quantity", quantity);
        command.Parameters.AddWithValue("@Price", price);
        return Convert.ToInt32(command.ExecuteScalar());
    }

    public int CountProducts()
    {
        using SqliteConnection connection = new(ConnectionString);
        connection.Open();
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM Products";
        return Convert.ToInt32(command.ExecuteScalar());
    }

    public int SeedOrder(string date)
    {
        ShopDatabase.EnsureSchema(ConnectionString);
        using SqliteConnection connection = new(ConnectionString);
        connection.Open();
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "INSERT INTO Orders (Date) VALUES (@Date); SELECT last_insert_rowid();";
        command.Parameters.AddWithValue("@Date", date);
        return Convert.ToInt32(command.ExecuteScalar());
    }

    public int SeedOrderItem(int orderId, int productId, int quantity, decimal price)
    {
        ShopDatabase.EnsureSchema(ConnectionString);
        using SqliteConnection connection = new(ConnectionString);
        connection.Open();
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "INSERT INTO OrderItems (OrderId, ProductId, Quantity, Price) VALUES (@OrderId, @ProductId, @Quantity, @Price); SELECT last_insert_rowid();";
        command.Parameters.AddWithValue("@OrderId", orderId);
        command.Parameters.AddWithValue("@ProductId", productId);
        command.Parameters.AddWithValue("@Quantity", quantity);
        command.Parameters.AddWithValue("@Price", price);
        return Convert.ToInt32(command.ExecuteScalar());
    }

    public int CountOrderItems()
    {
        using SqliteConnection connection = new(ConnectionString);
        connection.Open();
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM OrderItems";
        return Convert.ToInt32(command.ExecuteScalar());
    }

    public void SeedUserWithLegacySha256(string login, string password)
    {
        ShopDatabase.EnsureSchema(ConnectionString);
        using SqliteConnection connection = new(ConnectionString);
        connection.Open();
        string hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(password))).ToLowerInvariant();
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "INSERT INTO Users (Login, Password) VALUES (@Login, @Password)";
        command.Parameters.AddWithValue("@Login", login);
        command.Parameters.AddWithValue("@Password", hash);
        command.ExecuteNonQuery();
    }

    public string GetStoredPasswordHash(string login)
    {
        using SqliteConnection connection = new(ConnectionString);
        connection.Open();
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT Password FROM Users WHERE Login = @Login COLLATE NOCASE LIMIT 1";
        command.Parameters.AddWithValue("@Login", login);
        return Convert.ToString(command.ExecuteScalar()) ?? "";
    }

    public int CountAuthTokens()
    {
        using SqliteConnection connection = new(ConnectionString);
        connection.Open();
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT COUNT(*) FROM AuthTokens";
        return Convert.ToInt32(command.ExecuteScalar());
    }

    public (string TokenHash, string CreatedAt, string ExpiresAt, string? RevokedAt)? GetTokenRow(string token)
    {
        using SqliteConnection connection = new(ConnectionString);
        connection.Open();
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT TokenHash, CreatedAt, ExpiresAt, RevokedAt FROM AuthTokens WHERE TokenHash = @TokenHash LIMIT 1";
        command.Parameters.AddWithValue("@TokenHash", AuthTokens.Hash(token));
        using SqliteDataReader reader = command.ExecuteReader();
        if (!reader.Read())
        {
            return null;
        }
        return (
            Convert.ToString(reader["TokenHash"]) ?? "",
            Convert.ToString(reader["CreatedAt"]) ?? "",
            Convert.ToString(reader["ExpiresAt"]) ?? "",
            reader["RevokedAt"] == DBNull.Value ? null : Convert.ToString(reader["RevokedAt"]));
    }

    public void ExpireToken(string token, DateTime expiresAtUtc)
    {
        using SqliteConnection connection = new(ConnectionString);
        connection.Open();
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "UPDATE AuthTokens SET ExpiresAt = @ExpiresAt WHERE TokenHash = @TokenHash";
        command.Parameters.AddWithValue("@ExpiresAt", expiresAtUtc.ToString("O", System.Globalization.CultureInfo.InvariantCulture));
        command.Parameters.AddWithValue("@TokenHash", AuthTokens.Hash(token));
        command.ExecuteNonQuery();
    }

    public bool DatabaseFileExists()
    {
        return File.Exists(Path.Combine(_tempDirectory, "shop-test.db"));
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        if (disposing)
        {
            SqliteConnection.ClearAllPools();
            try
            {
                Directory.Delete(_tempDirectory, recursive: true);
            }
            catch (IOException)
            {
            }
            catch (UnauthorizedAccessException)
            {
            }
            foreach ((string name, string? value) in _previousEnvironmentValues)
            {
                Environment.SetEnvironmentVariable(name, value);
            }
        }
    }
}
