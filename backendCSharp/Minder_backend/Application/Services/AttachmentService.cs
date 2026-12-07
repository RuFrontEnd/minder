using System.Security.Cryptography;
using Application.DTOs;
using Domain.Entities;
using Domain.Provider;
using Domain.Repositories;
using Microsoft.Extensions.Logging;

namespace Application.Services;

public sealed class AttachmentService(IAttachmentRepository repository, IAttachmentStorageProvider storage, IAttachmentLockProvider locks, ILogger<AttachmentService> logger)
{
    private const int ChunkSize = 10 * 1024 * 1024;
    private const long MaxFileSize = 5L * 1024 * 1024 * 1024;

    public async Task<UploadSessionResponse?> CreateUploadSessionAsync(Guid userId, CreateUploadSessionRequest request, CancellationToken ct)
    {
        if (userId == Guid.Empty || request.StepId == Guid.Empty || !await repository.CanUserAccessStepAsync(request.StepId, userId, ct) ||
            string.IsNullOrWhiteSpace(request.FileName) || request.FileName.Length > 255 ||
            string.IsNullOrWhiteSpace(request.ContentType) || request.FileSize <= 0 || request.FileSize > MaxFileSize ||
            string.IsNullOrWhiteSpace(request.ContentHash) || request.ContentHash.Length != 64 || !request.ContentHash.All(Uri.IsHexDigit)) return null;
        var attachmentId = Guid.NewGuid();
        var chunks = checked((int)((request.FileSize + ChunkSize - 1) / ChunkSize));
        var key = $"attachments/{userId:D}/{attachmentId:D}{Path.GetExtension(request.FileName)}";
        var hash = request.ContentHash.ToLowerInvariant();
        var uploadId = await storage.CreateMultipartUploadAsync(key, request.ContentType.Trim(), ct);
        try
        {
            var attachment = new AttachmentEntity(userId, request.StepId, request.FileName.Trim(), request.ContentType.Trim(), request.FileSize, hash, key);
            var session = new UploadSessionEntity(attachment.Id, uploadId, key, hash, request.FileSize, ChunkSize, chunks, DateTimeOffset.UtcNow.AddHours(24));
            await repository.AddAsync(attachment, session, ct);
            return Map(session, attachment);
        }

        catch (Exception ex)
        {
            try { await storage.AbortMultipartUploadAsync(key, uploadId, CancellationToken.None); }
            catch (Exception cleanup) { logger.LogError(cleanup, "Failed to abort upload {UploadId}", uploadId); }
            logger.LogError(ex, "Failed to persist upload session {UploadId}", uploadId);
            throw;
        }
    }

    public async Task<IReadOnlyList<AttachmentResponse>?> GetAttachmentsAsync(Guid userId, Guid stepId, CancellationToken ct)
    {
        if (!await repository.CanUserAccessStepAsync(stepId, userId, ct)) return null;
        var attachments = await repository.GetReadyAttachmentsAsync(stepId, userId, ct);
        var responses = new List<AttachmentResponse>(attachments.Count);
        foreach (var attachment in attachments)
        {
            responses.Add(new AttachmentResponse(
                attachment.Id,
                attachment.StepId,
                attachment.FileName,
                attachment.ContentType,
                attachment.FileSize,
                attachment.Status,
                attachment.CreatedAt,
                await storage.CreateDownloadUrlAsync(attachment.StorageKey, ct)));
        }
        return responses;
    }

    public async Task<PartUploadUrlResponse?> GetPartUrlAsync(Guid userId, Guid uploadId, int partNumber, CancellationToken ct)
    {
        var session = await repository.GetSessionAsync(uploadId, userId, ct);
        if (session is null || session.ExpiresAt <= DateTimeOffset.UtcNow || session.Status is not ("Created" or "Uploading") ||
            partNumber < 1 || partNumber > session.TotalChunks) return null;
        return new PartUploadUrlResponse(partNumber, await storage.CreatePartUploadUrlAsync(session.StorageKey, session.StorageUploadId, partNumber, ct));
    }

    public async Task<AttachmentDownloadUrlResponse?> GetFileDownloadUrlAsync(Guid userId, Guid attachmentId, CancellationToken ct)
    {
        var attachment = await repository.GetAttachmentAsync(attachmentId, userId, ct);
        if (attachment is null || attachment.Status != "Ready" || attachment.StepId is not Guid stepId ||
            !await repository.CanUserAccessStepAsync(stepId, userId, ct)) return null;

        return new AttachmentDownloadUrlResponse(
            await storage.CreateFileDownloadUrlAsync(attachment.StorageKey, attachment.FileName, ct));
    }

    public async Task<bool> DeleteAttachmentAsync(Guid userId, Guid attachmentId, CancellationToken ct)
    {
        var attachment = await repository.GetAttachmentAsync(attachmentId, userId, ct);
        if (attachment is null || attachment.Status != "Ready" || attachment.StepId is not Guid stepId ||
            !await repository.CanUserAccessStepAsync(stepId, userId, ct)) return false;

        await storage.DeleteObjectAsync(attachment.StorageKey, ct);
        repository.RemoveAttachment(attachment);
        await repository.SaveChangesAsync(CancellationToken.None);
        return true;
    }

    public async Task<UploadProgressResponse?> GetProgressAsync(Guid userId, Guid uploadId, CancellationToken ct)
    {
        var session = await repository.GetSessionAsync(uploadId, userId, ct);
        if (session is null) return null;
        var parts = await storage.ListPartsAsync(session.StorageKey, session.StorageUploadId, ct);
        var uploaded = parts.OrderBy(p => p.PartNumber).Select(p => new UploadedPartResponse(p.PartNumber, p.ETag)).ToList();
        var set = parts.Select(p => p.PartNumber).ToHashSet();
        return new UploadProgressResponse(uploadId, session.Status, session.TotalChunks, uploaded,
            Enumerable.Range(1, session.TotalChunks).Where(p => !set.Contains(p)).ToList());
    }

    public async Task<bool> CompleteAsync(Guid userId, Guid uploadId, CompleteUploadRequest request, CancellationToken ct)
    {
        var session = await repository.GetSessionAsync(uploadId, userId, ct);
        if (session is null) return false;
        await using var attachmentLock = await locks.AcquireAsync(session.AttachmentId, ct);
        session = await repository.ReloadSessionAsync(session, userId, ct);
        if (session is null) return false;
        if (session.Status == "Completed") return true;
        if (session.Status is not ("Created" or "Uploading" or "Completing") || session.ExpiresAt <= DateTimeOffset.UtcNow) return false;
        var submitted = request.Parts.OrderBy(p => p.PartNumber).ToList();
        if (submitted.Count != session.TotalChunks || submitted.Select(p => p.PartNumber).Distinct().Count() != session.TotalChunks ||
            submitted.Any(p => p.PartNumber < 1 || p.PartNumber > session.TotalChunks || string.IsNullOrWhiteSpace(p.ETag))) return false;
        var actual = await storage.ListPartsAsync(session.StorageKey, session.StorageUploadId, ct);
        var actualByNumber = actual.ToDictionary(p => p.PartNumber);
        if (submitted.Any(p => !actualByNumber.TryGetValue(p.PartNumber, out var a) || a.ETag != p.ETag)) return false;
        session.SetStatus("Completing");
        await repository.SaveChangesAsync(ct);
        try
        {
            await storage.CompleteMultipartUploadAsync(session.StorageKey, session.StorageUploadId,
                submitted.Select(p => new StoragePart(p.PartNumber, p.ETag)).ToList(), ct);
            await using var stream = await storage.GetObjectStreamAsync(session.StorageKey, ct);
            var hash = Convert.ToHexString(await SHA256.HashDataAsync(stream, ct)).ToLowerInvariant();
            var attachment = await repository.GetAttachmentAsync(session.AttachmentId, userId, ct);
            if (attachment is null || hash != session.ContentHash)
            {
                session.SetStatus("Failed");
                attachment?.SetStatus("Failed");
                await repository.SaveChangesAsync(ct);
                await storage.DeleteObjectAsync(session.StorageKey, ct);
                return false;
            }
            session.SetStatus("Completed");
            attachment.SetStatus("Ready");
            await repository.SaveChangesAsync(ct);
            return true;
        }
        catch
        {
            session.SetStatus("Failed");
            var failedAttachment = await repository.GetAttachmentByIdAsync(session.AttachmentId, CancellationToken.None);
            failedAttachment?.SetStatus("Failed");
            await repository.SaveChangesAsync(CancellationToken.None);
            try { await storage.AbortMultipartUploadAsync(session.StorageKey, session.StorageUploadId, CancellationToken.None); }
            catch (Exception cleanup) { logger.LogError(cleanup, "Failed to abort failed upload {UploadId}", session.Id); }
            throw;
        }
    }

    public async Task<bool> CancelAsync(Guid userId, Guid uploadId, CancellationToken ct)
    {
        var session = await repository.GetSessionAsync(uploadId, userId, ct);
        if (session is null) return false;
        await using var attachmentLock = await locks.AcquireAsync(session.AttachmentId, ct);
        session = await repository.ReloadSessionAsync(session, userId, ct);
        if (session is null) return false;
        if (session.Status == "Aborted") return true;
        if (session.Status is "Completed" or "Failed" or "Expired") return false;
        await storage.AbortMultipartUploadAsync(session.StorageKey, session.StorageUploadId, ct);
        var attachment = await repository.GetAttachmentAsync(session.AttachmentId, userId, ct);
        repository.RemoveUploadSession(session);
        if (attachment is not null) repository.RemoveAttachment(attachment);
        await repository.SaveChangesAsync(ct);
        return true;
    }

    public async Task CleanupExpiredAsync(CancellationToken ct)
    {
        foreach (var session in await repository.GetExpiredSessionsAsync(DateTimeOffset.UtcNow, ct))
        {
            try { await storage.AbortMultipartUploadAsync(session.StorageKey, session.StorageUploadId, ct); } catch (Exception ex) { logger.LogError(ex, "Failed to abort expired upload {UploadId}", session.Id); }
            session.SetStatus("Expired");
            var attachment = await repository.GetAttachmentByIdAsync(session.AttachmentId, ct);
            attachment?.SetStatus("Failed");
            await repository.SaveChangesAsync(ct);
        }
    }

    private static UploadSessionResponse Map(UploadSessionEntity s, AttachmentEntity a) =>
        new(s.Id, a.Id, a.FileName, a.ContentType, a.FileSize, a.ContentHash, s.ChunkSize, s.TotalChunks, s.Status, s.ExpiresAt);
}
