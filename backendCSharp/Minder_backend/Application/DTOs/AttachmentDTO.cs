namespace Application.DTOs;

public sealed record CreateUploadSessionRequest(Guid StepId, string FileName, string ContentType, long FileSize, string ContentHash);
public sealed record UploadedPartResponse(int PartNumber, string ETag);
public sealed record UploadSessionResponse(Guid UploadId, Guid AttachmentId, string FileName, string ContentType, long FileSize, string ContentHash, int ChunkSize, int TotalChunks, string Status, DateTimeOffset ExpiresAt);
public sealed record PartUploadUrlResponse(int PartNumber, string Url);
public sealed record UploadProgressResponse(Guid UploadId, string Status, int TotalChunks, IReadOnlyList<UploadedPartResponse> UploadedParts, IReadOnlyList<int> MissingParts);
public sealed record CompleteUploadRequest(IReadOnlyList<UploadedPartResponse> Parts);
public sealed record AttachmentResponse(Guid Id, Guid? StepId, string FileName, string ContentType, long FileSize, string Status, DateTimeOffset CreatedAt, string DownloadUrl);
/// <summary>A temporary URL for downloading an attachment.</summary>
public sealed record AttachmentDownloadUrlResponse(string Url);
