using Application.DTOs;
using Application.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using WebAPi.PubSub;
using WebAPi.Realtime;

namespace WebAPi.Controllers;

[Authorize]
[ApiController]
[Route("api/steps/{stepId:guid}/tasks")]
public sealed class TaskController(
    TaskService service,
    IProjectEventPublisher projectEventPublisher) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<TaskResponse>>> Get(Guid stepId, CancellationToken ct)
    {
        var result = await service.GetAsync(stepId, UserId(), ct);
        return result is null ? NotFound() : Ok(result);
    }

    [HttpGet("{id:guid}", Name = nameof(GetTaskById))]
    public async Task<ActionResult<TaskResponse>> GetTaskById(Guid stepId, Guid id, CancellationToken ct)
    {
        var result = await service.GetAsync(stepId, id, UserId(), ct);
        return result is null ? NotFound() : Ok(result);
    }

    [HttpPost]
    public async Task<ActionResult<TaskResponse>> Create(Guid stepId, CreateTaskRequest request, CancellationToken ct)
    {
        var userId = UserId();
        var projectId = await service.GetProjectIdAsync(stepId, userId, ct);
        var result = await service.CreateAsync(stepId, userId, request, ct);
        if (result is not null && projectId.HasValue)
        {
            await PublishAsync("task.created", projectId.Value, result);
        }
        return result is null ? NotFound() : CreatedAtAction(nameof(GetTaskById), new { stepId, id = result.Id }, result);
    }

    [HttpPut("{id:guid}")]
    public async Task<ActionResult<TaskResponse>> Update(Guid stepId, Guid id, UpdateTaskRequest request, CancellationToken ct)
    {
        var userId = UserId();
        var projectId = await service.GetProjectIdAsync(stepId, userId, ct);
        var result = await service.UpdateAsync(stepId, id, userId, request, ct);
        if (result is not null && projectId.HasValue)
        {
            await PublishAsync("task.updated", projectId.Value, result);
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
                "task.deleted",
                projectId.Value,
                new { taskId = id, stepId });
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
