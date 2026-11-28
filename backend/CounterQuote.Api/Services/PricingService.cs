using CounterQuote.Api.Models;

namespace CounterQuote.Api.Services;

public record PriceLine(string Label, decimal Amount);

public record PriceQuote(IReadOnlyList<PriceLine> Lines, decimal Total);

public interface IPricingService
{
    PriceQuote Quote(Job job, CounterShape? shape, IReadOnlyList<Sink> sinks);
}

/// <summary>
/// Placeholder pricing. Real area, edge, corner, sink and material charges
/// are intentionally not implemented yet; this returns an empty quote.
/// </summary>
public class StubPricingService : IPricingService
{
    public PriceQuote Quote(Job job, CounterShape? shape, IReadOnlyList<Sink> sinks) =>
        new(Array.Empty<PriceLine>(), 0m);
}
