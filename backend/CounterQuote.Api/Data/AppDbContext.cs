using CounterQuote.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace CounterQuote.Api.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<Job> Jobs => Set<Job>();
    public DbSet<CounterShape> Shapes => Set<CounterShape>();
    public DbSet<Sink> Sinks => Set<Sink>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        // SQLite doesn't store the time zone, so mark dates as UTC when reading.
        modelBuilder.Entity<Job>().Property(j => j.CreatedDate)
            .HasConversion(v => v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));

        modelBuilder.Entity<CounterShape>()
            .HasOne<Job>()
            .WithMany(j => j.Shapes)
            .HasForeignKey(s => s.JobId)
            .OnDelete(DeleteBehavior.Cascade);

        modelBuilder.Entity<CounterShape>()
            .HasIndex(s => s.JobId)
            .IsUnique();

        modelBuilder.Entity<Sink>()
            .HasOne<Job>()
            .WithMany(j => j.Sinks)
            .HasForeignKey(s => s.JobId)
            .OnDelete(DeleteBehavior.Cascade);
    }
}
