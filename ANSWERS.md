# Answers

- **Name:** Bashar Khan
- **Email** (the one you applied with): basharkhan7776@gmail.com
- **Phone** (optional):

A few sentences each is plenty.

**Note**: [Number] is the commit number in the Application.

## 1. What did you need to research, and how did you do it?
 - For backend part I haven't worked with .cs and dotnet, I research about both of this things and reading docs [2]. Second thing is the migrate in sql, mostly use in ORM's then deep down it use SQlite running locally [2]. 
 - Explore the BE and have basic customer data, need to implement shape, options and pricings in db then routes for it and then tests and dockers files is mostly to run app in container[3]. Implement smoke test [4].
 - Next I am implemeting the charging mechinisum in the routes and logic is mention in 2nd question [5] and test for the logics [6].
Include a link or two.

Topic	Docs
C# language	https://learn.microsoft.com/dotnet/csharp/ 
ASP.NET Core Web API	https://learn.microsoft.com/aspnet/core/web-api/ 
xUnit	https://xunit.net/docs/getting-started/netcore/cmdline 
SQLite	https://sqlite.org/docs.html 
dotnet CLI	https://learn.microsoft.com/dotnet/core/tools/ 

## 2. How did you decide what to charge for, and how?
 - After looking into how countertop shops actually make quotes, I saw they don't just do length x width, they charge based on material sq ft, waste from cutting slabs, finished edges, seams/corners, and sink cutouts [5].
 - For material and area, I calculate the net sq ft from the polygon coordinates (so L and U corners don't get counted twice) and add a waste factor based on the shape (10% for Rectangle, 15% for L, 20% for U, and up to 25% for custom/freehand shapes, bumpouts, or non-90° angles), multiplied by the stone rate (Granite $65, Quartz $80, Marble $95, Quartzite $105, Soapstone $90 per sq ft) [5][7].
 - For edges, walls don't need polishing so only exposed edges are charged per linear ft based on the edge profile (Eased is included/$0, Bevel $12, Bullnose $18, Ogee $30) [5].
 - For corners and sinks, inside corners on L, U, and bumpout shapes count as seams ($125 each), non-90° angled cuts add $75 per angle, custom outside corners add a fee (Radius $65, Clipped $85, Mitered $95), and sinks charge per cutout and quantity (Drop-in $125, Undermount $225, Farmhouse $300) [5][7].
 - I also added a self-intersection check in the geometry math so if a custom/freehand shape has crossing edges it returns a validation warning instead of a wrong area [7].

## 3. How did you use AI? Where did it help, and how did you lead it?
- In the [2] and [3] I use AI for the research part and understanding the codebase and frameworks.
- In [3] and [4] I use AI to implement the routes and test for inital check ups.
- In [5] and [6] I use AI to implement the logics and test where I make change the code accordingly.

## 4. What would you ask an industry expert to check or improve this?

## 5. What did you leave out, and what would you work on next?

## How to run it

The exact steps from a fresh unzip, and anything we need to install.

## What we should know to evaluate it

What to try first, features we might miss, and known problems.

## Screenshots

Add 2–3 to your project and list them here.
- `screenshots/jobs-list.png` — Jobs overview table with material, edge profile, and delete action
- `screenshots/job-designer-l-shape.png` — Interactive L-shape Quartz + Bullnose designer with exposed/wall edge toggles, Radius corner, Undermount sink, and live quote
- `screenshots/job-designer-u-shape.png` — Interactive U-shape Marble + Ogee designer with 2 inside seams, Clipped corner, Farmhouse sink, and live quote
