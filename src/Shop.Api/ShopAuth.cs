using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;

public enum LoginStatus
{
    Success,
    BadRequest,
    Unauthorized,
    TooManyRequests
}

public sealed class LoginResult
{
    public LoginStatus Status { get; init; }
    public string Token { get; init; } = "";
    public DateTime ExpiresAtUtc { get; init; }
    public string Error { get; init; } = "";
    public int RetryAfterSeconds { get; init; }
}

public sealed record AuthSession(string Login, string ExpiresAt);

public sealed class ShopAuth
{
    private readonly IConfiguration _config;
    private readonly PasswordHasher<User> _passwordHasher;
    private readonly LoginAttemptLimiter _loginLimiter;

    public ShopAuth(IConfiguration config, PasswordHasher<User> passwordHasher, LoginAttemptLimiter loginLimiter)
    {
        _config = config;
        _passwordHasher = passwordHasher;
        _loginLimiter = loginLimiter;
    }

    public LoginResult Login(string? login, string? password)
    {
        if (string.IsNullOrWhiteSpace(login) || string.IsNullOrWhiteSpace(password))
        {
            return new LoginResult
            {
                Status = LoginStatus.BadRequest,
                Error = "Login and password are required"
            };
        }

        string limiterKey = LoginAttemptLimiter.NormalizeKey(login);
        if (_loginLimiter.IsLockedOut(limiterKey, out TimeSpan retryAfter))
        {
            return new LoginResult
            {
                Status = LoginStatus.TooManyRequests,
                RetryAfterSeconds = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds)),
                Error = "Too many failed login attempts. Try again later."
            };
        }

        string connectionString = _config.GetConnectionString("ShopDb") ?? "";
        int userId = 0;
        string storedHash = "";
        using (SqliteConnection connection = new SqliteConnection(connectionString))
        {
            connection.Open();
            SqliteCommand command = connection.CreateCommand();
            command.CommandText = "SELECT Id, Password FROM Users WHERE Login = @Login COLLATE NOCASE LIMIT 1";
            command.Parameters.AddWithValue("@Login", login.Trim());
            using (SqliteDataReader reader = command.ExecuteReader())
            {
                if (reader.Read())
                {
                    userId = Convert.ToInt32(reader["Id"]);
                    storedHash = Convert.ToString(reader["Password"]) ?? "";
                }
            }

            if (userId == 0 || !VerifyPassword(connection, userId, storedHash, login, password))
            {
                _loginLimiter.RecordFailure(limiterKey);
                return new LoginResult { Status = LoginStatus.Unauthorized };
            }

            _loginLimiter.Reset(limiterKey);

            string token = AuthTokens.Generate();
            DateTime now = DateTime.UtcNow;
            int lifetimeHours = Math.Max(1, _config.GetValue<int?>("Auth:TokenLifetimeHours") ?? 8);
            DateTime expiresAt = now.AddHours(lifetimeHours);
            string createdAt = now.ToString("O", CultureInfo.InvariantCulture);
            string expiresAtText = expiresAt.ToString("O", CultureInfo.InvariantCulture);

            SqliteCommand cleanupCommand = connection.CreateCommand();
            cleanupCommand.CommandText = "DELETE FROM AuthTokens WHERE ExpiresAt <= @Now OR RevokedAt IS NOT NULL";
            cleanupCommand.Parameters.AddWithValue("@Now", createdAt);
            cleanupCommand.ExecuteNonQuery();

            SqliteCommand insertCommand = connection.CreateCommand();
            insertCommand.CommandText = "INSERT INTO AuthTokens (UserId, TokenHash, CreatedAt, ExpiresAt, RevokedAt) VALUES (@UserId, @TokenHash, @CreatedAt, @ExpiresAt, NULL)";
            insertCommand.Parameters.AddWithValue("@UserId", userId);
            insertCommand.Parameters.AddWithValue("@TokenHash", AuthTokens.Hash(token));
            insertCommand.Parameters.AddWithValue("@CreatedAt", createdAt);
            insertCommand.Parameters.AddWithValue("@ExpiresAt", expiresAtText);
            insertCommand.ExecuteNonQuery();

            return new LoginResult
            {
                Status = LoginStatus.Success,
                Token = token,
                ExpiresAtUtc = expiresAt
            };
        }
    }

    public bool TokenIsValid(string? token)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            return false;
        }

        string connectionString = _config.GetConnectionString("ShopDb") ?? "";
        using (SqliteConnection connection = new SqliteConnection(connectionString))
        {
            connection.Open();
            SqliteCommand command = connection.CreateCommand();
            command.CommandText = "SELECT Id FROM AuthTokens WHERE TokenHash = @TokenHash AND RevokedAt IS NULL AND ExpiresAt > @Now LIMIT 1";
            command.Parameters.AddWithValue("@TokenHash", AuthTokens.Hash(token.Trim()));
            command.Parameters.AddWithValue("@Now", DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture));
            using (SqliteDataReader reader = command.ExecuteReader())
            {
                return reader.Read();
            }
        }
    }

    public AuthSession? GetSession(string? token)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            return null;
        }

        string connectionString = _config.GetConnectionString("ShopDb") ?? "";
        using (SqliteConnection connection = new SqliteConnection(connectionString))
        {
            connection.Open();
            SqliteCommand command = connection.CreateCommand();
            command.CommandText = "SELECT u.Login, t.ExpiresAt FROM AuthTokens t INNER JOIN Users u ON u.Id = t.UserId WHERE t.TokenHash = @TokenHash AND t.RevokedAt IS NULL AND t.ExpiresAt > @Now LIMIT 1";
            command.Parameters.AddWithValue("@TokenHash", AuthTokens.Hash(token.Trim()));
            command.Parameters.AddWithValue("@Now", DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture));
            using (SqliteDataReader reader = command.ExecuteReader())
            {
                if (reader.Read())
                {
                    return new AuthSession(
                        Convert.ToString(reader["Login"]) ?? "",
                        Convert.ToString(reader["ExpiresAt"]) ?? "");
                }
            }
        }

        return null;
    }

    public void RevokeToken(string? token)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            return;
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
    }

    private bool VerifyPassword(SqliteConnection connection, int userId, string storedHash, string login, string password)
    {
        User user = new User { Login = login, Password = password };
        if (IsLegacySha256Hash(storedHash))
        {
            byte[] legacyHash = SHA256.HashData(Encoding.UTF8.GetBytes(password));
            byte[] storedBytes = Convert.FromHexString(storedHash);
            if (!CryptographicOperations.FixedTimeEquals(legacyHash, storedBytes))
            {
                return false;
            }
            UpdatePasswordHash(connection, userId, _passwordHasher.HashPassword(user, password));
            return true;
        }

        PasswordVerificationResult result;
        try
        {
            result = _passwordHasher.VerifyHashedPassword(user, storedHash, password);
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
            UpdatePasswordHash(connection, userId, _passwordHasher.HashPassword(user, password));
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
