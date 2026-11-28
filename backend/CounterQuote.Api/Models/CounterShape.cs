namespace CounterQuote.Api.Models;

public class CounterShape
{
    public int Id { get; set; }

    public int JobId { get; set; }

    public string ShapeType { get; set; } = "Rectangle";

    public string GeometryJson { get; set; } = "";

    public double DepthInches { get; set; }
}
