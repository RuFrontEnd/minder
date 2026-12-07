namespace Domain.Entities;

public sealed class AttachmentCleanupJob
{
    private AttachmentCleanupJob() { }

    public AttachmentCleanupJob(Guid attachmentId, string storageKey, string[] uploadIds)
    {
        Id = Guid.NewGuid();
        AttachmentId = attachmentId;
        StorageKey = storageKey;
        UploadIds = uploadIds;
        NextAttemptAt = DateTimeOffset.UtcNow;
    }

    public Guid Id { get; private set; }
    public Guid AttachmentId { get; private set; }
    public string StorageKey { get; private set; } = null!;
    public string[] UploadIds { get; private set; } = [];
    public DateTimeOffset NextAttemptAt { get; private set; }
    public int Attempts { get; private set; }

    public void ScheduleRetry()
    {
        Attempts++;
        NextAttemptAt = DateTimeOffset.UtcNow.AddMinutes(Math.Min(Attempts, 15));
    }
}
