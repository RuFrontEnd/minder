namespace Domain.Entities;

public sealed class AttachmentEntity
{
    private AttachmentEntity() { }
    public AttachmentEntity(Guid ownerId, Guid stepId, string fileName, string contentType, long fileSize, string contentHash, string storageKey)
    {
        Id = Guid.NewGuid(); OwnerId = ownerId; StepId = stepId; FileName = fileName; ContentType = contentType;
        FileSize = fileSize; ContentHash = contentHash; StorageKey = storageKey;
        Status = "Uploading"; CreatedAt = DateTimeOffset.UtcNow;
    }
    public Guid Id { get; private set; }
    public Guid OwnerId { get; private set; }
    public Guid? StepId { get; private set; }
    public string FileName { get; private set; } = null!;
    public string ContentType { get; private set; } = null!;
    public long FileSize { get; private set; }
    public string ContentHash { get; private set; } = null!;
    public string StorageKey { get; private set; } = null!;
    public string Status { get; private set; } = null!;
    public DateTimeOffset CreatedAt { get; private set; }
    public void SetStatus(string status) => Status = status;
}
