using Amazon.S3;
using Amazon.S3.Model;
using Domain.Provider;
using Microsoft.Extensions.Configuration;

namespace Infrastructure.Provider;

public sealed class S3AttachmentStorageProvider(IAmazonS3 s3, IConfiguration config) : IAttachmentStorageProvider
{
    private string Bucket => config["AWS:BucketName"] ?? throw new InvalidOperationException("AWS:BucketName is not configured.");
    public async Task<string> CreateMultipartUploadAsync(string key, string contentType, CancellationToken ct)
    {
        var result = await s3.InitiateMultipartUploadAsync(new InitiateMultipartUploadRequest { BucketName = Bucket, Key = key, ContentType = contentType }, ct);
        return string.IsNullOrWhiteSpace(result.UploadId) ? throw new InvalidOperationException("S3 did not return an upload id.") : result.UploadId;
    }
    public Task<string> CreatePartUploadUrlAsync(string key, string uploadId, int partNumber, CancellationToken ct) =>
        s3.GetPreSignedURLAsync(new GetPreSignedUrlRequest { BucketName = Bucket, Key = key, UploadId = uploadId, PartNumber = partNumber, Verb = HttpVerb.PUT, Expires = DateTime.UtcNow.AddMinutes(5) });
    public Task<string> CreateDownloadUrlAsync(string key, CancellationToken ct) =>
        s3.GetPreSignedURLAsync(new GetPreSignedUrlRequest { BucketName = Bucket, Key = key, Verb = HttpVerb.GET, Expires = DateTime.UtcNow.AddMinutes(15) });
    public Task<string> CreateFileDownloadUrlAsync(string key, string fileName, CancellationToken ct) =>
        s3.GetPreSignedURLAsync(new GetPreSignedUrlRequest
        {
            BucketName = Bucket,
            Key = key,
            Verb = HttpVerb.GET,
            Expires = DateTime.UtcNow.AddMinutes(5),
            ResponseHeaderOverrides = new ResponseHeaderOverrides
            {
                ContentDisposition = $"attachment; filename*=UTF-8''{Uri.EscapeDataString(fileName)}"
            }
        });
    public async Task<IReadOnlyList<StoragePart>> ListPartsAsync(string key, string uploadId, CancellationToken ct)
    {
        var parts = new List<StoragePart>();
        string? marker = null;
        do
        {
            var result = await s3.ListPartsAsync(new ListPartsRequest { BucketName = Bucket, Key = key, UploadId = uploadId, PartNumberMarker = marker }, ct);
            parts.AddRange(result.Parts?.Select(p => new StoragePart(p.PartNumber.GetValueOrDefault(), p.ETag))
                ?? Enumerable.Empty<StoragePart>());
            marker = result.IsTruncated == true ? result.NextPartNumberMarker?.ToString() : null;
        } while (marker is not null);
        return parts;
    }
    public async Task<Stream> GetObjectStreamAsync(string key, CancellationToken ct) =>
        (await s3.GetObjectAsync(new GetObjectRequest { BucketName = Bucket, Key = key }, ct)).ResponseStream;
    public Task CompleteMultipartUploadAsync(string key, string uploadId, IReadOnlyList<StoragePart> parts, CancellationToken ct) =>
        s3.CompleteMultipartUploadAsync(new CompleteMultipartUploadRequest
        {
            BucketName = Bucket, Key = key, UploadId = uploadId,
            PartETags = parts.OrderBy(p => p.PartNumber).Select(p => new PartETag(p.PartNumber, p.ETag)).ToList()
        }, ct);
    public Task AbortMultipartUploadAsync(string key, string uploadId, CancellationToken ct) =>
        s3.AbortMultipartUploadAsync(new AbortMultipartUploadRequest { BucketName = Bucket, Key = key, UploadId = uploadId }, ct);
    public async Task AbortMultipartUploadIfExistsAsync(string key, string uploadId, CancellationToken ct)
    {
        try
        {
            await AbortMultipartUploadAsync(key, uploadId, ct);
        }
        catch (AmazonS3Exception ex) when (ex.ErrorCode == "NoSuchUpload")
        {
        }
    }
    public Task DeleteObjectAsync(string key, CancellationToken ct) =>
        s3.DeleteObjectAsync(new DeleteObjectRequest { BucketName = Bucket, Key = key }, ct);
}
