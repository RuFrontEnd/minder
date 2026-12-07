using Microsoft.AspNetCore.Mvc;
using Application.Services;
using Application.DTOs;
using Domain.Repositories;
using Microsoft.AspNetCore.Authorization;
using WebAPi.Realtime;
using WebAPi.PubSub;

// For more information on enabling Web API for empty projects, visit https://go.microsoft.com/fwlink/?LinkID=397860

namespace WebAPi.Controllers;

[Route("api/[controller]")]
[ApiController]
public class ProjectController : ControllerBase
{
    // 1. 定義一個私有欄位
    private readonly ProjectService _projectService;
    private readonly IShapeService _shapeService;
    private readonly IProjectEventPublisher _projectEventPublisher;

    // 2. 在建構函式中賦值
    public ProjectController(
        ProjectService projectServer,
        IShapeService shapeService,
        IProjectEventPublisher projectEventPublisher)
    {
        _projectService = projectServer;
        _shapeService = shapeService;
        _projectEventPublisher = projectEventPublisher;
    }

    [Authorize]
    [HttpGet]
    public async Task<ActionResult<IEnumerable<ProjectDTO>>> Get(CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var result = await _projectService.GetAllProjectsAsync(userId, cancellationToken);
        return Ok(result);
    }

    [Authorize]
    [HttpGet("{id:guid}", Name = nameof(GetById))]
    public async Task<ActionResult<ProjectDTO>> GetById(
        Guid id,
        CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var project = await _projectService.GetProjectAsync(id, userId, cancellationToken);
        return project is null ? NotFound() : Ok(project);
    }

    [Authorize]
    [HttpPost]
    public async Task<ActionResult<ProjectDTO>> Create(
        [FromBody] CreateProjectRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Name))
        {
            return BadRequest(new ProblemDetails
            {
                Title = "Invalid project name.",
                Detail = "Project name must not be empty.",
                Status = StatusCodes.Status400BadRequest
            });
        }

        var userIdValue = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var project = await _projectService.CreateProjectAsync(
            userId,
            request.Name,
            cancellationToken);

        return CreatedAtAction(nameof(GetById), new { id = project.Id }, project);
    }

    [Authorize]
    [HttpPut("{id:guid}")]
    public async Task<ActionResult<ProjectDTO>> Update(
        Guid id,
        [FromBody] UpdateProjectRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Name))
        {
            return BadRequest(new ProblemDetails
            {
                Title = "Invalid project name.",
                Detail = "Project name must not be empty.",
                Status = StatusCodes.Status400BadRequest
            });
        }

        var userIdValue = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var project = await _projectService.UpdateProjectNameAsync(
            id,
            userId,
            request.Name,
            cancellationToken);

        return project is null ? NotFound() : Ok(project);
    }

    /// <summary>Returns all steps in a project the current user can access.</summary>
    [Authorize]
    [HttpGet("{id:guid}/steps")]
    [EndpointSummary("Get project steps")]
    [EndpointDescription("Returns all steps belonging to the project when the current user is a project member.")]
    [ProducesResponseType(typeof(IReadOnlyList<StepResponse>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<IReadOnlyList<StepResponse>>> GetSteps(
        Guid id,
        CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var steps = await _shapeService.GetStepsAsync(id, userId, cancellationToken);
        return steps is null ? NotFound() : Ok(steps);
    }

    /// <summary>Returns a step belonging to a project the current user can access.</summary>
    [Authorize]
    [HttpGet("{id:guid}/steps/{stepId:guid}")]
    [EndpointSummary("Get a project step")]
    [EndpointDescription("Returns the requested step when the current user belongs to the project.")]
    [ProducesResponseType(typeof(StepResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<StepResponse>> GetStep(
        Guid id,
        Guid stepId,
        CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var step = await _shapeService.GetStepAsync(
            id,
            stepId,
            userId,
            cancellationToken);
        return step is null ? NotFound() : Ok(step);
    }

    /// <summary>Creates a step in a project where the current user is an owner or member.</summary>
    [Authorize]
    [HttpPost("{id:guid}/steps")]
    [EndpointSummary("Create a project step")]
    [EndpointDescription("Creates a step owned by the authenticated project member and returns the persisted step.")]
    [ProducesResponseType(typeof(StepResponse), StatusCodes.Status201Created)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<StepResponse>> CreateStep(
        Guid id,
        [FromBody] CreateStepRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.Title))
        {
            return BadRequest(new ProblemDetails
            {
                Title = "Invalid step title.",
                Detail = "Step title must not be empty.",
                Status = StatusCodes.Status400BadRequest
            });
        }

        var userIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var step = await _shapeService.CreateStepAsync(id, userId, request, cancellationToken);

        if (step is null) return NotFound();

        await BroadcastProjectEventAsync("step.created", id, step, cancellationToken);

        return CreatedAtAction(
            nameof(GetStep),
            new { id, stepId = step.Id },
            step);
    }

    /// <summary>Updates the canvas position of a step in a project the current user can edit.</summary>
    [Authorize]
    [HttpPatch("{id:guid}/steps/{stepId:guid}/position")]
    [EndpointSummary("Update a project step position")]
    [ProducesResponseType(typeof(StepResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<StepResponse>> UpdateStepPosition(
        Guid id,
        Guid stepId,
        [FromBody] UpdateStepPositionRequest request,
        CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var step = await _shapeService.UpdateStepPositionAsync(
            id,
            stepId,
            userId,
            request,
            cancellationToken);

        if (step is null) return NotFound();

        await BroadcastProjectEventAsync(
            "step.position-updated",
            id,
            step,
            cancellationToken);
        return Ok(step);
    }

    /// <summary>Updates the title, description, and acceptance criteria of a project step.</summary>
    [Authorize]
    [HttpPatch("{id:guid}/steps/{stepId:guid}")]
    [ProducesResponseType(typeof(StepResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<StepResponse>> UpdateStepDetails(
        Guid id,
        Guid stepId,
        [FromBody] UpdateStepDetailsRequest request,
        CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var step = await _shapeService.UpdateStepDetailsAsync(
            id,
            stepId,
            userId,
            request,
            cancellationToken);
        if (step is null) return NotFound();

        await BroadcastProjectEventAsync("step.updated", id, step, cancellationToken);
        return Ok(step);
    }

    /// <summary>Deletes a step and its dependent relationships, and schedules attachment cleanup.</summary>
    [Authorize]
    [HttpDelete("{id:guid}/steps/{stepId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteStep(
        Guid id,
        Guid stepId,
        CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var deleted = await _shapeService.DeleteStepAsync(
            id,
            stepId,
            userId,
            cancellationToken);
        if (!deleted) return NotFound();

        await BroadcastProjectEventAsync(
            "step.deleted",
            id,
            new { stepId },
            cancellationToken);
        return NoContent();
    }

    /// <summary>Returns the dependencies between steps in a project.</summary>
    [Authorize]
    [HttpGet("{id:guid}/step-dependencies")]
    [ProducesResponseType(typeof(IReadOnlyList<StepDependencyResponse>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<IReadOnlyList<StepDependencyResponse>>> GetStepDependencies(
        Guid id,
        CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var dependencies = await _shapeService.GetStepDependenciesAsync(
            id,
            userId,
            cancellationToken);
        return dependencies is null ? NotFound() : Ok(dependencies);
    }

    /// <summary>Creates a dependency where a step requires another step.</summary>
    [Authorize]
    [HttpPut("{id:guid}/steps/{stepId:guid}/dependencies/{dependsOnStepId:guid}")]
    [ProducesResponseType(typeof(StepDependencyResponse), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<ActionResult<StepDependencyResponse>> AddStepDependency(
        Guid id,
        Guid stepId,
        Guid dependsOnStepId,
        [FromBody] CreateStepDependencyRequest? request,
        CancellationToken cancellationToken)
    {
        if (stepId == dependsOnStepId) return BadRequest();

        var userIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var dependency = await _shapeService.AddStepDependencyAsync(
            id,
            stepId,
            dependsOnStepId,
            userId,
            cancellationToken);
        if (dependency is null) return NotFound();

        await BroadcastProjectEventAsync(
            "step-dependency.created",
            id,
            new
            {
                dependency.StepId,
                dependency.DependsOnStepId,
                request?.SourceDirection,
                request?.TargetDirection
            },
            cancellationToken);
        return Ok(dependency);
    }

    /// <summary>Deletes a dependency between two steps.</summary>
    [Authorize]
    [HttpDelete("{id:guid}/steps/{stepId:guid}/dependencies/{dependsOnStepId:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteStepDependency(
        Guid id,
        Guid stepId,
        Guid dependsOnStepId,
        CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var deleted = await _shapeService.DeleteStepDependencyAsync(
            id,
            stepId,
            dependsOnStepId,
            userId,
            cancellationToken);
        if (!deleted) return NotFound();

        await BroadcastProjectEventAsync(
            "step-dependency.deleted",
            id,
            new { stepId, dependsOnStepId },
            cancellationToken);
        return NoContent();
    }

    [Authorize]
    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(
        Guid id,
        CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId)) return Unauthorized();

        var deleted = await _projectService.DeleteProjectAsync(
            id,
            userId,
            cancellationToken);

        return deleted ? NoContent() : NotFound();
    }

    [Authorize]
    [HttpPost("{id:guid}/members")]
    public async Task<IActionResult> AddMember(
        Guid id,
        [FromBody] AddProjectMemberRequest request,
        CancellationToken cancellationToken)
    {
        var requesterIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(requesterIdValue, out var requesterId))
        {
            return Unauthorized();
        }

        var result = await _projectService.AddMemberAsync(
            id,
            requesterId,
            request.UserId,
            cancellationToken);

        return result switch
        {
            AddProjectMemberResult.Added => NoContent(),
            AddProjectMemberResult.AlreadyMember => Conflict(new
            {
                message = "User is already a member of this project."
            }),
            AddProjectMemberResult.UserNotFound => NotFound(new
            {
                message = "User not found."
            }),
            _ => NotFound(new
            {
                message = "Project not found or current user is not the owner."
            })
        };
    }

    [Authorize]
    [HttpGet("{id:guid}/members")]
    public async Task<ActionResult<IEnumerable<ProjectMemberDTO>>> GetMembers(
        Guid id,
        CancellationToken cancellationToken)
    {
        var requesterIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(requesterIdValue, out var requesterId))
        {
            return Unauthorized();
        }

        var members = await _projectService.GetMembersAsync(
            id,
            requesterId,
            cancellationToken);
        return members is null ? NotFound() : Ok(members);
    }

    [Authorize]
    [HttpDelete("{id:guid}/members/{userId:guid}")]
    public async Task<IActionResult> RemoveMember(
        Guid id,
        Guid userId,
        CancellationToken cancellationToken)
    {
        var requesterIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(requesterIdValue, out var requesterId))
        {
            return Unauthorized();
        }

        var result = await _projectService.RemoveMemberAsync(
            id,
            requesterId,
            userId,
            cancellationToken);

        return result switch
        {
            RemoveProjectMemberResult.Removed => NoContent(),
            RemoveProjectMemberResult.MemberNotFound => NotFound(new
            {
                message = "Project member not found."
            }),
            RemoveProjectMemberResult.CannotRemoveOwner => BadRequest(new
            {
                message = "The project owner cannot be removed."
            }),
            _ => NotFound(new
            {
                message = "Project not found or current user is not the owner."
            })
        };
    }

    private async Task BroadcastProjectEventAsync(
        string eventType,
        Guid projectId,
        object data,
        CancellationToken cancellationToken)
    {
        var userIdValue = User.FindFirst(
            System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (!Guid.TryParse(userIdValue, out var userId))
        {
            return;
        }

        var message = new ProjectUpdatedEvent(
            eventType,
            projectId,
            data,
            userId,
            DateTimeOffset.UtcNow);

        await _projectEventPublisher.PublishAsync(message);
    }
}
