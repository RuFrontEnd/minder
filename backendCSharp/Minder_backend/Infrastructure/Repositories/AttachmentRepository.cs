using Domain.Entities;
using Domain.Repositories;
using Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace Infrastructure.Repositories;

public sealed class AttachmentRepository(ApplicationDbContext db) : IAttachmentRepository
{
    public Task<UploadSessionEntity?> GetSessionAsync(Guid uploadId, Guid userId, CancellationToken ct) =>
        db.UploadSessions.Where(s => s.Id == uploadId &&
            db.Attachments.Any(a => a.Id == s.AttachmentId && a.OwnerId == userId)).FirstOrDefaultAsync(ct);
    public async Task<UploadSessionEntity?> ReloadSessionAsync(UploadSessionEntity session, Guid userId, CancellationToken ct)
    {
        var entry = db.Entry(session);
        await entry.ReloadAsync(ct);
        if (entry.State == EntityState.Detached ||
            !await db.Attachments.AnyAsync(a => a.Id == session.AttachmentId && a.OwnerId == userId, ct)) return null;
        return session;
    }
    public Task<AttachmentEntity?> GetAttachmentAsync(Guid id, Guid userId, CancellationToken ct) =>
        db.Attachments.FirstOrDefaultAsync(a => a.Id == id && a.OwnerId == userId, ct);
    public Task<AttachmentEntity?> GetAttachmentByIdAsync(Guid id, CancellationToken ct) =>
        db.Attachments.FirstOrDefaultAsync(a => a.Id == id, ct);
    public Task<bool> CanUserAccessStepAsync(Guid stepId, Guid userId, CancellationToken ct) =>
        db.Steps.AnyAsync(s => s.Id == stepId && (s.Owner == userId || s.Creator == userId), ct);
    public async Task<IReadOnlyList<AttachmentEntity>> GetReadyAttachmentsAsync(Guid stepId, Guid userId, CancellationToken ct) =>
        await db.Attachments
            .Where(a => a.StepId == stepId && a.OwnerId == userId && a.Status == "Ready")
            .OrderBy(a => a.CreatedAt)
            .ToListAsync(ct);
    public async Task AddAsync(AttachmentEntity attachment, UploadSessionEntity session, CancellationToken ct)
    {
        await db.Attachments.AddAsync(attachment, ct);
        await db.UploadSessions.AddAsync(session, ct);
        await db.SaveChangesAsync(ct);
    }
    public void RemoveAttachment(AttachmentEntity attachment) => db.Attachments.Remove(attachment);
    public void RemoveUploadSession(UploadSessionEntity session) => db.UploadSessions.Remove(session);
    public async Task<IReadOnlyList<UploadSessionEntity>> GetExpiredSessionsAsync(DateTimeOffset now, CancellationToken ct) =>
        await db.UploadSessions.Where(s => s.ExpiresAt <= now &&
            (s.Status == "Created" || s.Status == "Uploading" || s.Status == "Completing")).ToListAsync(ct);
    public Task SaveChangesAsync(CancellationToken ct) => db.SaveChangesAsync(ct);
}
