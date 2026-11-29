using CounterQuote.Api.Models;

namespace CounterQuote.Api.Services;

public record PriceLine(string Label, decimal Amount);

public record PriceQuote(
    IReadOnlyList<PriceLine> Lines,
    decimal Total,
    GeometryMetrics? Metrics = null);

public record PricingCatalog(
    IReadOnlyDictionary<string, decimal> MaterialsPerSqFt,
    IReadOnlyDictionary<string, decimal> EdgeProfilesPerLinearFt,
    IReadOnlyDictionary<string, decimal> WasteFactorsByShape,
    IReadOnlyDictionary<string, decimal> SinkCutouts,
    decimal InsideCornerSeamRate,
    IReadOnlyDictionary<string, decimal> OutsideCornerSurcharges);

public interface IPricingService
{
    PriceQuote Quote(Job job, CounterShape? shape, IReadOnlyList<Sink> sinks);
    PricingCatalog GetCatalog();
}

/// <summary>
/// Placeholder pricing kept for scaffolding smoke tests.
/// </summary>
public class StubPricingService : IPricingService
{
    public PriceQuote Quote(Job job, CounterShape? shape, IReadOnlyList<Sink> sinks) =>
        new(Array.Empty<PriceLine>(), 0m);

    public PricingCatalog GetCatalog() => ShopPricingService.Catalog;
}

public class ShopPricingService : IPricingService
{
    private static readonly IReadOnlyDictionary<string, decimal> MaterialRates =
        new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase)
        {
            ["Granite"] = 65m,
            ["Quartz"] = 80m,
            ["Marble"] = 95m,
            ["Quartzite"] = 105m,
            ["Soapstone"] = 90m,
        };

    private static readonly IReadOnlyDictionary<string, decimal> EdgeRates =
        new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase)
        {
            ["Eased"] = 0m,
            ["Bevel"] = 12m,
            ["Bullnose"] = 18m,
            ["Half Bullnose"] = 18m,
            ["Ogee"] = 30m,
        };

    private static readonly IReadOnlyDictionary<string, decimal> WasteFactors =
        new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase)
        {
            ["Rectangle"] = 0.10m,
            ["L"] = 0.15m,
            ["U"] = 0.20m,
        };

    private static readonly IReadOnlyDictionary<string, decimal> SinkRates =
        new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase)
        {
            ["Drop-in"] = 125m,
            ["Undermount"] = 225m,
            ["Farmhouse"] = 300m,
        };

    private static readonly IReadOnlyDictionary<string, decimal> CornerSurcharges =
        new Dictionary<string, decimal>(StringComparer.OrdinalIgnoreCase)
        {
            ["Radius"] = 65m,
            ["Clipped"] = 85m,
        };

    private const decimal DefaultMaterialRate = 75m;
    private const decimal DefaultEdgeRate = 15m;
    private const decimal DefaultWasteFactor = 0.10m;
    private const decimal DefaultSinkRate = 175m;
    private const decimal InsideSeamRate = 125m;

    public static PricingCatalog Catalog { get; } = new(
        MaterialsPerSqFt: MaterialRates,
        EdgeProfilesPerLinearFt: EdgeRates,
        WasteFactorsByShape: WasteFactors,
        SinkCutouts: SinkRates,
        InsideCornerSeamRate: InsideSeamRate,
        OutsideCornerSurcharges: CornerSurcharges);

    public PricingCatalog GetCatalog() => Catalog;

    public PriceQuote Quote(Job job, CounterShape? shape, IReadOnlyList<Sink> sinks)
    {
        List<PriceLine> lines = [];
        GeometryMetrics? metrics = null;

        if (shape is not null && GeometryMath.TryParse(shape.GeometryJson, out CounterGeometry? geometry))
        {
            metrics = GeometryMath.Analyze(geometry);
        }

        if (metrics is { IsValid: true })
        {
            string material = string.IsNullOrWhiteSpace(job.Material) ? "Standard" : job.Material.Trim();
            decimal materialRate = MaterialRates.TryGetValue(material, out decimal mRate) ? mRate : DefaultMaterialRate;

            string shapeType = string.IsNullOrWhiteSpace(shape?.ShapeType) ? "Rectangle" : shape.ShapeType.Trim();
            decimal wasteFactor = WasteFactors.TryGetValue(shapeType, out decimal wRate) ? wRate : DefaultWasteFactor;

            decimal billableSqFt = (decimal)metrics.AreaSqFt * (1m + wasteFactor);
            decimal materialAmount = RoundCurrency(billableSqFt * materialRate);
            int wastePct = (int)Math.Round(wasteFactor * 100m);
            lines.Add(new PriceLine(
                $"{material} ({metrics.AreaSqFt:0.##} sq ft + {wastePct}% waste @ ${materialRate:0.##}/sq ft)",
                materialAmount));

            if (metrics.FinishedLinearFt > 0)
            {
                string edgeProfile = string.IsNullOrWhiteSpace(job.EdgeProfile) ? "Eased" : job.EdgeProfile.Trim();
                decimal edgeRate = EdgeRates.TryGetValue(edgeProfile, out decimal eRate) ? eRate : DefaultEdgeRate;
                decimal edgeAmount = RoundCurrency((decimal)metrics.FinishedLinearFt * edgeRate);
                string edgeLabel = edgeRate == 0m
                    ? $"{edgeProfile} edge ({metrics.FinishedLinearFt:0.##} lin ft — included)"
                    : $"{edgeProfile} edge ({metrics.FinishedLinearFt:0.##} lin ft @ ${edgeRate:0.##}/lin ft)";
                lines.Add(new PriceLine(edgeLabel, edgeAmount));
            }

            if (metrics.InsideCornerCount > 0)
            {
                decimal seamAmount = RoundCurrency(metrics.InsideCornerCount * InsideSeamRate);
                lines.Add(new PriceLine(
                    $"Inside corner seams ({metrics.InsideCornerCount} × ${InsideSeamRate:0.##})",
                    seamAmount));
            }

            if (metrics.RadiusCornerCount > 0)
            {
                decimal radiusRate = CornerSurcharges["Radius"];
                lines.Add(new PriceLine(
                    $"Radius outside corners ({metrics.RadiusCornerCount} × ${radiusRate:0.##})",
                    RoundCurrency(metrics.RadiusCornerCount * radiusRate)));
            }

            if (metrics.ClippedCornerCount > 0)
            {
                decimal clippedRate = CornerSurcharges["Clipped"];
                lines.Add(new PriceLine(
                    $"Clipped outside corners ({metrics.ClippedCornerCount} × ${clippedRate:0.##})",
                    RoundCurrency(metrics.ClippedCornerCount * clippedRate)));
            }
        }

        foreach (Sink sink in sinks)
        {
            if (sink.Quantity <= 0)
                continue;

            string sinkType = string.IsNullOrWhiteSpace(sink.Type) ? "Standard" : sink.Type.Trim();
            decimal sinkRate = SinkRates.TryGetValue(sinkType, out decimal sRate) ? sRate : DefaultSinkRate;
            decimal sinkAmount = RoundCurrency(sinkRate * sink.Quantity);
            string qtySuffix = sink.Quantity == 1 ? "" : $" × {sink.Quantity}";
            lines.Add(new PriceLine($"{sinkType} sink cutout{qtySuffix}", sinkAmount));
        }

        decimal total = RoundCurrency(lines.Sum(l => l.Amount));
        return new PriceQuote(lines, total, metrics);
    }

    private static decimal RoundCurrency(decimal value) =>
        Math.Round(value, 2, MidpointRounding.AwayFromZero);
}
