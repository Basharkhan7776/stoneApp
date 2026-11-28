using CounterQuote.Api.Data;
using CounterQuote.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CounterQuote.Api.Controllers;

[ApiController]
[Route("api")]
public class SinksController(AppDbContext db) : ControllerBase
{
    [HttpGet("jobs/{jobId:int}/sinks")]
    public async Task<ActionResult<List<Sink>>> GetAll(int jobId)
    {
        if (!await db.Jobs.AnyAsync(j => j.Id == jobId))
            return NotFound();

        return await db.Sinks.AsNoTracking()
            .Where(s => s.JobId == jobId)
            .ToListAsync();
    }

    [HttpPost("jobs/{jobId:int}/sinks")]
    public async Task<ActionResult<Sink>> Create(int jobId, Sink sink)
    {
        if (!await db.Jobs.AnyAsync(j => j.Id == jobId))
            return NotFound();

        sink.Id = 0;
        sink.JobId = jobId;
        db.Sinks.Add(sink);
        await db.SaveChangesAsync();
        return Created($"/api/sinks/{sink.Id}", sink);
    }

    [HttpPut("sinks/{id:int}")]
    public async Task<ActionResult<Sink>> Update(int id, Sink changes)
    {
        Sink? sink = await db.Sinks.FindAsync(id);
        if (sink is null)
            return NotFound();

        changes.Id = id;
        changes.JobId = sink.JobId;
        db.Entry(sink).CurrentValues.SetValues(changes);
        await db.SaveChangesAsync();
        return sink;
    }

    [HttpDelete("sinks/{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        Sink? sink = await db.Sinks.FindAsync(id);
        if (sink is null)
            return NotFound();

        db.Sinks.Remove(sink);
        await db.SaveChangesAsync();
        return NoContent();
    }
}
