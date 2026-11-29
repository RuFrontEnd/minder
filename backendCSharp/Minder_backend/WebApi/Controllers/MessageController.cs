using Application.DTOs;
using Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WebAPi.PubSub;
using WebAPi.Realtime;

namespace WebAPi.Controllers;

[Authorize]
[ApiController]
[Route("api/steps/{stepId:guid}/messages")]
public sealed class MessageController(
    MessageService service,
    IProjectEventPublisher projectEventPublisher) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<MessageResponse>>> Get(Guid stepId, CancellationToken ct)
    {
        var result = await service.GetAsync(stepId, UserId(), ct);
        return result is null ? NotFound() : Ok(result);
    }

    [HttpGet("{id:guid}", Name = nameof(GetMessageById))]
    public async Task<ActionResult<MessageResponse>> GetMessageById(Guid stepId, Guid id, CancellationToken ct)
    {
        var result = await service.GetAsync(stepId, id, UserId(), ct);
        return result is null ? NotFound() : Ok(result);
    }

    [HttpPost]
    public async Task<ActionResult<MessageResponse>> Create(Guid stepId, CreateMessageRequest request, CancellationToken ct)
    {
        var userId = UserId();
        var projectId = await service.GetProjectIdAsync(stepId, userId, ct);
        var result = await service.CreateAsync(stepId, userId, request, ct);
        if (result is not null && projectId.HasValue)
        {
            await PublishAsync("message.created", projectId.Value, result);
        }
        return result is null ? NotFound() : CreatedAtAction(nameof(GetMessageById), new { stepId, id = result.Id }, result);
    }

    [HttpPut("{id:guid}")]
    public async Task<ActionResult<MessageResponse>> Update(Guid stepId, Guid id, UpdateMessageRequest request, CancellationToken ct)
    {
        var userId = UserId();
        var projectId = await service.GetProjectIdAsync(stepId, userId, ct);
        var result = await service.UpdateAsync(stepId, id, userId, request, ct);
        if (result is not null && projectId.HasValue)
        {
            await PublishAsync("message.updated", projectId.Value, result);
        }
        return result is null ? NotFound() : Ok(result);
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid stepId, Guid id, CancellationToken ct)
    {
        var userId = UserId();
        var projectId = await service.GetProjectIdAsync(stepId, userId, ct);
        var deleted = await service.DeleteAsync(stepId, id, userId, ct);
        if (!deleted) return NotFound();

        if (projectId.HasValue)
        {
            await PublishAsync(
                "message.deleted",
                projectId.Value,
                new { messageId = id, stepId });
        }
        return NoContent();
    }

    private Task PublishAsync(string eventType, Guid projectId, object data)
    {
        return projectEventPublisher.PublishAsync(
            new ProjectUpdatedEvent(
                eventType,
                projectId,
                data,
                UserId(),
                DateTimeOffset.UtcNow));
    }

    private Guid UserId() => Guid.TryParse(User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value, out var id)
        ? id : Guid.Empty;
}
