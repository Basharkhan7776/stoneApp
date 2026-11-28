using CounterQuote.Api.Controllers;
using CounterQuote.Api.Data;
using CounterQuote.Api.Models;
using CounterQuote.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;

namespace CounterQuote.Api.Tests;

public class ScaffoldingTests : IDisposable
{
    private readonly SqliteConnection _connection = new("Data Source=:memory:");

    public ScaffoldingTests()
    {
        _connection.Open();
        using AppDbContext db = CreateDb();
        db.Database.Migrate();
    }

    public void Dispose() => _connection.Dispose();

    private AppDbContext CreateDb() => new(new DbContextOptionsBuilder<AppDbContext>().UseSqlite(_connection).Options);

    private async Task<int> SeedJob()
    {
        using AppDbContext db = CreateDb();
        Job job = new() { CustomerName = "Rivera", Material = "Quartz", CreatedDate = DateTime.UtcNow };
        db.Jobs.Add(job);
        await db.SaveChangesAsync();
        return job.Id;
    }

    [Fact]
    public async Task Migrations_are_up_to_date()
    {
        using AppDbContext db = CreateDb();
        Assert.Empty(await db.Database.GetPendingMigrationsAsync());
    }

    [Fact]
    public async Task Edge_profile_is_persisted()
    {
        int jobId = await SeedJob();

        using (AppDbContext db = CreateDb())
        {
            Job job = await db.Jobs.FindAsync(jobId) ?? throw new InvalidOperationException();
            job.EdgeProfile = "Bullnose";
            await db.SaveChangesAsync();
        }

        using AppDbContext readDb = CreateDb();
        Assert.Equal("Bullnose", readDb.Jobs.Single().EdgeProfile);
    }

    [Fact]
    public async Task Shape_can_be_saved_and_read_back()
    {
        int jobId = await SeedJob();

        using (AppDbContext db = CreateDb())
        {
            await new CounterShapesController(db).Upsert(jobId, new CounterShape
            {
                ShapeType = "L",
                GeometryJson = "[[0,0],[1,0]]",
                DepthInches = 25.5,
            });
        }

        using AppDbContext readDb = CreateDb();
        ActionResult<CounterShape> result = await new CounterShapesController(readDb).Get(jobId);

        CounterShape shape = Assert.IsType<CounterShape>(result.Value);
        Assert.Equal("L", shape.ShapeType);
        Assert.Equal("[[0,0],[1,0]]", shape.GeometryJson);
        Assert.Equal(25.5, shape.DepthInches);
    }

    [Fact]
    public async Task Shape_upsert_updates_the_single_shape()
    {
        int jobId = await SeedJob();

        using (AppDbContext db = CreateDb())
            await new CounterShapesController(db).Upsert(jobId, new CounterShape { ShapeType = "Rectangle" });

        using (AppDbContext db = CreateDb())
            await new CounterShapesController(db).Upsert(jobId, new CounterShape { ShapeType = "U" });

        using AppDbContext readDb = CreateDb();
        CounterShape shape = Assert.Single(readDb.Shapes);
        Assert.Equal("U", shape.ShapeType);
    }

    [Fact]
    public async Task Sink_can_be_added_and_deleted()
    {
        int jobId = await SeedJob();
        int sinkId;

        using (AppDbContext db = CreateDb())
        {
            ActionResult<Sink> created = await new SinksController(db).Create(jobId, new Sink { Type = "Undermount" });
            CreatedResult result = Assert.IsType<CreatedResult>(created.Result);
            sinkId = Assert.IsType<Sink>(result.Value).Id;
        }

        using (AppDbContext db = CreateDb())
        {
            ActionResult<List<Sink>> all = await new SinksController(db).GetAll(jobId);
            Assert.Single(Assert.IsType<List<Sink>>(all.Value));
        }

        using (AppDbContext db = CreateDb())
            await new SinksController(db).Delete(sinkId);

        using AppDbContext readDb = CreateDb();
        Assert.Empty(readDb.Sinks);
    }

    [Fact]
    public async Task Getting_a_job_includes_shape_and_sinks()
    {
        int jobId = await SeedJob();

        using (AppDbContext db = CreateDb())
        {
            await new CounterShapesController(db).Upsert(jobId, new CounterShape { ShapeType = "U", GeometryJson = "[]" });
            await new SinksController(db).Create(jobId, new Sink { Type = "Drop-in" });
        }

        using AppDbContext readDb = CreateDb();
        ActionResult<Job> result = await new JobsController(readDb).Get(jobId);

        Job job = Assert.IsType<Job>(result.Value);
        Assert.Single(job.Shapes);
        Assert.Single(job.Sinks);
    }

    [Fact]
    public async Task Quote_route_returns_stub_payload()
    {
        int jobId = await SeedJob();

        using AppDbContext db = CreateDb();
        ActionResult<PriceQuote> result = await new QuotesController(db, new StubPricingService()).Quote(jobId);

        PriceQuote quote = Assert.IsType<PriceQuote>(result.Value);
        Assert.Equal(0m, quote.Total);
        Assert.Empty(quote.Lines);
    }

    [Fact]
    public async Task Deleting_a_job_cascades_children()
    {
        int jobId = await SeedJob();

        using (AppDbContext db = CreateDb())
        {
            await new CounterShapesController(db).Upsert(jobId, new CounterShape { ShapeType = "L", GeometryJson = "[]" });
            await new SinksController(db).Create(jobId, new Sink { Type = "Undermount" });
        }

        using (AppDbContext db = CreateDb())
        {
            Job job = await db.Jobs.SingleAsync();
            db.Jobs.Remove(job);
            await db.SaveChangesAsync();
        }

        using AppDbContext readDb = CreateDb();
        Assert.Empty(readDb.Shapes);
        Assert.Empty(readDb.Sinks);
    }
}
