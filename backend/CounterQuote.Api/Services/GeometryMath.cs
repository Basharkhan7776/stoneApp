using System.Text.Json;
using CounterQuote.Api.Models;

namespace CounterQuote.Api.Services;

public sealed record GeometryMetrics(
    bool IsValid,
    double AreaSqFt,
    double FinishedLinearFt,
    double TotalPerimeterFt,
    int InsideCornerCount,
    int OutsideCornerCount,
    int RadiusCornerCount,
    int ClippedCornerCount);

public static class GeometryMath
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    public static bool TryParse(string? geometryJson, out CounterGeometry? geometry)
    {
        geometry = null;
        if (string.IsNullOrWhiteSpace(geometryJson))
            return false;

        try
        {
            CounterGeometry? parsed = JsonSerializer.Deserialize<CounterGeometry>(geometryJson, JsonOptions);
            if (parsed?.Vertices is null || parsed.Vertices.Count < 3)
                return false;

            geometry = parsed;
            return true;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    public static GeometryMetrics Analyze(CounterGeometry? geometry)
    {
        if (geometry?.Vertices is null || geometry.Vertices.Count < 3)
            return EmptyMetrics;

        IReadOnlyList<GeometryPoint> v = geometry.Vertices;
        int n = v.Count;

        double signedDoubleArea = 0;
        double totalPerimeterIn = 0;
        double finishedIn = 0;

        for (int i = 0; i < n; i++)
        {
            GeometryPoint curr = v[i];
            GeometryPoint next = v[(i + 1) % n];

            if (!IsFinite(curr) || !IsFinite(next))
                return EmptyMetrics;

            signedDoubleArea += (curr.X * next.Y) - (next.X * curr.Y);

            double edgeLen = Hypot(next.X - curr.X, next.Y - curr.Y);
            totalPerimeterIn += edgeLen;

            bool isFinished = geometry.Edges is null
                || i >= geometry.Edges.Count
                || geometry.Edges[i].IsFinished;
            if (isFinished)
                finishedIn += edgeLen;
        }

        double areaSqIn = Math.Abs(signedDoubleArea) / 2.0;
        if (areaSqIn <= 1e-6)
            return EmptyMetrics;

        int insideCorners = 0;
        int outsideCorners = 0;
        int radiusCorners = 0;
        int clippedCorners = 0;

        double orientation = Math.Sign(signedDoubleArea);

        for (int i = 0; i < n; i++)
        {
            GeometryPoint prev = v[(i - 1 + n) % n];
            GeometryPoint curr = v[i];
            GeometryPoint next = v[(i + 1) % n];

            double dx1 = curr.X - prev.X;
            double dy1 = curr.Y - prev.Y;
            double dx2 = next.X - curr.X;
            double dy2 = next.Y - curr.Y;

            double len1 = Hypot(dx1, dy1);
            double len2 = Hypot(dx2, dy2);
            if (len1 <= 1e-6 || len2 <= 1e-6)
                continue;

            double sinTheta = ((dx1 * dy2) - (dy1 * dx2)) / (len1 * len2);
            if (Math.Abs(sinTheta) < 1e-4)
                continue;

            if (sinTheta * orientation > 0)
            {
                outsideCorners++;
                if (string.Equals(curr.CornerType, "Radius", StringComparison.OrdinalIgnoreCase))
                    radiusCorners++;
                else if (string.Equals(curr.CornerType, "Clipped", StringComparison.OrdinalIgnoreCase))
                    clippedCorners++;
            }
            else
            {
                insideCorners++;
            }
        }

        return new GeometryMetrics(
            IsValid: true,
            AreaSqFt: Math.Round(areaSqIn / 144.0, 2),
            FinishedLinearFt: Math.Round(finishedIn / 12.0, 2),
            TotalPerimeterFt: Math.Round(totalPerimeterIn / 12.0, 2),
            InsideCornerCount: insideCorners,
            OutsideCornerCount: outsideCorners,
            RadiusCornerCount: radiusCorners,
            ClippedCornerCount: clippedCorners);
    }

    private static double Hypot(double dx, double dy) => Math.Sqrt((dx * dx) + (dy * dy));

    private static bool IsFinite(GeometryPoint p) => double.IsFinite(p.X) && double.IsFinite(p.Y);

    private static readonly GeometryMetrics EmptyMetrics = new(false, 0, 0, 0, 0, 0, 0, 0);
}
