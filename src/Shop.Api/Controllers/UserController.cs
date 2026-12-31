using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;

[ApiController]
[Route("api/[controller]")]
public class UserController : ControllerBase
{
    private readonly IConfiguration _config;
    private readonly PasswordHasher<User> _passwordHasher;
    private readonly LoginAttemptLimiter _loginLimiter;

    public UserController(IConfiguration config, PasswordHasher<User> passwordHasher, LoginAttemptLimiter loginLimiter)
    {
        _config = config;
        _passwordHasher = passwordHasher;
        _loginLimiter = loginLimiter;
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
        if (string.IsNullOrWhiteSpace(loginUser.Login) || string.IsNullOrWhiteSpace(loginUser.Password))
        {
            return BadRequest("Login and password are required");
        }

        string limiterKey = LoginAttemptLimiter.NormalizeKey(loginUser.Login);
        if (_loginLimiter.IsLockedOut(limiterKey, out TimeSpan retryAfter))
        {
            Response.Headers.RetryAfter = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds)).ToString(CultureInfo.InvariantCulture);
            return StatusCode(StatusCodes.Status429TooManyRequests, "Too many failed login attempts. Try again later.");
        }

        string connectionString = _config.GetConnectionString("ShopDb") ?? "";
        int userId = 0;
        string storedHash = "";
        using (SqliteConnection connection = new SqliteConnection(connectionString))
        {
            connection.Open();
            SqliteCommand command = connection.CreateCommand();
            command.CommandText = "SELECT Id, Password FROM Users WHERE Login = @Login COLLATE NOCASE LIMIT 1";
            command.Parameters.AddWithValue("@Login", loginUser.Login.Trim());
            using (SqliteDataReader reader = command.ExecuteReader())
            {
                if (reader.Read())
                {
                    userId = Convert.ToInt32(reader["Id"]);
                    storedHash = Convert.ToString(reader["Password"]) ?? "";
                }
            }

            if (userId == 0 || !VerifyPassword(connection, userId, storedHash, loginUser))
            {
                _loginLimiter.RecordFailure(limiterKey);
                return Unauthorized();
            }

            _loginLimiter.Reset(limiterKey);

            string token = AuthTokens.Generate();
            DateTime now = DateTime.UtcNow;
            int lifetimeHours = Math.Max(1, _config.GetValue<int?>("Auth:TokenLifetimeHours") ?? 8);
            string createdAt = now.ToString("O", CultureInfo.InvariantCulture);
            string expiresAt = now.AddHours(lifetimeHours).ToString("O", CultureInfo.InvariantCulture);

            SqliteCommand cleanupCommand = connection.CreateCommand();
            cleanupCommand.CommandText = "DELETE FROM AuthTokens WHERE ExpiresAt <= @Now OR RevokedAt IS NOT NULL";
            cleanupCommand.Parameters.AddWithValue("@Now", createdAt);
            cleanupCommand.ExecuteNonQuery();

            SqliteCommand insertCommand = connection.CreateCommand();
            insertCommand.CommandText = "INSERT INTO AuthTokens (UserId, TokenHash, CreatedAt, ExpiresAt, RevokedAt) VALUES (@UserId, @TokenHash, @CreatedAt, @ExpiresAt, NULL)";
            insertCommand.Parameters.AddWithValue("@UserId", userId);
            insertCommand.Parameters.AddWithValue("@TokenHash", AuthTokens.Hash(token));
            insertCommand.Parameters.AddWithValue("@CreatedAt", createdAt);
            insertCommand.Parameters.AddWithValue("@ExpiresAt", expiresAt);
            insertCommand.ExecuteNonQuery();
            return Ok(token);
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

        string connectionString = _config.GetConnectionString("ShopDb") ?? "";
        using (SqliteConnection connection = new SqliteConnection(connectionString))
        {
            connection.Open();
            SqliteCommand command = connection.CreateCommand();
            command.CommandText = "UPDATE AuthTokens SET RevokedAt = @Now WHERE TokenHash = @TokenHash AND RevokedAt IS NULL";
            command.Parameters.AddWithValue("@Now", DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture));
            command.Parameters.AddWithValue("@TokenHash", AuthTokens.Hash(token.Trim()));
            command.ExecuteNonQuery();
        }
        return NoContent();
    }

    private bool VerifyPassword(SqliteConnection connection, int userId, string storedHash, User loginUser)
    {
        if (IsLegacySha256Hash(storedHash))
        {
            byte[] legacyHash = SHA256.HashData(Encoding.UTF8.GetBytes(loginUser.Password));
            byte[] storedBytes = Convert.FromHexString(storedHash);
            if (!CryptographicOperations.FixedTimeEquals(legacyHash, storedBytes))
            {
                return false;
            }
            UpdatePasswordHash(connection, userId, _passwordHasher.HashPassword(loginUser, loginUser.Password));
            return true;
        }

        PasswordVerificationResult result;
        try
        {
            result = _passwordHasher.VerifyHashedPassword(loginUser, storedHash, loginUser.Password);
        }
        catch (FormatException)
        {
            return false;
        }

        if (result == PasswordVerificationResult.Failed)
        {
            return false;
        }
        if (result == PasswordVerificationResult.SuccessRehashNeeded)
        {
            UpdatePasswordHash(connection, userId, _passwordHasher.HashPassword(loginUser, loginUser.Password));
        }
        return true;
    }

    private static void UpdatePasswordHash(SqliteConnection connection, int userId, string newHash)
    {
        SqliteCommand command = connection.CreateCommand();
        command.CommandText = "UPDATE Users SET Password = @Password WHERE Id = @Id";
        command.Parameters.AddWithValue("@Password", newHash);
        command.Parameters.AddWithValue("@Id", userId);
        command.ExecuteNonQuery();
    }

    private static bool IsLegacySha256Hash(string value)
    {
        if (value.Length != 64)
        {
            return false;
        }
        foreach (char c in value)
        {
            bool hex = (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F');
            if (!hex)
            {
                return false;
            }
        }
        return true;
    }
}
