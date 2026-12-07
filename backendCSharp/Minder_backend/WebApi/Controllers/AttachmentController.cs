using System.Security.Claims;
using Application.DTOs;
using Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace WebAPi.Controllers;

[Authorize, ApiController, Route("api/attachments")]
public sealed class AttachmentController(AttachmentService service) : ControllerBase
{
    [HttpPost("uploads")]
    public async Task<ActionResult<UploadSessionResponse>> Create(CreateUploadSessionRequest request, CancellationToken ct)
    {
        var result = await service.CreateUploadSessionAsync(UserId(), request, ct);
        return result is null ? BadRequest(new { message = "Invalid upload metadata." }) : Ok(result);
    }
    [HttpGet("steps/{stepId:guid}")]
    public async Task<ActionResult<IReadOnlyList<AttachmentResponse>>> List(Guid stepId, CancellationToken ct) =>
        (await service.GetAttachmentsAsync(UserId(), stepId, ct)) is { } result ? Ok(result) : Forbid();
    /// <summary>Returns a short-lived URL for downloading a ready attachment.</summary>
    [HttpGet("{attachmentId:guid}/download-url")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    [ProducesResponseType(typeof(AttachmentDownloadUrlResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<AttachmentDownloadUrlResponse>> DownloadUrl(Guid attachmentId, CancellationToken ct) =>
        (await service.GetFileDownloadUrlAsync(UserId(), attachmentId, ct)) is { } result ? Ok(result) : NotFound();
    /// <summary>Deletes a ready attachment owned by the current user.</summary>
    [HttpDelete("{attachmentId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Delete(Guid attachmentId, CancellationToken ct) =>
        await service.DeleteAttachmentAsync(UserId(), attachmentId, ct) ? NoContent() : NotFound();
    [HttpGet("uploads/{uploadId:guid}/parts/{partNumber:int}/url")]
    public async Task<ActionResult<PartUploadUrlResponse>> PartUrl(Guid uploadId, int partNumber, CancellationToken ct) =>
        (await service.GetPartUrlAsync(UserId(), uploadId, partNumber, ct)) is { } result ? Ok(result) : NotFound();
    [HttpGet("uploads/{uploadId:guid}")]
    public async Task<ActionResult<UploadProgressResponse>> Progress(Guid uploadId, CancellationToken ct) =>
        (await service.GetProgressAsync(UserId(), uploadId, ct)) is { } result ? Ok(result) : NotFound();
    [HttpPost("uploads/{uploadId:guid}/complete")]
    public async Task<IActionResult> Complete(Guid uploadId, CompleteUploadRequest request, CancellationToken ct) =>
        await service.CompleteAsync(UserId(), uploadId, request, ct) ? Ok() : BadRequest(new { message = "Upload could not be completed." });
    [HttpPost("uploads/{uploadId:guid}/cancel")]
    public async Task<IActionResult> Cancel(Guid uploadId, CancellationToken ct) =>
        await service.CancelAsync(UserId(), uploadId, ct) ? NoContent() : NotFound();
    private Guid UserId() => Guid.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out var id) ? id : Guid.Empty;
}
