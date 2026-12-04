using Acme.Receive.Services;
using Microsoft.AspNetCore.Mvc;

namespace Acme.Receive.Controllers;

public record ReceiveRequest(string Path);

[ApiController]
[Route("api/[controller]")]
public class ReceiveController(IFileProcessor processor) : ControllerBase
{
    [HttpPost]
    public async Task<IActionResult> Post([FromBody] ReceiveRequest req, CancellationToken ct)
    {
        await processor.ProcessFile(req.Path, ct);
        return Ok();
    }
}

[ApiController]
[Route("api/files")]
public class FilesController : ControllerBase
{
    [HttpGet("{id:int}")]
    public IActionResult Get(int id)
    {
        return Ok(id);
    }
}
