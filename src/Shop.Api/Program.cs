using Microsoft.AspNetCore.Identity;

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
builder.Services.AddSingleton<ShopAuth>();
builder.Services.AddSingleton<OriginPolicy>();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

ShopDatabase.EnsureSchema(connectionString);

ShopAuth shopAuth = app.Services.GetRequiredService<ShopAuth>();
OriginPolicy originPolicy = app.Services.GetRequiredService<OriginPolicy>();

app.Use(async (context, next) =>
{
    if (RequiresCsrfCheck(context))
    {
        string origin = context.Request.Headers["Origin"].ToString();
        string requestedWith = context.Request.Headers[OriginPolicy.RequiredHeaderName].ToString();
        if (!originPolicy.IsAllowedOrigin(origin)
            || !string.Equals(requestedWith, OriginPolicy.RequiredHeaderValue, StringComparison.Ordinal))
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            await context.Response.WriteAsync("Forbidden: CSRF check failed");
            return;
        }
    }

    await next();
});

app.Use(async (context, next) =>
{
    if (IsPublicEndpoint(context) || IsSessionEndpoint(context))
    {
        await next();
        return;
    }

    bool hasSessionCookie = !string.IsNullOrWhiteSpace(context.Request.Cookies[SessionCookie.Name]);
    string headerToken = context.Request.Headers["X-Token"].ToString();
    bool hasLegacyToken = !string.IsNullOrWhiteSpace(headerToken);

    if (hasSessionCookie && hasLegacyToken)
    {
        context.Response.StatusCode = StatusCodes.Status400BadRequest;
        await context.Response.WriteAsync("Ambiguous authentication");
        return;
    }

    string token = hasLegacyToken
        ? headerToken
        : hasSessionCookie
            ? context.Request.Cookies[SessionCookie.Name] ?? ""
            : "";

    if (!shopAuth.TokenIsValid(token))
    {
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        await context.Response.WriteAsync("Unauthorized");
        return;
    }

    await next();
});

app.UseAuthorization();

app.MapControllers();

app.Run();

static bool RequiresCsrfCheck(HttpContext context)
{
    bool unsafeMethod = HttpMethods.IsPost(context.Request.Method)
        || HttpMethods.IsPut(context.Request.Method)
        || HttpMethods.IsPatch(context.Request.Method)
        || HttpMethods.IsDelete(context.Request.Method);
    if (!unsafeMethod)
    {
        return false;
    }

    if (IsSessionEndpoint(context))
    {
        return true;
    }

    if (IsPublicEndpoint(context))
    {
        return false;
    }

    bool hasSessionCookie = !string.IsNullOrWhiteSpace(context.Request.Cookies[SessionCookie.Name]);
    bool hasLegacyToken = !string.IsNullOrWhiteSpace(context.Request.Headers["X-Token"].ToString());
    return hasSessionCookie && !hasLegacyToken;
}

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

static bool IsSessionEndpoint(HttpContext context)
{
    string path = context.Request.Path.Value ?? "";
    if (path.Length > 1)
    {
        path = path.TrimEnd('/');
    }
    return path.Equals("/api/Session", StringComparison.OrdinalIgnoreCase);
}

public partial class Program { }
