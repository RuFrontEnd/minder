namespace Domain.Entities;

public sealed class UploadSessionEntity
{
    private UploadSessionEntity() { }
    public UploadSessionEntity(Guid attachmentId, string storageUploadId, string storageKey, string contentHash, long totalSize, int chunkSize, int totalChunks, DateTimeOffset expiresAt)
    {
        Id = Guid.NewGuid(); AttachmentId = attachmentId; StorageUploadId = storageUploadId;
        StorageKey = storageKey; ContentHash = contentHash; TotalSize = totalSize;
        ChunkSize = chunkSize; TotalChunks = totalChunks; Status = "Created";
        ExpiresAt = expiresAt; CreatedAt = DateTimeOffset.UtcNow;
    }
    public Guid Id { get; private set; }
    public Guid AttachmentId { get; private set; }
    public string StorageUploadId { get; private set; } = null!;
    public string StorageKey { get; private set; } = null!;
    public string ContentHash { get; private set; } = null!;
    public long TotalSize { get; private set; }
    public int ChunkSize { get; private set; }
    public int TotalChunks { get; private set; }
    public string Status { get; private set; } = null!;
    public DateTimeOffset ExpiresAt { get; private set; }
    public DateTimeOffset CreatedAt { get; private set; }
    public void SetStatus(string status) => Status = status;
}
