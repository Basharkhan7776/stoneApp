namespace CounterQuote.Api.Models;

public sealed record GeometryPoint
{
    public double X { get; init; }
    public double Y { get; init; }
    public string CornerType { get; init; } = "Square";
}

public sealed record GeometryEdge
{
    public bool IsFinished { get; init; } = true;
}

public sealed record CounterGeometry
{
    public IReadOnlyList<GeometryPoint> Vertices { get; init; } = Array.Empty<GeometryPoint>();
    public IReadOnlyList<GeometryEdge>? Edges { get; init; }
}
