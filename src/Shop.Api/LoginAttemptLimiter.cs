public sealed class LoginAttemptLimiter
{
    private readonly int _maxFailedAttempts;
    private readonly TimeSpan _window;
    private readonly TimeSpan _lockout;
    private readonly object _sync = new();
    private readonly Dictionary<string, List<DateTime>> _failures = new(StringComparer.OrdinalIgnoreCase);

    public LoginAttemptLimiter(IConfiguration configuration)
    {
        _maxFailedAttempts = Math.Max(1, configuration.GetValue<int?>("Auth:MaxFailedLoginAttempts") ?? 5);
        _window = TimeSpan.FromMinutes(Math.Max(1, configuration.GetValue<int?>("Auth:LoginAttemptWindowMinutes") ?? 15));
        _lockout = TimeSpan.FromMinutes(Math.Max(1, configuration.GetValue<int?>("Auth:LoginLockoutMinutes") ?? 15));
    }

    public static string NormalizeKey(string? login)
    {
        return (login ?? "").Trim().ToLowerInvariant();
    }

    public bool IsLockedOut(string key, out TimeSpan retryAfter)
    {
        DateTime now = DateTime.UtcNow;
        lock (_sync)
        {
            List<DateTime>? list = GetActiveFailures(key, now);
            if (list != null && list.Count >= _maxFailedAttempts)
            {
                DateTime lockEnds = list[^1] + _lockout;
                if (lockEnds > now)
                {
                    retryAfter = lockEnds - now;
                    return true;
                }
            }
        }
        retryAfter = TimeSpan.Zero;
        return false;
    }

    public void RecordFailure(string key)
    {
        DateTime now = DateTime.UtcNow;
        lock (_sync)
        {
            List<DateTime> list = GetActiveFailures(key, now) ?? new List<DateTime>();
            list.Add(now);
            _failures[key] = list;
        }
    }

    public void Reset(string key)
    {
        lock (_sync)
        {
            _failures.Remove(key);
        }
    }

    private List<DateTime>? GetActiveFailures(string key, DateTime now)
    {
        if (!_failures.TryGetValue(key, out List<DateTime>? list))
        {
            return null;
        }
        TimeSpan keep = _window > _lockout ? _window : _lockout;
        list.RemoveAll(t => now - t > keep);
        if (list.Count == 0)
        {
            _failures.Remove(key);
            return null;
        }
        return list;
    }
}
