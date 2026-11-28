using CounterQuote.Api.Data;
using CounterQuote.Api.Models;
using CounterQuote.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CounterQuote.Api.Controllers;

[ApiController]
[Route("api/jobs/{jobId:int}/quote")]
public class QuotesController(AppDbContext db, IPricingService pricing) : ControllerBase
{
    [HttpPost]
    public async Task<ActionResult<PriceQuote>> Quote(int jobId)
    {
        Job? job = await db.Jobs.AsNoTracking()
            .Include(j => j.Shapes)
            .Include(j => j.Sinks)
            .FirstOrDefaultAsync(j => j.Id == jobId);
        if (job is null)
            return NotFound();

        return pricing.Quote(job, job.Shapes.FirstOrDefault(), job.Sinks);
    }
}
