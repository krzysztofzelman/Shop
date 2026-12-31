using Shop.Web.Components;

using Shop.Web;

using System.Globalization;
using System.Net;
using Microsoft.AspNetCore.HttpOverrides;

var builder = WebApplication.CreateBuilder(args);
var polish = new CultureInfo("pl-PL");
CultureInfo.DefaultThreadCurrentCulture = polish;
CultureInfo.DefaultThreadCurrentUICulture = polish;

List<IPAddress> trustedProxies = new List<IPAddress>
{
    IPAddress.Loopback,
    IPAddress.IPv6Loopback
};
string? trustedProxiesValue = builder.Configuration["TrustedProxies"];
if (!string.IsNullOrWhiteSpace(trustedProxiesValue))
{
    foreach (string entry in trustedProxiesValue.Split(new[] { ',', ';' }, StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
    {
        if (!IPAddress.TryParse(entry, out IPAddress? address))
        {
            throw new InvalidOperationException($"Invalid TrustedProxies entry: {entry}");
        }
        if (!trustedProxies.Contains(address))
        {
            trustedProxies.Add(address);
        }
    }
}

builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownProxies.Clear();
    foreach (IPAddress address in trustedProxies)
    {
        options.KnownProxies.Add(address);
    }
});

// Add services to the container.
builder.Services.AddRazorComponents()
    .AddInteractiveServerComponents();
var apiUrl = builder.Configuration["ApiUrl"] ?? "http://localhost:5143";

builder.Services.AddScoped<AuthState>();

builder.Services.AddScoped(sp =>
{
    AuthState auth = sp.GetRequiredService<AuthState>();
    var client = new HttpClient(new TokenHandler(auth)) { BaseAddress = new Uri(apiUrl) };
    return client;
});

var app = builder.Build();

app.UseForwardedHeaders();

// Configure the HTTP request pipeline.
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Error", createScopeForErrors: true);
    // The default HSTS value is 30 days. You may want to change this for production scenarios, see https://aka.ms/aspnetcore-hsts.
    app.UseHsts();
}
app.UseStatusCodePagesWithReExecute("/not-found", createScopeForStatusCodePages: true);
app.UseHttpsRedirection();

app.UseAntiforgery();

app.MapStaticAssets();
app.MapRazorComponents<App>()
    .AddInteractiveServerRenderMode();

app.Run();
