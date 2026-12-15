using System.Drawing;
using System.Drawing.Imaging;
using Microsoft.AspNetCore.Mvc;
using Npgsql;

namespace Volunteer.Controllers;

[ApiController]
[Route("api/organisation")]
public class OrganisationController : ControllerBase
{
    private const long MaxLogoBytes = 2 * 1024 * 1024;

    private static readonly Dictionary<string, string> LogoTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        ["image/jpeg"] = ".jpg",
        ["image/png"] = ".png",
        ["image/webp"] = ".webp",
        ["image/gif"] = ".gif"
    };

    private readonly UserController _users;
    private readonly IWebHostEnvironment _environment;

    public OrganisationController(UserController users, IWebHostEnvironment environment)
    {
        _users = users;
        _environment = environment;
    }

    [HttpGet("{clientId:guid}")]
    public async Task<IActionResult> Get(Guid clientId)
    {
        var organisation = await _users.GetOrganisation(clientId);
        if (organisation is null)
        {
            return NotFound(new { message = "No organisation uses that account." });
        }

        return Ok(organisation);
    }

    [HttpGet("/api/organisations")]
    public async Task<IActionResult> ListPublic()
    {
        var rows = await _users.ListPublicOrganisations();
        return Ok(rows.Select(row => new
        {
            id = row.Id,
            name = row.Name,
            city = row.City,
            country = row.Country,
            location = string.Join(", ", new[] { row.City, row.Country }.Where(part => !string.IsNullOrWhiteSpace(part)))
        }));
    }

    [HttpGet("/api/organisations/{organisationId:guid}")]
    public async Task<IActionResult> Public(Guid organisationId)
    {
        var organisation = await _users.GetPublicOrganisation(organisationId);
        if (organisation is null)
        {
            return NotFound(new { message = "This organisation is not public." });
        }

        return Ok(organisation);
    }

    [HttpPut("{clientId:guid}")]
    public async Task<IActionResult> Save(Guid clientId, [FromBody] OrganisationProfileRequest request)
    {
        try
        {
            await _users.EditOrganisation(
                clientId,
                request.Name,
                request.City,
                request.Country,
                request.Address,
                request.Mission,
                request.Vision,
                request.Description,
                request.DonationLabel,
                request.DonationValue);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.InvalidParameterValue)
        {
            return BadRequest(new { message = ex.MessageText });
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.NoDataFound)
        {
            return NotFound(new { message = "No organisation uses that account." });
        }

        return Ok(new { message = "Profile saved." });
    }

    [HttpPut("{clientId:guid}/logo")]
    [RequestSizeLimit(MaxLogoBytes)]
    [RequestFormLimits(MultipartBodyLengthLimit = MaxLogoBytes)]
    public async Task<IActionResult> SaveLogo(Guid clientId, IFormFile? logo)
    {
        if (logo is null || logo.Length == 0)
        {
            return BadRequest(new { message = "Choose a logo image." });
        }

        if (logo.Length > MaxLogoBytes)
        {
            return BadRequest(new { message = "That image is larger than 2 MB." });
        }

        var extension = ExtensionFor(logo);
        if (extension is null)
        {
            return BadRequest(new { message = "Choose a JPEG, PNG, WEBP, or GIF image." });
        }

        var organisation = await _users.GetOrganisation(clientId);
        if (organisation is null)
        {
            return NotFound(new { message = "No organisation uses that account." });
        }

        if (organisation.MemberRole != "org_admin")
        {
            return BadRequest(new { message = "Only an organisation admin can edit this profile." });
        }

        var relative = Path.Combine("logos", organisation.OrganisationId + extension).Replace('\\', '/');
        var directory = Path.Combine(_environment.ContentRootPath, "uploads", "logos");
        Directory.CreateDirectory(directory);
        var fullPath = Path.Combine(directory, organisation.OrganisationId + extension);

        await using (var stream = System.IO.File.Create(fullPath))
        {
            await logo.CopyToAsync(stream);
        }

        if (OperatingSystem.IsWindows())
        {
            try
            {
                TrimTransparentMargin(fullPath);
            }
            catch (Exception ex) when (ex is ArgumentException or System.Runtime.InteropServices.ExternalException or OutOfMemoryException)
            {
                // Keep the uploaded image when its margin cannot be trimmed.
            }
        }

        try
        {
            await _users.SetOrganisationLogo(clientId, relative);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.InvalidParameterValue)
        {
            System.IO.File.Delete(fullPath);
            return BadRequest(new { message = ex.MessageText });
        }
        catch
        {
            System.IO.File.Delete(fullPath);
            throw;
        }

        DeleteOtherLogos(directory, organisation.OrganisationId, extension);
        return Ok(new { message = "Logo updated.", logoPath = relative });
    }

    [HttpDelete("{clientId:guid}/logo")]
    public async Task<IActionResult> RemoveLogo(Guid clientId)
    {
        var organisation = await _users.GetOrganisation(clientId);
        if (organisation is null)
        {
            return NotFound(new { message = "No organisation uses that account." });
        }

        try
        {
            await _users.SetOrganisationLogo(clientId, null);
        }
        catch (PostgresException ex) when (ex.SqlState == PostgresErrorCodes.InvalidParameterValue)
        {
            return BadRequest(new { message = ex.MessageText });
        }

        var directory = Path.Combine(_environment.ContentRootPath, "uploads", "logos");
        DeleteOtherLogos(directory, organisation.OrganisationId, null);
        return Ok(new { message = "Logo removed.", logoPath = (string?)null });
    }

    [System.Runtime.Versioning.SupportedOSPlatform("windows")]
    private static void TrimTransparentMargin(string fullPath)
    {
        Bitmap cropped;
        using (var loaded = new Bitmap(fullPath))
        {
            var bounds = OpaqueBounds(loaded);
            if (bounds is null)
            {
                return;
            }

            cropped = loaded.Clone(bounds.Value, PixelFormat.Format32bppArgb);
        }

        cropped.Save(fullPath, ImageFormat.Png);
        cropped.Dispose();
    }

    [System.Runtime.Versioning.SupportedOSPlatform("windows")]
    private static Rectangle? OpaqueBounds(Bitmap bitmap)
    {
        var width = bitmap.Width;
        var height = bitmap.Height;
        var data = bitmap.LockBits(new Rectangle(0, 0, width, height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
        try
        {
            var stride = Math.Abs(data.Stride);
            var bytes = new byte[stride * height];
            System.Runtime.InteropServices.Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);
            var minX = width;
            var minY = height;
            var maxX = -1;
            var maxY = -1;
            for (var y = 0; y < height; y++)
            {
                var row = y * stride;
                for (var x = 0; x < width; x++)
                {
                    if (bytes[row + (x * 4) + 3] <= 16)
                    {
                        continue;
                    }

                    if (x < minX) minX = x;
                    if (y < minY) minY = y;
                    if (x > maxX) maxX = x;
                    if (y > maxY) maxY = y;
                }
            }

            if (maxX < 0)
            {
                return null;
            }

            const int pad = 12;
            minX = Math.Max(0, minX - pad);
            minY = Math.Max(0, minY - pad);
            maxX = Math.Min(width - 1, maxX + pad);
            maxY = Math.Min(height - 1, maxY + pad);
            if (minX == 0 && minY == 0 && maxX == width - 1 && maxY == height - 1)
            {
                return null;
            }

            return new Rectangle(minX, minY, maxX - minX + 1, maxY - minY + 1);
        }
        finally
        {
            bitmap.UnlockBits(data);
        }
    }

    private static string? ExtensionFor(IFormFile logo)
    {
        if (LogoTypes.TryGetValue(logo.ContentType, out var fromType))
        {
            return fromType;
        }

        return Path.GetExtension(logo.FileName).ToLowerInvariant() switch
        {
            ".jpg" or ".jpeg" => ".jpg",
            ".png" => ".png",
            ".webp" => ".webp",
            ".gif" => ".gif",
            _ => null
        };
    }

    private static void DeleteOtherLogos(string directory, Guid organisationId, string? keepExtension)
    {
        if (!Directory.Exists(directory))
        {
            return;
        }

        foreach (var file in Directory.EnumerateFiles(directory, organisationId + ".*"))
        {
            if (keepExtension is not null && file.EndsWith(keepExtension, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            System.IO.File.Delete(file);
        }
    }
}

public sealed class OrganisationProfileRequest
{
    public string? Name { get; set; }
    public string? City { get; set; }
    public string? Country { get; set; }
    public string? Address { get; set; }
    public string? Mission { get; set; }
    public string? Vision { get; set; }
    public string? Description { get; set; }
    public string? DonationLabel { get; set; }
    public string? DonationValue { get; set; }
}
