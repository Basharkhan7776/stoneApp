using CounterQuote.Api.Data;
using CounterQuote.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CounterQuote.Api.Controllers;

[ApiController]
[Route("api/jobs/{jobId:int}/shape")]
public class CounterShapesController(AppDbContext db) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<CounterShape>> Get(int jobId)
    {
        if (!await db.Jobs.AnyAsync(j => j.Id == jobId))
            return NotFound();

        CounterShape? shape = await db.Shapes.AsNoTracking()
            .FirstOrDefaultAsync(s => s.JobId == jobId);
        return shape is null ? NotFound() : shape;
    }

    [HttpPut]
    public async Task<ActionResult<CounterShape>> Upsert(int jobId, CounterShape shape)
    {
        if (!await db.Jobs.AnyAsync(j => j.Id == jobId))
            return NotFound();

        CounterShape? existing = await db.Shapes.FirstOrDefaultAsync(s => s.JobId == jobId);
        if (existing is null)
        {
            shape.Id = 0;
            shape.JobId = jobId;
            db.Shapes.Add(shape);
            await db.SaveChangesAsync();
            return shape;
        }

        shape.Id = existing.Id;
        shape.JobId = jobId;
        db.Entry(existing).CurrentValues.SetValues(shape);
        await db.SaveChangesAsync();
        return existing;
    }
}
