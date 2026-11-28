namespace CounterQuote.Api.Models;

public class Sink
{
    public int Id { get; set; }

    public int JobId { get; set; }

    public string Type { get; set; } = "";

    public double X { get; set; }

    public double Y { get; set; }

    public int Quantity { get; set; } = 1;
}
