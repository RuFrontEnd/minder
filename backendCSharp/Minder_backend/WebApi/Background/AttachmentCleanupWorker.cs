using Domain.Provider;
using Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace WebAPi.Background;

public sealed class AttachmentCleanupWorker(
    IServiceScopeFactory scopeFactory,
    ILogger<AttachmentCleanupWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(10));
        do
        {
            try
            {
                for (var i = 0; i < 50 && await ProcessNextAsync(stoppingToken); i++) { }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Failed to process attachment cleanup jobs.");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private async Task<bool> ProcessNextAsync(CancellationToken ct)
    {
        using var scope = scopeFactory.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var storage = scope.ServiceProvider.GetRequiredService<IAttachmentStorageProvider>();
        var locks = scope.ServiceProvider.GetRequiredService<IAttachmentLockProvider>();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        var jobs = await db.AttachmentCleanupJobs.FromSqlInterpolated(
            $"SELECT * FROM attachment_cleanup_jobs WHERE next_attempt_at <= {DateTimeOffset.UtcNow} ORDER BY next_attempt_at, id LIMIT 1 FOR UPDATE SKIP LOCKED")
            .ToListAsync(ct);
        var job = jobs.SingleOrDefault();
        if (job is null) return false;

        try
        {
            await using var attachmentLock = await locks.AcquireAsync(job.AttachmentId, ct);
            foreach (var uploadId in job.UploadIds)
            {
                await storage.AbortMultipartUploadIfExistsAsync(job.StorageKey, uploadId, ct);
            }
            await storage.DeleteObjectAsync(job.StorageKey, ct);
            db.AttachmentCleanupJobs.Remove(job);
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Failed to clean up attachment {AttachmentId}; retrying later.", job.AttachmentId);
            job.ScheduleRetry();
        }

        await db.SaveChangesAsync(ct);
        await transaction.CommitAsync(ct);
        return true;
    }
}
