# A change of edge on PHerc. 139

## Study question

Can a local repair borrow a missing section from the next winding and rejoin the right part of the original mesh? A bright path is insufficient evidence. The two adjacent sheets can both be bright. The operator supplies the window, direction and neighbouring grid. Turnsplice never searches an entire scroll for favourable rectangles.

### Data and coordinate conventions

| Role | Input | Use |
| --- | --- | --- |
| Primary | PHerc. 139, 20250728140407, 113 keV, 9.362 µm, level 0 | Optimize and screen |
| Geometry | Published t2 tifxyz segments w046–w049 in the primary volume | Guide and donor edges |
| Reference | AndreasHad04 turns 43–47 and uncertainty masks at commit `4474a2ef` | Veto, coverage and comparison |
| Other acquisition | PHerc. 139, 20250820105138, 77 keV, 2.403 µm, level 2 | Post-fit check at 9.612 µm effective spacing |

Array axes and chunks are ZYX. Positions are XYZ with integer voxel centres. CT values use trilinear interpolation. The separately published r1 transform fitted to eight landmarks maps the second full-resolution volume into the first. We invert it for the post-fit check and divide by four. A second calculation subtracts 1.5 full-resolution voxels along each axis before division to expose sensitivity to the centre convention. No registration was fitted to the proposed geometry. The two acquisitions share the specimen. Position errors of a few voxels can matter, and intensities at different energies are not interchangeable.

### Geometric construction

1. Subdivide each guide cell 12 times along each dimension. Select a single direction that gives a positive projected Jacobian at all four corners of each guide quad. Refuse a chart with minimum normalized margin below 0.21. Moving a point along that direction preserves its projection.
2. Intersect each ray with the donor's triangles, using a fixed top-left to bottom-right diagonal. Merge coincident edge intersections. At the incoming boundary demand a single hit at absolute depth 4–39 within a search radius of 42 native voxels. Different source UV lattices need no index correspondence.
3. On 25 even columns compare two endpoint pairs. One starts and ends on the original. The other starts at the donor hit and ends on the original. Both search the same depth lattice. A second-order dynamic program tracks depth and depth increment. The maximum absolute increment is 3. Costs include CT support, speed, curvature and a small depth prior. Fractional endpoints are restored after the discrete fit.
4. Perform nine alternating sweeps across columns with a Huber-like coupling of 0.12 to fitted neighbours. Interpolate the 24 odd columns between fitted columns and pin their boundaries. For the final fit also penalize squared drift from the linear boundary-offset path with weight 0.002. Apply the same regularization to both endpoint choices.
5. The CT gate requires at least 75% of the independent profile optimizations to prefer the donor and a median cost advantage of at least 1. The pilot and final fits must each lower the weak fraction by at least 25% versus their corresponding same-edge refit, strictly improve on it, stay below 8% weak, avoid a gap longer than 24 voxels, and keep the largest transverse depth change at most 4. Saturating the search or failing to improve on the original also blocks a patch.
6. Apply the reference veto below. Before writing, quantize to float32, verify the projected corners of every quad and check for crossings of non-neighbouring perimeter edges. Write a new tifxyz grid, recompute its bbox and audit every reloaded point. The successful example had a maximum round-trip difference of 0.000300 voxel or less. This geometric check does not guarantee anatomical correctness or guarantee clearance from other turns.

The [route cost](routes.mjs), [coupling and interpolation](fit.mjs), [decision thresholds](reconnect.mjs), [external veto](assess.mjs) and [projection checks](export.mjs) are plain JavaScript with no learned weights.

## Measurement

**CT support.** On each odd column sample the quarter and three-quarter positions of each of the 120 trace intervals. That gives 5,760 probes per path. Values below 70 count as weak. The run statistic integrates half the segment length per weak probe. The probes lie off the fit lattice but share nearby voxels with it. They participate in the decision and are correlated. No confidence interval or hypothesis test treats them as independent observations.

**Turn identity.** At every second row on the odd columns, measure the exact closest point on triangles from three comparison turns. For w047 these are 44, 45 and 46. A clear match requires distance at most 8 voxels, three mask values of 90 on the winning triangle and a lead of at least 3 voxels over any competing turn. The search radius is 28. Positions outside the distance bound, on doubtful triangles or too close to call stay unresolved. The 1,464 probes use a different lattice from the CT probes.

**Export veto.** Each original edge needs at least 12 clear matches out of 24, all agreeing, and the two edges must name different turns. At least half of all splice probes must unambiguously match the destination turn. A single clear contradiction vetoes export. We do not require a match at every splice row. Inspect the orange coverage marks at the start of the example. There are four sampled rows under 50%, including a donor edge with no clear matches. This is the first place to review or trim.

**External comparison.** On a surviving candidate, project the destination turn along the same rays if each ray intersects it exactly once in range. The independent unrolling is a comparison surface from the same underlying scan. Its coordinates never enter the dynamic program. It influences export and was consulted during calibration. Its own author documents errors.

### Calibration history

* Five initial windows set the sampling density and coupling. A sixth more distant location was then examined. The source of all six targets was the [w047 discussion](https://github.com/ScrollPrize/villa/issues/3076). These are hand-targeted, not random samples.
* The initial splice at column 100 improved both CT measurements but still had 89 clear matches to turn 46. Testing quadratic weights from 0.001 to 0.05 and hard corridors at this one development site led to the 0.002 tether. It was the smallest tested weight to remove clear turn-46 matches at that site.
* Six neighbouring windows and 14 transverse controls followed. One transverse control at row 55, column 100 passed CT alone. Of 1,464 observations only 560 matched confidently, divided between turns 45 and 46. The reference veto was added after seeing this failure. The 14 controls therefore count as development evidence for the veto.
* The final gates were held fixed for 14 transfer windows. For each of w046 and w048, use the closest eligible grid vertex to the seven w047 centres at row 51 and columns 88, 92, 96, 100, 104, 108 and 112. Use the next grid as donor and reference turns numbered three, two and one below the guide number. All coordinates and membership are defined in [study.mjs](study.mjs). No projection or threshold was retuned for these transfers. No transfer was exported.

## Results

The CT columns below give percent weak at identical mapped positions within each scan. Turn columns count clear reference matches. The six fitted or interpolated alternatives to the input are computed by this software. The direct t45 projection uses the published turn from the independent unrolling.

| Path at w047-c100 | 113 keV | 77 keV | t44 | t45 | t46 | Unresolved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Published w047 | 32.55 | 33.94 | 651 | 681 | 0 | 132 |
| Linear edge offsets | 37.88 | 33.68 | 0 | 1,417 | 0 | 47 |
| Same edges, no tether | 12.88 | 22.81 | 546 | 848 | 0 | 70 |
| Splice without neighbours | 11.68 | 23.89 | 0 | 870 | 156 | 438 |
| Pilot splice | 4.84 | 20.30 | 0 | 783 | 89 | 592 |
| Same edges, tethered | 6.91 | 20.94 | 733 | 664 | 0 | 67 |
| **Splice, tethered** | **4.48** | **22.05** | **0** | **1,293** | **0** | **171** |
| Direct t45 projection | 29.74 | 19.95 | — | — | — | — |

The linear bridge is closest by match count but passes through a lot of weak material. The pilot and external projection both have better second-acquisition weak fractions than the final splice. A reported success means this particular path clears the published decision criteria. It does not imply dominance on every metric.

Across the original and proposed surfaces the longest weak run fell from 92.05 to 22.02 voxels. In the 77 keV scan, allowing the best sample within two steps along the primary projection direction lowers the original and proposed weak fractions to 15.66% and 0.50%. The centre-convention change alone gives 34.34% and 24.05% at exact positions. Neighbourhood maxima are optimistic and are only sensitivity checks.

### All sites, including rejected fits

Below are equally weighted means of percentages across fitted windows. A hypothetical splice on a rejected window remains in the table so the selection process is inspectable. Windows can overlap.

| Group | Tried | Fitted | Input 113 | Same-edge 113 | Splice 113 | Input 77 | Splice 77 | Exported |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Development | 5 | 5 | 37.57 | 10.75 | 8.86 | 39.48 | 24.55 | 1 |
| Further point | 1 | 1 | 51.27 | 8.13 | 11.23 | 42.08 | 18.59 | 0 |
| Neighbours | 6 | 6 | 30.22 | 4.12 | 7.84 | 35.17 | 25.08 | 0 |
| Transverse | 14 | 14 | 26.75 | 3.66 | 7.51 | 32.44 | 24.92 | 0 |
| Transfer | 14 | 11 | 18.12 | 4.39 | 7.08 | 30.56 | 30.28 | 0 |

Three w048 transfer windows failed the edge separation check before fitting. The same-edge fit averaged less weak signal in four of the five groups. Avoid applying the donor hypothesis indiscriminately. Inspect `reports.json` for the whole decision path, the independent comparison, probe distributions and phase sensitivity. The CSV records all seven common trajectories for each fitted site. The projected destination comparison is specific to a surviving patch and lives under `comparison` in the report.

## Integration limits

The TIFF subset is single-page, little-endian, grayscale, uncompressed or Deflate strips with float32 coordinates and an optional full-size uint8 validity mask. It rejects tiled layouts, predictors, other codecs and multi-channel masks. It expects nonnegative X and Y and positive Z. The Zarr reader supports cubic uncompressed C-order uint8 chunks in a v2 array with dot or slash separators. Unavailable chunks are unknown. The reference loader expects the grayscale masks of the pinned project. CT thresholds are specific to this material. Other scans need separate calibration. The patch is denser than its input and does not include UV welding, automatic infill of missing points, or a full scroll rebuild.

Source attribution, data restrictions and the AI disclosure are in [README.md](README.md).
