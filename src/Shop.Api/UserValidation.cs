public static class UserValidation
{
    public const int MinLoginLength = 3;
    public const int MaxLoginLength = 64;
    public const int MinPasswordLength = 8;
    public const int MaxPasswordLength = 128;

    public static bool ValidateLogin(string? login, out string error)
    {
        string value = login?.Trim() ?? "";
        if (value.Length < MinLoginLength || value.Length > MaxLoginLength)
        {
            error = $"Login must be between {MinLoginLength} and {MaxLoginLength} characters";
            return false;
        }
        foreach (char c in value)
        {
            if (!(char.IsLetterOrDigit(c) || c == '.' || c == '_' || c == '-' || c == '@'))
            {
                error = "Login contains invalid characters";
                return false;
            }
        }
        error = "";
        return true;
    }

    public static bool ValidatePassword(string? password, out string error)
    {
        string value = password ?? "";
        if (value.Length < MinPasswordLength || value.Length > MaxPasswordLength)
        {
            error = $"Password must be between {MinPasswordLength} and {MaxPasswordLength} characters";
            return false;
        }
        if (string.IsNullOrWhiteSpace(value))
        {
            error = "Password is required";
            return false;
        }
        error = "";
        return true;
    }
}
