using Application.Services;
using Domain.Provider;
using Domain.Repositories;
using Infrastructure.Persistence;
using Infrastructure.Provider;
using Infrastructure.Repositories;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Npgsql;
using System.Text;
using Amazon;
using Amazon.Runtime;
using Amazon.S3;
using StackExchange.Redis;
using System.Threading.RateLimiting;
using WebAPi.Realtime;
using WebAPi.PubSub;
using WebAPi.Background;

var builder = WebApplication.CreateBuilder(args);
LoadDotEnv(Path.GetFullPath(builder.Environment.ContentRootPath));

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();

// 1. get connection string & register DbContext
var rawConnectionString = Environment.GetEnvironmentVariable("DATABASE_URL")
    ?? builder.Configuration.GetConnectionString("DefaultConnection");

if (string.IsNullOrWhiteSpace(rawConnectionString))
{
    throw new InvalidOperationException(
        "Database connection is not configured. Set DATABASE_URL or configure ConnectionStrings:DefaultConnection.");
}

var connectionString = ToNpgsqlConnectionString(rawConnectionString);
var dataSourceBuilder = new NpgsqlDataSourceBuilder(connectionString);
dataSourceBuilder.EnableDynamicJson(); // �ѨM���Ӫ����� InvalidCastException ���~
var dataSource = dataSourceBuilder.Build();
builder.Services.AddSingleton(dataSource);

builder.Services.AddDbContext<ApplicationDbContext>(options =>
    options.UseNpgsql(dataSource));

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("password-reset", httpContext =>
        RateLimitPartition.GetFixedWindowLimiter(
            httpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 5,
                Window = TimeSpan.FromMinutes(15),
                QueueLimit = 0,
                AutoReplenishment = true
            }));
});

var redisUrl = Environment.GetEnvironmentVariable("REDIS_URL")
    ?? builder.Configuration.GetConnectionString("Redis");

if (string.IsNullOrWhiteSpace(redisUrl))
{
    builder.Services.AddSignalR();
}
else
{
    builder.Services
        .AddSignalR()
        .AddStackExchangeRedis(options =>
        {
            options.Configuration = ToRedisConfiguration(redisUrl);
        });
}

if (!string.IsNullOrWhiteSpace(redisUrl))
{
    builder.Services.AddSingleton<IConnectionMultiplexer>(_ =>
        ConnectionMultiplexer.Connect(ToRedisConfiguration(redisUrl)));
    builder.Services.AddSingleton<IProjectEventPublisher, ProjectEventPublisher>();
    builder.Services.AddHostedService<ProjectEventSubscriber>();
}
else
{
    builder.Services.AddSingleton<IProjectEventPublisher, LocalProjectEventPublisher>();
}

builder.Services.AddSingleton<ProjectCursorBroadcaster>();
builder.Services.AddHostedService(services => services.GetRequiredService<ProjectCursorBroadcaster>());
builder.Services.AddSingleton<StepPositionBroadcaster>();
builder.Services.AddHostedService(services => services.GetRequiredService<StepPositionBroadcaster>());
builder.Services.AddSingleton<ProjectPresenceTracker>();

// register Repository (interface to instance)
builder.Services.AddScoped<IUserRepository, UserRepository>();
builder.Services.AddScoped<IProjectRepository, ProjectRepository>();
builder.Services.AddScoped<IAuthRepository, AuthRepository>();
builder.Services.AddScoped<IShapeRepository, ShapeRepository>();
builder.Services.AddScoped<ITaskRepository, TaskRepository>();
builder.Services.AddScoped<IMessageRepository, MessageRepository>();
builder.Services.AddScoped<IAttachmentRepository, AttachmentRepository>();

// register Provider
builder.Services.AddScoped<IJwtProvider, JwtProvider>();
builder.Services.AddScoped<IEmailProvider, EmailProvider>();

// register Service
builder.Services.AddScoped<UserService>();
builder.Services.AddScoped<ProjectService>();
builder.Services.AddScoped<AuthService>();
builder.Services.AddScoped<IShapeService, ShapeService>();
builder.Services.AddScoped<TaskService>();
builder.Services.AddScoped<MessageService>();
builder.Services.AddScoped<AttachmentService>();

// AWS S3 Avatar Storage Provider
builder.Services.AddScoped<IAvatarStorageProvider, S3AvatarStorageProvider>();
builder.Services.AddScoped<IAttachmentStorageProvider, S3AttachmentStorageProvider>();
builder.Services.AddScoped<IAttachmentLockProvider, PostgresAttachmentLockProvider>();
builder.Services.AddHostedService<UploadCleanupWorker>();
builder.Services.AddHostedService<AttachmentCleanupWorker>();

// add authentication middleware
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        // �o�̳]�w�p�����ҫe�ݶǦ^�Ӫ� Token
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = builder.Configuration["Jwt:Issuer"],
            ValidAudience = builder.Configuration["Jwt:Audience"],
            IssuerSigningKey = new SymmetricSecurityKey(
                Encoding.UTF8.GetBytes(builder.Configuration["Jwt:SecretKey"]!))
        };

        options.Events = new JwtBearerEvents
        {
            OnMessageReceived = context =>
            {
                context.Token = context.Request.Cookies["X-Access-Token"];
                if (string.IsNullOrEmpty(context.Token) &&
                    context.HttpContext.Request.Path.StartsWithSegments("/hubs"))
                {
                    context.Token = context.Request.Query["access_token"];
                }

                return Task.CompletedTask;
            }
        };
    });

// CORS Policy
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowLocalhost3000",
        policy =>
        {
            policy.WithOrigins("http://localhost:3000") // ���\���ӷ�
                  .WithOrigins("http://localhost:4000") // ���\���ӷ�
                  .AllowAnyHeader()                   // ���\���� Header
                  .AllowAnyMethod()                   // ���\�����k (GET, POST, PUT, DELETE)
                  .AllowCredentials();                // �p�G�A���� Cookie �� JWT�A�o��ܭ��n
        });
});

builder.Services.AddSingleton<IAmazonS3>(_ =>
{
    var awsAccessKeyId = Environment.GetEnvironmentVariable("MINDER_AWS_ACCESS_KEY_ID")
        ?? throw new InvalidOperationException(
            "MINDER_AWS_ACCESS_KEY_ID is not configured.");
    var awsSecretAccessKey = Environment.GetEnvironmentVariable("MINDER_AWS_SECRET_ACCESS_KEY")
        ?? throw new InvalidOperationException(
            "MINDER_AWS_SECRET_ACCESS_KEY is not configured.");
    var awsSessionToken = Environment.GetEnvironmentVariable("MINDER_AWS_SESSION_TOKEN");
    var awsRegionName = builder.Configuration["AWS:Region"]
        ?? throw new InvalidOperationException("AWS:Region is not configured.");

    AWSCredentials credentials = string.IsNullOrWhiteSpace(awsSessionToken)
        ? new BasicAWSCredentials(awsAccessKeyId, awsSecretAccessKey)
        : new SessionAWSCredentials(awsAccessKeyId, awsSecretAccessKey, awsSessionToken);

    return new AmazonS3Client(
        credentials,
        RegionEndpoint.GetBySystemName(awsRegionName));
}
);

var app = builder.Build();

app.UseRouting();
app.UseRateLimiter();
app.UseCors("AllowLocalhost3000");
app.UseAuthentication();
app.UseAuthorization();

if (app.Environment.IsDevelopment())
{
    app.UseSwagger();
    app.UseSwaggerUI();
}

// 2. ���ո�Ʈw�s�u�����I
app.MapGet("/test-db", async (ApplicationDbContext db, ILogger<Program> logger) =>
{
    try
    {
        await db.Database.OpenConnectionAsync();
        await db.Database.CloseConnectionAsync();
        return Results.Ok(new { Message = "PostgreSQL connected" });
    }
    catch (Exception ex)
    {
        logger.LogError(ex, "Database connection failed.");
        return Results.Problem(
            detail: ex.GetBaseException().Message,
            statusCode: StatusCodes.Status500InternalServerError,
            title: "Database connection failed");
    }
});

app.MapGet("/test-redis", async (IServiceProvider services, ILogger<Program> logger) =>
{
    var redis = services.GetService<IConnectionMultiplexer>();
    if (redis is null)
    {
        return Results.Problem(
            detail: "Redis is not configured. Set REDIS_URL in the backend .env file.",
            statusCode: StatusCodes.Status503ServiceUnavailable,
            title: "Redis is not configured");
    }

    try
    {
        var database = redis.GetDatabase();
        await database.StringSetAsync("minder:connection-test", "ok", TimeSpan.FromMinutes(1));
        var value = await database.StringGetAsync("minder:connection-test");
        return Results.Ok(new { Message = "Redis connected", Value = value.ToString() });
    }
    catch (Exception ex)
    {
        logger.LogError(ex, "Redis connection failed.");
        return Results.Problem(
            detail: ex.GetBaseException().Message,
            statusCode: StatusCodes.Status500InternalServerError,
            title: "Redis connection failed");
    }
});

app.MapHub<ProjectHub>("/hubs/project")
    .RequireCors("AllowLocalhost3000");
app.MapControllers();
app.Run();

static void LoadDotEnv(string path)
{
    var envFilePath = Path.Combine(path, ".env");
    if (!File.Exists(envFilePath))
    {
        return;
    }

    foreach (var rawLine in File.ReadLines(envFilePath))
    {
        var line = rawLine.Trim();
        if (line.Length == 0 || line.StartsWith('#'))
        {
            continue;
        }

        var separatorIndex = line.IndexOf('=');
        if (separatorIndex <= 0)
        {
            continue;
        }

        var key = line[..separatorIndex].Trim();
        var value = line[(separatorIndex + 1)..].Trim();

        if (value.Length >= 2 &&
            ((value[0] == '"' && value[^1] == '"') ||
             (value[0] == '\'' && value[^1] == '\'')))
        {
            value = value[1..^1];
        }

        Environment.SetEnvironmentVariable(
            key,
            value,
            EnvironmentVariableTarget.Process);
    }
}

static string ToNpgsqlConnectionString(string connectionString)
{
    if (!connectionString.StartsWith("postgresql://", StringComparison.OrdinalIgnoreCase) &&
        !connectionString.StartsWith("postgres://", StringComparison.OrdinalIgnoreCase))
    {
        return connectionString;
    }

    var uri = new Uri(connectionString);
    var userInfo = uri.UserInfo.Split(':', 2);

    if (userInfo.Length != 2)
    {
        throw new InvalidOperationException("DATABASE_URL must contain both username and password.");
    }

    var builder = new NpgsqlConnectionStringBuilder
    {
        Host = uri.Host,
        Port = uri.Port > 0 ? uri.Port : 5432,
        Database = Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/')),
        Username = Uri.UnescapeDataString(userInfo[0]),
        Password = Uri.UnescapeDataString(userInfo[1]),
        SslMode = SslMode.Require
    };

    return builder.ConnectionString;
}

static ConfigurationOptions ToRedisConfiguration(string connectionString)
{
    if (!Uri.TryCreate(connectionString, UriKind.Absolute, out var uri) ||
        (uri.Scheme != "redis" && uri.Scheme != "rediss") ||
        string.IsNullOrWhiteSpace(uri.Host))
    {
        return ConfigurationOptions.Parse(connectionString);
    }

    var options = new ConfigurationOptions
    {
        AbortOnConnectFail = false,
        Ssl = uri.Scheme == "rediss",
        SslHost = uri.Host
    };

    options.EndPoints.Add(uri.Host, uri.Port > 0 ? uri.Port : 6379);

    if (!string.IsNullOrWhiteSpace(uri.UserInfo))
    {
        var userInfo = uri.UserInfo.Split(':', 2);
        if (userInfo.Length == 2)
        {
            options.User = Uri.UnescapeDataString(userInfo[0]);
            options.Password = Uri.UnescapeDataString(userInfo[1]);
        }
        else
        {
            options.Password = Uri.UnescapeDataString(userInfo[0]);
        }
    }

    return options;
}