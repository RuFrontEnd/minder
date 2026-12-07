namespace Domain.Provider;

public interface IAttachmentLockProvider
{
    Task<IAsyncDisposable> AcquireAsync(Guid attachmentId, CancellationToken ct);
}
