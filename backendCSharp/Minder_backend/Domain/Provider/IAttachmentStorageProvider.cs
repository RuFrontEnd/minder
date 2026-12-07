namespace Domain.Provider;

public sealed record StoragePart(int PartNumber, string ETag);

public interface IAttachmentStorageProvider
{
    Task<string> CreateMultipartUploadAsync(string key, string contentType, CancellationToken ct);
    Task<string> CreatePartUploadUrlAsync(string key, string uploadId, int partNumber, CancellationToken ct);
    Task<string> CreateDownloadUrlAsync(string key, CancellationToken ct);
    Task<string> CreateFileDownloadUrlAsync(string key, string fileName, CancellationToken ct);
    Task<IReadOnlyList<StoragePart>> ListPartsAsync(string key, string uploadId, CancellationToken ct);
    Task<Stream> GetObjectStreamAsync(string key, CancellationToken ct);
    Task CompleteMultipartUploadAsync(string key, string uploadId, IReadOnlyList<StoragePart> parts, CancellationToken ct);
    Task AbortMultipartUploadAsync(string key, string uploadId, CancellationToken ct);
    Task AbortMultipartUploadIfExistsAsync(string key, string uploadId, CancellationToken ct);
    Task DeleteObjectAsync(string key, CancellationToken ct);
}
