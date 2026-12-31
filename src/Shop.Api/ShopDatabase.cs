using Microsoft.Data.Sqlite;

public static class ShopDatabase
{
    public static string ResolveConnectionString(string? configured, string contentRoot)
    {
        string raw = string.IsNullOrWhiteSpace(configured)
            ? "Data Source=database/shop.db"
            : configured;

        SqliteConnectionStringBuilder builder = new SqliteConnectionStringBuilder(raw);
        string dataSource = builder.DataSource;
        if (string.IsNullOrWhiteSpace(dataSource)
            || dataSource == ":memory:"
            || Path.IsPathRooted(dataSource))
        {
            return builder.ConnectionString;
        }

        string baseDirectory = contentRoot;
        DirectoryInfo? directory = new DirectoryInfo(contentRoot);
        while (directory != null)
        {
            if (File.Exists(Path.Combine(directory.FullName, "Shop.slnx")))
            {
                baseDirectory = directory.FullName;
                break;
            }
            directory = directory.Parent;
        }

        builder.DataSource = Path.GetFullPath(Path.Combine(baseDirectory, dataSource));
        return builder.ConnectionString;
    }

    public static void EnsureSchema(string connectionString)
    {
        string[] statements =
        {
            "CREATE TABLE IF NOT EXISTS Products (Id INTEGER PRIMARY KEY AUTOINCREMENT, Name TEXT, Quantity INTEGER, Price REAL)",
            "CREATE TABLE IF NOT EXISTS Orders (Id INTEGER PRIMARY KEY AUTOINCREMENT, Date TEXT)",
            "CREATE TABLE IF NOT EXISTS OrderItems (Id INTEGER PRIMARY KEY AUTOINCREMENT, OrderId INTEGER, ProductId INTEGER, Quantity INTEGER, Price REAL)",
            "CREATE TABLE IF NOT EXISTS Users (Id INTEGER PRIMARY KEY AUTOINCREMENT, Login TEXT, Password TEXT)",
            "CREATE TABLE IF NOT EXISTS Tokens (Id INTEGER PRIMARY KEY AUTOINCREMENT, UserId INTEGER, Value TEXT)",
            "CREATE TABLE IF NOT EXISTS AuthTokens (Id INTEGER PRIMARY KEY AUTOINCREMENT, UserId INTEGER NOT NULL, TokenHash TEXT NOT NULL UNIQUE, CreatedAt TEXT NOT NULL, ExpiresAt TEXT NOT NULL, RevokedAt TEXT)"
        };

        using (SqliteConnection connection = new SqliteConnection(connectionString))
        {
            connection.Open();
            foreach (string statement in statements)
            {
                SqliteCommand command = connection.CreateCommand();
                command.CommandText = statement;
                command.ExecuteNonQuery();
            }
        }
    }
}
