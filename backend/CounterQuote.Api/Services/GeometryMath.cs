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
    int ClippedCornerCount,
    int MiteredCornerCount = 0,
    int AngledCornerCount = 0,
    string? ValidationError = null);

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
            return InvalidMetrics("At least 3 vertices are required.");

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
                return InvalidMetrics("Vertex coordinates must be finite numbers.");

            signedDoubleArea += (curr.X * next.Y) - (next.X * curr.Y);

            double edgeLen = Hypot(next.X - curr.X, next.Y - curr.Y);
            totalPerimeterIn += edgeLen;

            bool isFinished = geometry.Edges is null
                || i >= geometry.Edges.Count
                || geometry.Edges[i].IsFinished;
            if (isFinished)
                finishedIn += edgeLen;
        }

        if (HasSelfIntersection(v))
            return InvalidMetrics("Polygon edges cannot cross each other.");

        double areaSqIn = Math.Abs(signedDoubleArea) / 2.0;
        if (areaSqIn <= 1e-6)
            return InvalidMetrics("Polygon area must be greater than zero.");

        int insideCorners = 0;
        int outsideCorners = 0;
        int radiusCorners = 0;
        int clippedCorners = 0;
        int miteredCorners = 0;
        int angledCorners = 0;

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

            double cosTheta = ((dx1 * dx2) + (dy1 * dy2)) / (len1 * len2);
            if (Math.Abs(cosTheta) > 0.05)
                angledCorners++;

            if (sinTheta * orientation > 0)
            {
                outsideCorners++;
                if (string.Equals(curr.CornerType, "Radius", StringComparison.OrdinalIgnoreCase))
                    radiusCorners++;
                else if (string.Equals(curr.CornerType, "Clipped", StringComparison.OrdinalIgnoreCase))
                    clippedCorners++;
                else if (string.Equals(curr.CornerType, "Mitered", StringComparison.OrdinalIgnoreCase))
                    miteredCorners++;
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
            ClippedCornerCount: clippedCorners,
            MiteredCornerCount: miteredCorners,
            AngledCornerCount: angledCorners);
    }

    private static bool HasSelfIntersection(IReadOnlyList<GeometryPoint> v)
    {
        int n = v.Count;
        if (n < 4)
            return false;

        for (int i = 0; i < n; i++)
        {
            GeometryPoint a1 = v[i];
            GeometryPoint a2 = v[(i + 1) % n];
            if (Hypot(a2.X - a1.X, a2.Y - a1.Y) <= 1e-6)
                continue;

            for (int j = i + 2; j < n; j++)
            {
                if (i == 0 && j == n - 1)
                    continue;

                GeometryPoint b1 = v[j];
                GeometryPoint b2 = v[(j + 1) % n];
                if (Hypot(b2.X - b1.X, b2.Y - b1.Y) <= 1e-6)
                    continue;

                if (SegmentsIntersect(a1, a2, b1, b2))
                    return true;
            }
        }

        return false;
    }

    private static bool SegmentsIntersect(GeometryPoint p1, GeometryPoint p2, GeometryPoint p3, GeometryPoint p4)
    {
        double d1 = Cross(p3, p4, p1);
        double d2 = Cross(p3, p4, p2);
        double d3 = Cross(p1, p2, p3);
        double d4 = Cross(p1, p2, p4);

        const double eps = 1e-6;
        if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) &&
            ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps)))
        {
            return true;
        }

        if (Math.Abs(d1) <= eps && OnSegment(p3, p4, p1)) return true;
        if (Math.Abs(d2) <= eps && OnSegment(p3, p4, p2)) return true;
        if (Math.Abs(d3) <= eps && OnSegment(p1, p2, p3)) return true;
        if (Math.Abs(d4) <= eps && OnSegment(p1, p2, p4)) return true;

        return false;
    }

    private static double Cross(GeometryPoint a, GeometryPoint b, GeometryPoint c) =>
        ((b.X - a.X) * (c.Y - a.Y)) - ((b.Y - a.Y) * (c.X - a.X));

    private static bool OnSegment(GeometryPoint a, GeometryPoint b, GeometryPoint p) =>
        p.X <= Math.Max(a.X, b.X) + 1e-6 &&
        p.X >= Math.Min(a.X, b.X) - 1e-6 &&
        p.Y <= Math.Max(a.Y, b.Y) + 1e-6 &&
        p.Y >= Math.Min(a.Y, b.Y) - 1e-6;

    private static double Hypot(double dx, double dy) => Math.Sqrt((dx * dx) + (dy * dy));

    private static bool IsFinite(GeometryPoint p) => double.IsFinite(p.X) && double.IsFinite(p.Y);

    private static GeometryMetrics InvalidMetrics(string error) =>
        new(false, 0, 0, 0, 0, 0, 0, 0, 0, 0, error);
}
