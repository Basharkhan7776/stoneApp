using System.ComponentModel.DataAnnotations;

namespace CounterQuote.Api.Models;

public class Job
{
    public int Id { get; set; }

    [Required]
    public string CustomerName { get; set; } = "";

    public string Material { get; set; } = "";

    public string EdgeProfile { get; set; } = "";

    public DateTime CreatedDate { get; set; }

    public List<CounterShape> Shapes { get; set; } = [];

    public List<Sink> Sinks { get; set; } = [];
}
