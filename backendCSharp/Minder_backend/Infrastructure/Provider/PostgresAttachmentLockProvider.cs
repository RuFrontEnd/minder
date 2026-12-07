using Domain.Provider;
using Npgsql;

namespace Infrastructure.Provider;

public sealed class PostgresAttachmentLockProvider(NpgsqlDataSource dataSource) : IAttachmentLockProvider
{
    public async Task<IAsyncDisposable> AcquireAsync(Guid attachmentId, CancellationToken ct)
    {
        var connection = await dataSource.OpenConnectionAsync(ct);
        try
        {
            await using var command = new NpgsqlCommand("SELECT pg_advisory_lock(hashtextextended(@key, 0))", connection);
            command.Parameters.AddWithValue("key", attachmentId.ToString("D"));
            await command.ExecuteNonQueryAsync(ct);
            return new AttachmentLock(connection, attachmentId);
        }
        catch
        {
            await connection.DisposeAsync();
            throw;
        }
    }

    private sealed class AttachmentLock(NpgsqlConnection connection, Guid attachmentId) : IAsyncDisposable
    {
        public async ValueTask DisposeAsync()
        {
            try
            {
                await using var command = new NpgsqlCommand("SELECT pg_advisory_unlock(hashtextextended(@key, 0))", connection);
                command.Parameters.AddWithValue("key", attachmentId.ToString("D"));
                await command.ExecuteNonQueryAsync();
            }
            finally
            {
                await connection.DisposeAsync();
            }
        }
    }
}
