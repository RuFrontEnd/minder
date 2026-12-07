using Domain.Entities;

namespace Domain.Repositories;

public interface IAttachmentRepository
{
    Task<UploadSessionEntity?> GetSessionAsync(Guid uploadId, Guid userId, CancellationToken ct);
    Task<UploadSessionEntity?> ReloadSessionAsync(UploadSessionEntity session, Guid userId, CancellationToken ct);
    Task<AttachmentEntity?> GetAttachmentAsync(Guid id, Guid userId, CancellationToken ct);
    Task<AttachmentEntity?> GetAttachmentByIdAsync(Guid id, CancellationToken ct);
    Task<bool> CanUserAccessStepAsync(Guid stepId, Guid userId, CancellationToken ct);
    Task<IReadOnlyList<AttachmentEntity>> GetReadyAttachmentsAsync(Guid stepId, Guid userId, CancellationToken ct);
    Task AddAsync(AttachmentEntity attachment, UploadSessionEntity session, CancellationToken ct);
    void RemoveAttachment(AttachmentEntity attachment);
    void RemoveUploadSession(UploadSessionEntity session);
    Task<IReadOnlyList<UploadSessionEntity>> GetExpiredSessionsAsync(DateTimeOffset now, CancellationToken ct);
    Task SaveChangesAsync(CancellationToken ct);
}
