using Microsoft.AspNetCore.Identity;
using Microsoft.Data.Sqlite;
using System.Text;

public static class AdminCli
{
    public static int Run(string connectionString, string[] args)
    {
        string? login = GetOption(args, "--login") ?? Environment.GetEnvironmentVariable("SHOP_ADMIN_LOGIN");
        if (string.IsNullOrWhiteSpace(login))
        {
            Console.Write("Admin login: ");
            login = Console.ReadLine();
        }
        login = login?.Trim() ?? "";

        string password = Environment.GetEnvironmentVariable("SHOP_ADMIN_PASSWORD") ?? "";
        if (password.Length == 0)
        {
            password = ReadPassword("Admin password: ");
            string confirm = ReadPassword("Confirm password: ");
            if (password != confirm)
            {
                Console.Error.WriteLine("Passwords do not match");
                return 1;
            }
        }

        if (!UserValidation.ValidateLogin(login, out string loginError))
        {
            Console.Error.WriteLine(loginError);
            return 1;
        }
        if (!UserValidation.ValidatePassword(password, out string passwordError))
        {
            Console.Error.WriteLine(passwordError);
            return 1;
        }

        ShopDatabase.EnsureSchema(connectionString);

        using (SqliteConnection connection = new SqliteConnection(connectionString))
        {
            connection.Open();

            SqliteCommand existsCommand = connection.CreateCommand();
            existsCommand.CommandText = "SELECT Id FROM Users WHERE Login = @Login COLLATE NOCASE LIMIT 1";
            existsCommand.Parameters.AddWithValue("@Login", login);
            object? existing = existsCommand.ExecuteScalar();
            if (existing != null)
            {
                Console.Error.WriteLine("User already exists");
                return 1;
            }

            PasswordHasher<User> hasher = new PasswordHasher<User>();
            User user = new User { Login = login };
            string hash = hasher.HashPassword(user, password);

            SqliteCommand insertCommand = connection.CreateCommand();
            insertCommand.CommandText = "INSERT INTO Users (Login, Password) VALUES (@Login, @Password)";
            insertCommand.Parameters.AddWithValue("@Login", login);
            insertCommand.Parameters.AddWithValue("@Password", hash);
            insertCommand.ExecuteNonQuery();
        }

        Console.WriteLine($"Admin user '{login}' created");
        return 0;
    }

    private static string? GetOption(string[] args, string name)
    {
        for (int i = 0; i < args.Length - 1; i++)
        {
            if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase))
            {
                return args[i + 1];
            }
        }
        return null;
    }

    private static string ReadPassword(string prompt)
    {
        Console.Write(prompt);
        if (Console.IsInputRedirected)
        {
            return Console.ReadLine() ?? "";
        }

        StringBuilder value = new StringBuilder();
        while (true)
        {
            ConsoleKeyInfo key = Console.ReadKey(intercept: true);
            if (key.Key == ConsoleKey.Enter)
            {
                Console.WriteLine();
                break;
            }
            if (key.Key == ConsoleKey.Backspace)
            {
                if (value.Length > 0)
                {
                    value.Length--;
                    Console.Write("\b \b");
                }
                continue;
            }
            if (!char.IsControl(key.KeyChar))
            {
                value.Append(key.KeyChar);
                Console.Write('*');
            }
        }
        return value.ToString();
    }
}
