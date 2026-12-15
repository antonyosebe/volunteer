using Microsoft.AspNetCore.Mvc;
using Npgsql;

namespace Volunteer.Controllers;

[ApiController]
[Route("api/messages")]
public class MessageController : ControllerBase
{
    private const long MaxPhotoBytes = 12 * 1024 * 1024;

    private static readonly Dictionary<string, string> PhotoTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["image/jpeg"] = ".jpg",
        ["image/png"] = ".png",
        ["image/webp"] = ".webp",
        ["image/gif"] = ".gif"
    };

    private readonly UserController _users;
    private readonly IWebHostEnvironment _environment;

    public MessageController(UserController users, IWebHostEnvironment environment)
    {
        _users = users;
        _environment = environment;
    }

    [HttpGet("{clientId:guid}")]
    public async Task<IActionResult> Inbox(Guid clientId)
    {
        try
        {
            var inbox = await _users.ListMessageInbox(clientId);
            return Ok(inbox.Select(item => new
            {
                otherId = item.OtherId,
                fullName = item.FullName,
                photoPath = item.PhotoPath,
                clientType = item.ClientType,
                body = item.Body,
                createdAt = item.CreatedAt,
                unread = item.Unread
            }));
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.NoDataFound)
        {
            return NotFound(new { message = ex.MessageText });
        }
    }

    [HttpGet("{clientId:guid}/{otherId:guid}")]
    public async Task<IActionResult> Thread(Guid clientId, Guid otherId)
    {
        try
        {
            var messages = await _users.ListMessageThread(clientId, otherId);
            return Ok(messages.Select(item => new
            {
                messageId = item.MessageId,
                senderId = item.SenderId,
                body = item.Body,
                createdAt = item.CreatedAt,
                mine = item.Mine,
                imagePath = item.ImagePath
            }));
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.NoDataFound)
        {
            return NotFound(new { message = ex.MessageText });
        }
    }

    [HttpPost("{clientId:guid}")]
    [RequestSizeLimit(MaxPhotoBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxPhotoBytes)]
    public async Task<IActionResult> Send(Guid clientId, [FromForm] MessageRequest? request)
    {
        request ??= new MessageRequest();
        string? relative = null;
        string? fullPath = null;
        if (request.Photo is { Length: > 0 })
        {
            if (request.Photo.Length > MaxPhotoBytes)
            {
                return BadRequest(new { message = "That image is larger than 12 MB." });
            }

            var extension = ExtensionFor(request.Photo);
            if (extension is null)
            {
                return BadRequest(new { message = "Choose a JPEG, PNG, WEBP, or GIF image." });
            }

            var fileName = Guid.NewGuid() + extension;
            relative = Path.Combine("messages", fileName).Replace('\\', '/');
            var directory = Path.Combine(_environment.ContentRootPath, "uploads", "messages");
            Directory.CreateDirectory(directory);
            fullPath = Path.Combine(directory, fileName);
            await using (var stream = System.IO.File.Create(fullPath))
            {
                await request.Photo.CopyToAsync(stream);
            }
        }

        try
        {
            var messageId = await _users.SendMessage(clientId, request.RecipientId, request.Body, relative);
            return Ok(new { message = "Message sent.", messageId });
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.NoDataFound)
        {
            DeletePhoto(fullPath);
            return NotFound(new { message = ex.MessageText });
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.InvalidParameterValue)
        {
            DeletePhoto(fullPath);
            return BadRequest(new { message = ex.MessageText });
        }
        catch
        {
            DeletePhoto(fullPath);
            throw;
        }
    }

    private static string? ExtensionFor(IFormFile photo)
    {
        if (PhotoTypes.TryGetValue(photo.ContentType, out var fromType))
        {
            return fromType;
        }

        return Path.GetExtension(photo.FileName).ToLowerInvariant() switch
        {
            ".jpg" or ".jpeg" => ".jpg",
            ".png" => ".png",
            ".webp" => ".webp",
            ".gif" => ".gif",
            _ => null
        };
    }

    private static void DeletePhoto(string? fullPath)
    {
        if (fullPath is not null && System.IO.File.Exists(fullPath))
        {
            System.IO.File.Delete(fullPath);
        }
    }
}

public sealed class MessageRequest
{
    public Guid RecipientId { get; set; }
    public string? Body { get; set; }
    public IFormFile? Photo { get; set; }
}
