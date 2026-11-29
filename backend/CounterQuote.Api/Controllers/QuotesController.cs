using CounterQuote.Api.Data;
using CounterQuote.Api.Models;
using CounterQuote.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CounterQuote.Api.Controllers;

public sealed record QuotePreviewRequest(
    string Material,
    string EdgeProfile,
    CounterShape? Shape,
    IReadOnlyList<Sink>? Sinks);

[ApiController]
[Route("api")]
public class QuotesController(AppDbContext db, IPricingService pricing) : ControllerBase
{
    [HttpPost("jobs/{jobId:int}/quote")]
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

    [HttpPost("quote/preview")]
    public ActionResult<PriceQuote> Preview(QuotePreviewRequest request)
    {
        Job job = new()
        {
            Material = request.Material,
            EdgeProfile = request.EdgeProfile,
        };
        return pricing.Quote(job, request.Shape, request.Sinks ?? Array.Empty<Sink>());
    }

    [HttpGet("pricing/catalog")]
    public ActionResult<PricingCatalog> Catalog() => pricing.GetCatalog();
}
