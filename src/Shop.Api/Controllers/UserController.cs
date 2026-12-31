using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using System.Globalization;

[ApiController]
[Route("api/[controller]")]
public class UserController : ControllerBase
{
    private readonly IConfiguration _config;
    private readonly PasswordHasher<User> _passwordHasher;
    private readonly ShopAuth _auth;

    public UserController(IConfiguration config, PasswordHasher<User> passwordHasher, ShopAuth auth)
    {
        _config = config;
        _passwordHasher = passwordHasher;
        _auth = auth;
    }

    [HttpPost]
    public IActionResult RegisterUser(User newUser)
    {
        string login = newUser.Login?.Trim() ?? "";
        if (!UserValidation.ValidateLogin(login, out string loginError))
        {
            return BadRequest(loginError);
        }
        if (!UserValidation.ValidatePassword(newUser.Password, out string passwordError))
        {
            return BadRequest(passwordError);
        }

        string connectionString = _config.GetConnectionString("ShopDb") ?? "";
        using (SqliteConnection connection = new SqliteConnection(connectionString))
        {
            connection.Open();

            SqliteCommand existsCommand = connection.CreateCommand();
            existsCommand.CommandText = "SELECT Id FROM Users WHERE Login = @Login COLLATE NOCASE LIMIT 1";
            existsCommand.Parameters.AddWithValue("@Login", login);
            if (existsCommand.ExecuteScalar() != null)
            {
                return Conflict("Login already exists");
            }

            string hash = _passwordHasher.HashPassword(newUser, newUser.Password);
            SqliteCommand command = connection.CreateCommand();
            command.CommandText = "INSERT INTO Users (Login, Password) VALUES (@Login, @Password)";
            command.Parameters.AddWithValue("@Login", login);
            command.Parameters.AddWithValue("@Password", hash);
            command.ExecuteNonQuery();
            return Ok();
        }
    }

    [HttpPost("Login")]
    public IActionResult Login(User loginUser)
    {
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
                return Ok(result.Token);
        }
    }

    [HttpPost("Logout")]
    public IActionResult Logout()
    {
        string token = Request.Headers["X-Token"].ToString();
        if (string.IsNullOrWhiteSpace(token))
        {
            return Unauthorized();
        }

        _auth.RevokeToken(token);
        return NoContent();
    }
}
