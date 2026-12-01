# Answers

- **Name:** Bashar Khan
- **Email** (the one you applied with): basharkhan7776@gmail.com
- **Repo:** https://github.com/Basharkhan7776/stoneApp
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
 - For material and area, I calculate the net sq ft from the polygon coordinates (so L and U corners don't get counted twice) and add a waste factor based on the shape (10% for Rectangle, 15% for L, 20% for U, and up to 25% for custom/freehand shapes, bumpouts, or non 90° angles), multiplied by the stone rate (Granite $65, Quartz $80, Marble $95, Quartzite $105, Soapstone $90 per sq ft) [5][7].
 - For edges, walls don't need polishing so only exposed edges are charged per linear ft based on the edge profile (Eased is included/$0, Bevel $12, Bullnose $18, Ogee $30) [5].
 - For corners and sinks, inside corners on L, U, and bumpout shapes count as seams ($125 each), non 90° angled cuts add $75 per angle, custom outside corners add a fee (Radius $65, Clipped $85, Mitered $95), and sinks charge per cutout and quantity (Drop in $125, Undermount $225, Farmhouse $300) [5][7].
 - I also added a self intersection check in the geometry math so if a custom/freehand shape has crossing edges it returns a validation warning instead of a wrong area [7].

## 3. How did you use AI? Where did it help, and how did you lead it?
- In the [2] and [3] I use AI for the research part and understanding the codebase and frameworks.
- In [3] and [4] I use AI to implement the routes and test for inital check ups.
- In [5] and [6] I use AI to implement the logics and test where I make change the code accordingly.

## 4. What would you ask an industry expert to check or improve this?
 - Right now I am using a percentage waste factor by shape (10%–25%), so I would ask if a real shop needs actual slab nesting (for example when an L-shape barely needs a second slab or when veined stone needs book matching).
 - I count 1 seam per inside corner ($125), so I would check where seams are actually allowed (like keeping them away from sinks) and when deep overhangs need support brackets.
 - I would also verify if the edge profile rates, sink cutout fees, and not having a minimum job/templating fee or backsplash option match how shops quote small vs. full kitchen jobs.

  

## 5. What did you leave out, and what would you work on next?
 - Right now the geometry only uses straight polygon segments (and treats Radius corners as a flat fee), so I left out true circular/curved slabs, arc length costing, 2D slab nesting, and PDF quote export.
 - Next, I would add circular/curved slab support with proper arc length and higher CNC/waste costing, plus a Three.js 3D preview backed by the 2D SVG canvas so users can see stone textures, circular edges, and different edge grindings (Eased, Bevel, Bullnose, Ogee) in 3D.
 - I would also add in app help tutorials and richer tooltips so new users can immediately discover edge toggling, corner cycling, and custom bumpout/freehand tools.


## How to run it

After unzipping the project, you can run it either locally (two terminals) or with Docker:

**Prerequisites (for local run):** .NET SDK 8+ and Node.js 20.19+ (or 22.12+).

### Running backend locally (Terminal 1)

1. Go to the API directory:
   ```bash
   cd backend/CounterQuote.Api
   ```
2. Restore packages and run the server (SQLite DB and migrations are applied automatically on startup):
   ```bash
   dotnet restore
   dotnet run
   ```
   Backend runs at `http://localhost:5080` (Swagger UI at `http://localhost:5080/swagger`).

### Running frontend locally (Terminal 2)

1. From the project root, go to the frontend directory:
   ```bash
   cd frontend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the dev server:
   ```bash
   npm run dev
   ```
   Frontend runs at `http://localhost:5173` — open it in your browser.

### Running with Docker (Alternative)

From the project root:
```bash
docker compose up --build
```
Then open `http://localhost:5173` (API at `http://localhost:5080`).
  


## What we should know to evaluate it

 - First, open `http://localhost:5173`, click New job (or open one of the seeded sample jobs), switch between Rectangle, L-Shape, and U-Shape, and resize the dimensions, you will see Live Estimate update immediately and auto save (`Saved` badge) without needing a manual save button.
 - A few features you might miss: you can click any edge on the SVG to toggle Exposed (solid blue, charged per linear ft) vs. Wall (dashed gray, $0), click any outside corner to cycle `Square` -> `Radius` -> `Clipped` -> `Mitered`, switch to Custom to drag corners for non 90° angles or click `+` on an edge for bumpouts / Draw Freehand (crossing edges show a warning), and use Place on SVG to drop and drag sinks. Swagger is also at `http://localhost:5080/swagger`.
 - For known limitations, pricing uses shape based waste factors (10%–25%) rather than 2D slab sheet nesting, and automated tests cover the backend (`dotnet test`, 22 tests) and frontend build (`npm run build`) without a separate frontend E2E test suite.

## Screenshots

Add 2–3 to your project and list them here.
### Jobs overview table with material, edge profile, and delete action

 [screenshots/jobs-list.png](https://github.com/Basharkhan7776/stoneApp/blob/main/screenshots/jobs-list.png?raw=true)
 
### Interactive L-shape Quartz + Bullnose designer with exposed/wall edge toggles, Radius corner, Undermount sink, and live quote

 [screenshots/job-designer-l-shape.png](https://github.com/Basharkhan7776/stoneApp/blob/main/screenshots/job-designer-l-shape.png?raw=true) 
 
### Interactive U-shape Marble + Ogee designer with 2 inside seams, Clipped corner, Farmhouse sink, and live quote

 [screenshots/job-designer-u-shape.png](https://github.com/Basharkhan7776/stoneApp/blob/main/screenshots/job-designer-u-shape.png?raw=true)
