using Microsoft.AspNetCore.Mvc;
using System.Globalization;

[ApiController]
[Route("api/[controller]")]
public class SessionController : ControllerBase
{
    private readonly ShopAuth _auth;
    private readonly IWebHostEnvironment _environment;

    public SessionController(ShopAuth auth, IWebHostEnvironment environment)
    {
        _auth = auth;
        _environment = environment;
    }

    [HttpPost]
    public IActionResult Login(User loginUser)
    {
        Response.Headers["Cache-Control"] = "no-store";
        if (HasLegacyHeader())
        {
            return BadRequest("X-Token is not accepted on session endpoints");
        }

        LoginResult result = _auth.Login(loginUser?.Login, loginUser?.Password);
        switch (result.Status)
        {
            case LoginStatus.BadRequest:
                return BadRequest(result.Error);
            case LoginStatus.TooManyRequests:
                Response.Headers.RetryAfter = result.RetryAfterSeconds.ToString(CultureInfo.InvariantCulture);
                return StatusCode(StatusCodes.Status429TooManyRequests, result.Error);
            case LoginStatus.Unauthorized:
                return Unauthorized();
            default:
                Response.Cookies.Append(
                    SessionCookie.Name,
                    result.Token,
                    SessionCookie.CreateOptions(_environment.IsProduction(), result.ExpiresAtUtc));
                return NoContent();
        }
    }

    [HttpGet]
    public IActionResult GetSession()
    {
        Response.Headers["Cache-Control"] = "no-store";
        if (HasLegacyHeader())
        {
            return BadRequest("X-Token is not accepted on session endpoints");
        }

        string token = Request.Cookies[SessionCookie.Name] ?? "";
        if (string.IsNullOrWhiteSpace(token))
        {
            return Unauthorized();
        }

        AuthSession? session = _auth.GetSession(token);
        if (session == null)
        {
            ClearSessionCookie();
            return Unauthorized();
        }

        return Ok(new { login = session.Login, expiresAt = session.ExpiresAt });
    }

    [HttpDelete]
    public IActionResult Logout()
    {
        Response.Headers["Cache-Control"] = "no-store";
        if (HasLegacyHeader())
        {
            return BadRequest("X-Token is not accepted on session endpoints");
        }

        string token = Request.Cookies[SessionCookie.Name] ?? "";
        if (!string.IsNullOrWhiteSpace(token))
        {
            _auth.RevokeToken(token);
        }

        ClearSessionCookie();
        return NoContent();
    }

    private bool HasLegacyHeader()
    {
        return Request.Headers.ContainsKey("X-Token");
    }

    private void ClearSessionCookie()
    {
        Response.Cookies.Delete(SessionCookie.Name, SessionCookie.DeleteOptions(_environment.IsProduction()));
    }
}
