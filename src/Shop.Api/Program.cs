using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;

var builder = WebApplication.CreateBuilder(args);

string connectionString = ShopDatabase.ResolveConnectionString(
    builder.Configuration.GetConnectionString("ShopDb"),
    builder.Environment.ContentRootPath);
builder.Configuration["ConnectionStrings:ShopDb"] = connectionString;

if (args.Contains("--create-admin", StringComparer.OrdinalIgnoreCase))
{
    Environment.ExitCode = AdminCli.Run(connectionString, args);
    return;
}

builder.Services.AddControllers();
builder.Services.AddOpenApi();
builder.Services.AddSingleton<PasswordHasher<User>>();
builder.Services.AddSingleton<LoginAttemptLimiter>();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

ShopDatabase.EnsureSchema(connectionString);

app.Use(async (context, next) =>
{
    if (IsPublicEndpoint(context))
    {
        await next();
        return;
    }

    string token = context.Request.Headers["X-Token"].ToString();
    if (!TokenIsValid(token))
    {
        context.Response.StatusCode = 401;
        await context.Response.WriteAsync("Unauthorized");
        return;
    }
    await next();
});

app.UseAuthorization();

app.MapControllers();

app.Run();

static bool IsPublicEndpoint(HttpContext context)
{
    if (!HttpMethods.IsPost(context.Request.Method))
    {
        return false;
    }
    string path = context.Request.Path.Value ?? "";
    if (path.Length > 1)
    {
        path = path.TrimEnd('/');
    }
    return path.Equals("/api/User/Login", StringComparison.OrdinalIgnoreCase);
}

bool TokenIsValid(string token)
{
    if (string.IsNullOrWhiteSpace(token))
    {
        return false;
    }

    using (SqliteConnection connection = new SqliteConnection(connectionString))
    {
        connection.Open();
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "SELECT Id FROM AuthTokens WHERE TokenHash = @TokenHash AND RevokedAt IS NULL AND ExpiresAt > @Now LIMIT 1";
        command.Parameters.AddWithValue("@TokenHash", AuthTokens.Hash(token.Trim()));
        command.Parameters.AddWithValue("@Now", DateTime.UtcNow.ToString("O", System.Globalization.CultureInfo.InvariantCulture));
        using (SqliteDataReader reader = command.ExecuteReader())
        {
            return reader.Read();
        }
    }
}
