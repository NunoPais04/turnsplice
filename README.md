# Turnsplice

**A local repair tool for a mesh that changes papyrus sheets.** Given a suspect rectangle in one tifxyz grid, a neighbouring grid and a CT volume, Turnsplice tests whether the missing continuation survives on the neighbour. It can write a new, inspectable tifxyz patch whose first edge comes from the neighbour and whose last edge stays on the original mesh. Both source grids remain intact.

The starting point is the [PHerc. 139 discussion in ScrollPrize/villa issue 3076](https://github.com/ScrollPrize/villa/issues/3076#issuecomment-8041655375). If a mesh settles on the next sheet and stays there, forcing both ends of a local refit to stay on that mesh can preserve the error. This tool changes one boundary condition, fits a surface and asks whether an independently constructed unrolling contradicts the change.

![Before and after weak support and turn matches for one development window](evidence.svg)

### What the patch changes

On w047, rows 46–56 and columns 98–102, the input switches between the reference turns 44 and 45. Joining w048 to the lower edge of w047 reduces weak samples on the 113 keV scan from **32.55% to 4.48%**. A CT refit keeping both w047 edges reaches 6.91% but still has 733 clear matches to turn 44 and 664 to turn 45. The proposed patch has 1,293 clear matches to 45. **171 positions remain unresolved**, including all 24 observations along the donor edge.

The output has 49 columns, 121 rows and 5,929 vertices. Its nominal size is about 0.77 × 1.92 mm at 9.362 µm per voxel. On a separate 77 keV acquisition of the same scroll, the weak fraction fell from 33.94% to 22.05% at the mapped positions. The same-edge refit and the external turn 45 scored slightly better than the splice on that second intensity measure. Identity and signal quality answer different questions.

This is a small, calibrated example. Out of 40 attempted windows only one produced a patch for review. The other results, including a false recommendation from CT alone, are in [the study](METHOD.md) and [the full measurements](metrics.csv). There is no claim of a fully unrolled sheet, readable ink or an independently certified repair.

## Reproduce the local repair

Use Node.js 24.2 or newer. The software has no npm dependencies, build step, telemetry or remote inference. Start in this directory. The 36 synthetic and format tests run offline.

```sh
node --test test/*.test.mjs
```

Read the data terms below before downloading. Only the explicit `fetch` command makes requests. It retrieves a fixed list of numerical assets, checks byte count and SHA-256, never follows redirects and verifies existing files before reuse. The small example uses 37 files, about 48.5 MB. Use empty or previously verified directories for data and a new directory for each result.

```sh
node source.mjs fetch sample data
node source.mjs verify sample data
node cli.mjs join data/w047.tifxyz data/w048.tifxyz data/primary 46 56 98 102 inspection --turns data/check 44
```

**Open `inspection/review.html` locally.** The top pair of images compares paths through the same CT samples. Move across rows and columns. Select the same-edge refit, linear bridge or projected turn 45 to compare assumptions. Expand *Compare native XY slices & contact sheets* to see both meshes intersect the same native XY plane and to inspect signal on each reconstructed surface. Try slice 7 at Z 3653, then inspect the low-coverage start of the strip. The small example and full local crop reproduce the same viewer.

* `report.json` records the rectangle, orientation, evidence, reference coverage, rejection reasons and export checks.
* `candidate.tifxyz` appears only after both gates pass. It contains `meta.json` and three float32 TIFFs. Load it as a **separate** surface in the coordinate system of volume 20250728140407. The reader and writer round-trip was verified in this package. Desktop VC3D import still needs independent testing.
* All derived files are private research materials. This repository distributes software, public source locations and aggregate results. Keep your local scan files, viewer and generated geometry outside public commits.

## Repeat the 40-window comparison

```sh
node source.mjs fetch study data
node reproduce.mjs data study-output
```

The full input is about 296.5 MB in 168 files, including the sample. The study first hashes every file offline, then reports all 40 windows. It writes `reports.json`, `metrics.csv` and a private inspection folder for each accepted candidate. Compare the CSV to [metrics.csv](metrics.csv) after normalizing line endings. There are 259 numerical rows and three explicit exclusions. Runtime varies by CPU. The fit itself only sees the primary acquisition.

## Try another suspected switch

```text
node cli.mjs join GRID DONOR LEVEL R0 R1 C0 C1 NEW_DIR [--reverse] [--turns REFS FIRST]
```

* Use two coordinate grids expressed in the same XYZ voxel coordinates as the supplied Zarr level. R and C are inclusive **zero-based** bounds in the first grid. Start with a rectangle 10 cells tall by 4 wide. Pick a plausible change site before fitting.
* The donor must have a unique ray intersection along the first boundary, 4–39 voxels away. Use `--reverse` when the last row needs the donor. Keep column ranges narrow enough to admit a common projection.
* Without `--turns`, the result is a preview. Export needs three consecutive comparison turns with uncertainty masks. In the example, `data/check/t044`, `t045` and `t046` each hold x, y and z TIFFs and `confidence.png`. A strong intensity improvement can still land on the wrong sheet.
* A reported abstention is a successful inspection with no export. Missing data, an ambiguous boundary or an unsafe projection can prevent a fit. The command then fails rather than manufacturing a surface.

## Sources and rights

[PHerc. 139 data, documentation and citation](https://scrollprize.org/data) from Vesuvius Challenge and EduceLab. Data used in this study came from the scans and published segments for PHerc. 139. The study interpolates CT samples, compares alternative paths and derives a local surface.

Giorgio Angelotti, Stephen Parsons, Sean Johnson, Elian Rafael Dal Prà, Johannes Rudolph, Paul Tafforeau, Alessandro Mirone, Paul Henderson, Hendrik Schilling, Forrest McDonald, David Josey, Youssef Nader, C. Seth Parker, W. Brent Seales. *Vesuvius Challenge - CT Scans of Herculaneum Papyri*. Vesuvius Challenge.

Credit to [AndreasHad04 for the independent unrolling and uncertainty masks](https://github.com/AndreasHad04/pherc139-unrolled/tree/4474a2ef239bfb6dd4ae689ea37e5498a93306d0) and to the contributors documenting the sheet jumps in [issue 3076](https://github.com/ScrollPrize/villa/issues/3076). The reference turn numbers are theirs. Turnsplice uses numerical data only from that project. The [manifest](inputs.json) pins the sources. The scans and derived mesh assets are governed by their own [CC BY-NC 4.0 conditions](https://creativecommons.org/licenses/by-nc/4.0/). Use them for permitted noncommercial research and preserve attribution and change notices.

The original software is under [MIT](LICENSE). **AI disclosure** — OpenAI Codex carried out the implementation, tests, numerical analysis and writing autonomously under the submitter's direction. This work has no independent papyrological validation.
