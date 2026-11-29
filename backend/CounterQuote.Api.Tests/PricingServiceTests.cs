using System.Text.Json;
using CounterQuote.Api.Controllers;
using CounterQuote.Api.Data;
using CounterQuote.Api.Models;
using CounterQuote.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace CounterQuote.Api.Tests;

public class PricingServiceTests : IDisposable
{
    private readonly SqliteConnection _connection = new("Data Source=:memory:");
    private readonly ShopPricingService _pricing = new();

    public PricingServiceTests()
    {
        _connection.Open();
        using AppDbContext db = CreateDb();
        db.Database.Migrate();
    }

    public void Dispose() => _connection.Dispose();

    private AppDbContext CreateDb() =>
        new(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(_connection).Options);

    private static string RectangleJson(double width, double depth, bool[] finishedEdges, string[]? cornerTypes = null)
    {
        CounterGeometry geometry = new()
        {
            Vertices =
            [
                new() { X = 0, Y = 0, CornerType = cornerTypes?[0] ?? "Square" },
                new() { X = width, Y = 0, CornerType = cornerTypes?[1] ?? "Square" },
                new() { X = width, Y = depth, CornerType = cornerTypes?[2] ?? "Square" },
                new() { X = 0, Y = depth, CornerType = cornerTypes?[3] ?? "Square" },
            ],
            Edges = finishedEdges.Select(f => new GeometryEdge { IsFinished = f }).ToList(),
        };
        return JsonSerializer.Serialize(geometry);
    }

    private static string LShapeJson()
    {
        // 96" wide top leg (25.5" deep) + 72" tall right leg (25.5" wide).
        // Area = 96*25.5 + 46.5*25.5 = 3633.75 sq in = 25.23 sq ft.
        CounterGeometry geometry = new()
        {
            Vertices =
            [
                new() { X = 0, Y = 0 },
                new() { X = 96, Y = 0 },
                new() { X = 96, Y = 72, CornerType = "Radius" },
                new() { X = 70.5, Y = 72 },
                new() { X = 70.5, Y = 25.5 }, // inside corner
                new() { X = 0, Y = 25.5 },
            ],
            Edges =
            [
                new() { IsFinished = false }, // back wall
                new() { IsFinished = false }, // right wall
                new() { IsFinished = true },  // bottom right end (25.5")
                new() { IsFinished = true },  // inner vertical (46.5")
                new() { IsFinished = true },  // inner horizontal (70.5")
                new() { IsFinished = true },  // left end (25.5")
            ],
        };
        return JsonSerializer.Serialize(geometry);
    }

    private static string UShapeJson()
    {
        // 120" wide back, two 72" legs, 24" depth.
        // Area = 120*24 + 2*(48*24) = 2880 + 2304 = 5184 sq in = 36.0 sq ft.
        CounterGeometry geometry = new()
        {
            Vertices =
            [
                new() { X = 0, Y = 0 },
                new() { X = 120, Y = 0 },
                new() { X = 120, Y = 72 },
                new() { X = 96, Y = 72 },
                new() { X = 96, Y = 24 }, // inside corner 1
                new() { X = 24, Y = 24 }, // inside corner 2
                new() { X = 24, Y = 72 },
                new() { X = 0, Y = 72 },
            ],
            Edges =
            [
                new() { IsFinished = false }, // back wall
                new() { IsFinished = false }, // right wall
                new() { IsFinished = true },  // right return (24")
                new() { IsFinished = true },  // right inner (48")
                new() { IsFinished = true },  // center front (72")
                new() { IsFinished = true },  // left inner (48")
                new() { IsFinished = true },  // left return (24")
                new() { IsFinished = false }, // left wall
            ],
        };
        return JsonSerializer.Serialize(geometry);
    }

    [Fact]
    public void GeometryMath_analyzes_rectangle_with_single_finished_front_edge()
    {
        string json = RectangleJson(96, 25.5, [false, false, true, false]);
        Assert.True(GeometryMath.TryParse(json, out CounterGeometry? parsed));

        GeometryMetrics metrics = GeometryMath.Analyze(parsed);
        Assert.True(metrics.IsValid);
        Assert.Equal(17.0, metrics.AreaSqFt);
        Assert.Equal(8.0, metrics.FinishedLinearFt);
        Assert.Equal(0, metrics.InsideCornerCount);
        Assert.Equal(4, metrics.OutsideCornerCount);
    }

    [Fact]
    public void GeometryMath_is_invariant_to_vertex_winding_direction()
    {
        string json = LShapeJson();
        Assert.True(GeometryMath.TryParse(json, out CounterGeometry? cw));

        CounterGeometry ccw = new()
        {
            Vertices = cw!.Vertices.Reverse().ToList(),
        };

        GeometryMetrics cwMetrics = GeometryMath.Analyze(cw);
        GeometryMetrics ccwMetrics = GeometryMath.Analyze(ccw);

        Assert.Equal(cwMetrics.AreaSqFt, ccwMetrics.AreaSqFt);
        Assert.Equal(1, cwMetrics.InsideCornerCount);
        Assert.Equal(1, ccwMetrics.InsideCornerCount);
        Assert.Equal(5, cwMetrics.OutsideCornerCount);
        Assert.Equal(5, ccwMetrics.OutsideCornerCount);
    }

    [Fact]
    public void GeometryMath_rejects_malformed_or_degenerate_json()
    {
        Assert.False(GeometryMath.TryParse("[]", out _));
        Assert.False(GeometryMath.TryParse("{not-json", out _));
        Assert.False(GeometryMath.TryParse("", out _));

        CounterGeometry flatLine = new()
        {
            Vertices = [new() { X = 0, Y = 0 }, new() { X = 10, Y = 0 }, new() { X = 20, Y = 0 }],
        };
        Assert.False(GeometryMath.Analyze(flatLine).IsValid);
    }

    [Fact]
    public void Rectangle_granite_eased_quote_calculates_expected_total()
    {
        // 96" x 25.5" = 17.0 sq ft, +10% waste = 18.7 sq ft * $65 = $1,215.50
        // Eased edge (8 lin ft) = $0.00 (included)
        // Drop-in sink = $125.00
        // Total = $1,340.50
        Job job = new() { Material = "Granite", EdgeProfile = "Eased" };
        CounterShape shape = new()
        {
            ShapeType = "Rectangle",
            GeometryJson = RectangleJson(96, 25.5, [false, false, true, false]),
        };
        List<Sink> sinks = [new() { Type = "Drop-in", Quantity = 1 }];

        PriceQuote quote = _pricing.Quote(job, shape, sinks);

        Assert.Equal(1340.50m, quote.Total);
        Assert.Equal(3, quote.Lines.Count);
        Assert.Contains(quote.Lines, l => l.Label.Contains("included") && l.Amount == 0m);
    }

    [Fact]
    public void L_shape_quartz_bullnose_with_radius_corner_and_undermount_sink_calculates_expected_total()
    {
        // Area = 25.23 sq ft, +15% waste = 29.0145 * $80 = $2,321.16
        // Finished edges = (25.5 + 46.5 + 70.5 + 25.5)/12 = 168/12 = 14.0 lin ft * $18 = $252.00
        // 1 inside seam = $125.00
        // 1 radius corner = $65.00
        // 1 undermount sink = $225.00
        // Total = 2321.16 + 252.00 + 125.00 + 65.00 + 225.00 = $2,988.16
        Job job = new() { Material = "Quartz", EdgeProfile = "Bullnose" };
        CounterShape shape = new() { ShapeType = "L", GeometryJson = LShapeJson() };
        List<Sink> sinks = [new() { Type = "Undermount", Quantity = 1 }];

        PriceQuote quote = _pricing.Quote(job, shape, sinks);

        Assert.NotNull(quote.Metrics);
        Assert.Equal(25.23, quote.Metrics!.AreaSqFt);
        Assert.Equal(14.0, quote.Metrics.FinishedLinearFt);
        Assert.Equal(1, quote.Metrics.InsideCornerCount);
        Assert.Equal(1, quote.Metrics.RadiusCornerCount);
        Assert.Equal(2988.16m, quote.Total);
    }

    [Fact]
    public void U_shape_marble_ogee_with_two_seams_and_multiple_sinks_calculates_expected_total()
    {
        // Area = 36.0 sq ft, +20% waste = 43.2 * $95 = $4,104.00
        // Finished edges = (24 + 48 + 72 + 48 + 24)/12 = 216/12 = 18.0 lin ft * $30 = $540.00
        // 2 inside seams = $250.00
        // 2 farmhouse sinks = $600.00
        // Total = 4104 + 540 + 250 + 600 = $5,494.00
        Job job = new() { Material = "Marble", EdgeProfile = "Ogee" };
        CounterShape shape = new() { ShapeType = "U", GeometryJson = UShapeJson() };
        List<Sink> sinks = [new() { Type = "Farmhouse", Quantity = 2 }];

        PriceQuote quote = _pricing.Quote(job, shape, sinks);

        Assert.NotNull(quote.Metrics);
        Assert.Equal(36.0, quote.Metrics!.AreaSqFt);
        Assert.Equal(18.0, quote.Metrics.FinishedLinearFt);
        Assert.Equal(2, quote.Metrics.InsideCornerCount);
        Assert.Equal(5494.00m, quote.Total);
    }

    [Fact]
    public void Missing_shape_does_not_throw_and_still_prices_sinks()
    {
        Job job = new() { Material = "Quartz", EdgeProfile = "Bevel" };
        List<Sink> sinks = [new() { Type = "Undermount", Quantity = 1 }];

        PriceQuote quote = _pricing.Quote(job, null, sinks);

        Assert.Null(quote.Metrics);
        Assert.Equal(225.00m, quote.Total);
        Assert.Single(quote.Lines);
    }

    [Fact]
    public async Task Quotes_and_job_delete_routes_work_end_to_end()
    {
        int jobId;
        using (AppDbContext db = CreateDb())
        {
            ActionResult<Job> created = await new JobsController(db).Create(new Job
            {
                CustomerName = "QA Test",
                Material = "Quartz",
                EdgeProfile = "Bevel",
            });
            CreatedAtActionResult createdResult = Assert.IsType<CreatedAtActionResult>(created.Result);
            jobId = Assert.IsType<Job>(createdResult.Value).Id;

            await new CounterShapesController(db).Upsert(jobId, new CounterShape
            {
                ShapeType = "Rectangle",
                DepthInches = 25.5,
                GeometryJson = RectangleJson(72, 25.5, [false, true, true, false]),
            });
            await new SinksController(db).Create(jobId, new Sink { Type = "Undermount", X = 36, Y = 12, Quantity = 1 });
        }

        using (AppDbContext db = CreateDb())
        {
            QuotesController quotes = new(db, _pricing);
            ActionResult<PriceQuote> dbQuoteResult = await quotes.Quote(jobId);
            PriceQuote dbQuote = Assert.IsType<PriceQuote>(dbQuoteResult.Value);
            Assert.True(dbQuote.Total > 0m);

            ActionResult<PriceQuote> previewResult = quotes.Preview(new QuotePreviewRequest(
                "Quartz",
                "Bevel",
                new CounterShape
                {
                    ShapeType = "Rectangle",
                    GeometryJson = RectangleJson(72, 25.5, [false, true, true, false]),
                },
                [new Sink { Type = "Undermount", Quantity = 1 }]));
            PriceQuote previewQuote = Assert.IsType<PriceQuote>(previewResult.Value);
            Assert.Equal(dbQuote.Total, previewQuote.Total);
            Assert.Equal(dbQuote.Lines, previewQuote.Lines);

            ActionResult<PricingCatalog> catalogResult = quotes.Catalog();
            PricingCatalog catalog = Assert.IsType<PricingCatalog>(catalogResult.Value);
            Assert.Equal(80m, catalog.MaterialsPerSqFt["Quartz"]);
        }

        using (AppDbContext db = CreateDb())
        {
            IActionResult deleteResult = await new JobsController(db).Delete(jobId);
            Assert.IsType<NoContentResult>(deleteResult);
        }

        using (AppDbContext readDb = CreateDb())
        {
            Assert.Empty(readDb.Jobs);
            Assert.Empty(readDb.Shapes);
            Assert.Empty(readDb.Sinks);
        }
    }

    [Fact]
    public void Angled_trapezoid_detects_non_90_corners_and_applies_25_percent_waste()
    {
        // (0,0)->(72,0)->(96,24)->(0,24): area = (72+96)/2 * 24 = 2016 sq in = 14.0 sq ft
        // 2 angled corners (45° and 135°), 0 inside corners
        // Quartz $80 * 14.0 * 1.25 = $1,400.00 + 2 * $75 = $150.00 => Total $1,550.00
        CounterGeometry geometry = new()
        {
            Vertices =
            [
                new() { X = 0, Y = 0 },
                new() { X = 72, Y = 0 },
                new() { X = 96, Y = 24 },
                new() { X = 0, Y = 24 },
            ],
            Edges =
            [
                new() { IsFinished = false },
                new() { IsFinished = true },
                new() { IsFinished = true },
                new() { IsFinished = false },
            ],
        };

        Job job = new() { Material = "Quartz", EdgeProfile = "Eased" };
        CounterShape shape = new() { ShapeType = "Custom", GeometryJson = JsonSerializer.Serialize(geometry) };

        PriceQuote quote = _pricing.Quote(job, shape, []);

        Assert.NotNull(quote.Metrics);
        Assert.Equal(14.0, quote.Metrics!.AreaSqFt);
        Assert.Equal(2, quote.Metrics.AngledCornerCount);
        Assert.Equal(0, quote.Metrics.InsideCornerCount);
        Assert.Equal(1550.00m, quote.Total);
        Assert.Contains(quote.Lines, l => l.Label.Contains("25% waste"));
    }

    [Fact]
    public void Multi_leg_bumpout_infers_higher_waste_and_counts_inside_seams()
    {
        // L-shape with a front bumpout -> 10 vertices, 3 inside corners
        // Top leg 96x24 (2304) + right leg 24x48 (1152) + front bumpout 24x12 (288) = 3744 sq in = 26.0 sq ft
        CounterGeometry geometry = new()
        {
            Vertices =
            [
                new() { X = 0, Y = 0 },
                new() { X = 96, Y = 0 },
                new() { X = 96, Y = 72 },
                new() { X = 72, Y = 72 },
                new() { X = 72, Y = 24 }, // inside corner 1
                new() { X = 48, Y = 24 }, // inside corner 2
                new() { X = 48, Y = 36 },
                new() { X = 24, Y = 36 },
                new() { X = 24, Y = 24 }, // inside corner 3
                new() { X = 0, Y = 24 },
            ],
        };

        Job job = new() { Material = "Granite", EdgeProfile = "Eased" };
        // Even if ShapeType is labeled "Bumpout" (20% mapped), 3 inside corners triggers 25% complexity waste
        CounterShape shape = new() { ShapeType = "Bumpout", GeometryJson = JsonSerializer.Serialize(geometry) };

        PriceQuote quote = _pricing.Quote(job, shape, []);

        Assert.NotNull(quote.Metrics);
        Assert.Equal(26.0, quote.Metrics!.AreaSqFt);
        Assert.Equal(3, quote.Metrics.InsideCornerCount);
        // 26.0 * 1.25 * $65 = $2,112.50 + 3 * $125 = $375.00 => $2,487.50
        Assert.Equal(2487.50m, quote.Total);
    }

    [Fact]
    public void Self_intersecting_bowtie_polygon_is_rejected_with_warning()
    {
        CounterGeometry bowtie = new()
        {
            Vertices =
            [
                new() { X = 0, Y = 0 },
                new() { X = 48, Y = 24 },
                new() { X = 48, Y = 0 },
                new() { X = 0, Y = 24 },
            ],
        };

        Job job = new() { Material = "Quartz", EdgeProfile = "Bevel" };
        CounterShape shape = new() { ShapeType = "Freehand", GeometryJson = JsonSerializer.Serialize(bowtie) };

        PriceQuote quote = _pricing.Quote(job, shape, []);

        Assert.NotNull(quote.Metrics);
        Assert.False(quote.Metrics!.IsValid);
        Assert.Equal(0m, quote.Total);
        Assert.NotNull(quote.Warnings);
        Assert.Contains(quote.Warnings!, w => w.Contains("cross", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void Mitered_outside_corner_adds_miter_surcharge()
    {
        Job job = new() { Material = "Granite", EdgeProfile = "Eased" };
        CounterShape shape = new()
        {
            ShapeType = "Rectangle",
            GeometryJson = RectangleJson(96, 25.5, [false, false, true, false], ["Square", "Square", "Mitered", "Square"]),
        };

        PriceQuote quote = _pricing.Quote(job, shape, []);

        Assert.NotNull(quote.Metrics);
        Assert.Equal(1, quote.Metrics!.MiteredCornerCount);
        // 17.0 * 1.10 * $65 = $1,215.50 + $95 = $1,310.50
        Assert.Equal(1310.50m, quote.Total);
    }
}
