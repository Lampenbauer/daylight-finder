# Daylight Finder – Methodology

This document explains how Daylight Finder turns raw model output into the numbers, categories and
sentences shown in the app. The same content is available in English and German on the in-app
**Methodology** page. Every tunable value lives in
[`src/config/scoring.ts`](../src/config/scoring.ts).

Daylight Finder answers one question: **when will it be noticeably bright outside?** In winter the
difference between a gloomy day and a bright one is rarely “sun or no sun”. It is how much
diffuse light gets through the clouds. The app therefore compares solar radiation with what a
cloudless sky would deliver, instead of looking at cloud cover alone.

## 1. Three kinds of numbers

| Kind | Examples | Meaning |
|---|---|---|
| **Model output** | GHI, direct and diffuse radiation, cloud layers, visibility, sunshine duration | Delivered by Open-Meteo straight from the weather models. These are forecasts, not observations. |
| **Derived estimate** | Solar position, clear-sky irradiance, clear-sky index, daily irradiation | Physically based calculations made by the app. |
| **Calibrated estimate** | Chance of bright light | Fitted to archived forecasts and satellite data, see section 9. |
| **Heuristic** | Daylight Score, categories, agreement levels, window selection, summary sentences | Assessments defined by the app. They are documented, configurable and not standards. |

## 2. Data sources and requests

- **Forecasts.** The Open-Meteo forecast API (`api.open-meteo.com/v1/forecast`) and ensemble API
  (`ensemble-api.open-meteo.com/v1/ensemble`). The browser makes one request per model with
  `timeformat=unixtime`, `timezone=auto` and 10 forecast days.
- **Satellite data.** The radiation of the last hours that the DWD derives from satellite images, from
  Open-Meteo's satellite API (`satellite-api.open-meteo.com/v1/archive`, model
  `dwd_sis_europe_africa_v4`). It is requested every 15 minutes while the sun is up, in Europe, Africa
  and the Middle East only, and corrects the current hours, see section 8.
- **Initialisation times.** Open-Meteo model metadata (`/data/{model}/static/meta.json`).
- **Cloud and rain fields of the map.** Cloud cover and precipitation of ICON-D2 and IFS from
  Open-Meteo's public bucket (`openmeteo.s3.amazonaws.com/data_spatial/`, folders
  `dwd_icon_d2_native` and `ecmwf_ifs`), see section 13.
- **Geocoding.**
  - The Open-Meteo geocoder handles place names.
  - Photon (komoot) handles postcodes, addresses and reverse geocoding after a map click. Open-Meteo
    matches German postcodes poorly.
- **Domain filtering.** Regional models are requested only when the location lies inside their
  domain. ICON-D2, ICON-EU, AROME and ARPEGE Europe are skipped elsewhere, which saves quota.

Model identifiers were verified against the live APIs; see
[`src/config/models.ts`](../src/config/models.ts).

## 3. Variables and timing

| Variable | Open-Meteo name | Timing |
|---|---|---|
| Global horizontal irradiance (GHI) | `shortwave_radiation` | mean over the **preceding hour** |
| Direct / diffuse / DNI | `direct_radiation`, `diffuse_radiation`, `direct_normal_irradiance` | mean over the preceding hour |
| Sunshine duration | `sunshine_duration` | seconds of DNI > 120 W/m² in the preceding hour (WMO) |
| Cloud cover total / low / mid / high | `cloud_cover`, `cloud_cover_low/mid/high` | instantaneous |
| Visibility, temperature, humidity, dew point | … | instantaneous |
| Wind speed / direction (10 m) | `wind_speed_10m`, `wind_direction_10m` | instantaneous |
| Wind gusts (10 m) | `wind_gusts_10m` | maximum of the preceding hour |
| Precipitation probability / amount | `precipitation_probability`, `precipitation` | preceding hour |

Each hourly **slot** is the interval (t − 1 h, t], and the app labels it that way. A value
stamped 14:00 describes 13:00–14:00.

Instantaneous variables are the value at the end of the slot. The clear-sky reference is
averaged over the same interval (see section 4).

**Wind.** Wind is shown for information and does not affect the Daylight Score. Speeds and gusts use
the same consensus as the other variables. Directions are combined as unit vectors, so 350° and 10°
give 0°; if they largely cancel out, no direction is shown. The daily values are the highest hourly
speed and gust of the calendar day and the speed-weighted mean direction. Gusts come from only some
models, so they can rest on fewer families than the speed.

**Time zones and DST.** Open-Meteo's `timezone` mode ignores daylight-saving changes in its local
time strings. The app therefore always requests Unix timestamps and converts them with the
location's IANA time zone through `Intl`. Days are grouped by local calendar date, so days of
23 and 25 hours come out correctly. The tests cover Europe/Berlin on 2026-03-29 and
2026-10-25, and Pacific/Auckland.

**Missing data stays missing.** `null` is never replaced by 0. A model past its horizon drops
out, the number of contributing families (n) goes down, and the UI shows this.

## 4. Solar position and clear-sky irradiance

- **Solar position.** NOAA solar position algorithm (declination, equation of time, refraction).
- **Clear-sky model.** Ineichen–Perez (2002) for GHI, DNI and DHI. It uses:
  - the Kasten–Young (1989) relative air mass
  - the site elevation reported by Open-Meteo
  - a Linke turbidity *T<sub>L</sub>*, default **3.0** and adjustable in the settings
  - the Perez term `exp(0.01 · AM^1.8)` of the GHI formula, with the absolute air mass *AM* limited
    to **10**
- **Haurwitz.** Available as an alternative model.
- **Interval averaging.** The clear-sky value is averaged over each slot from 12 sub-samples, so
  forecast and potential cover the same time span.
- **Validation.** Tests check the solar position and clear-sky values against pvlib-python
  reference values (with `perez_enhancement=True`; Berlin at both solstices, the equator, and more),
  against Open-Meteo's top-of-atmosphere radiation and, for a low sun, against satellite-based
  values.

**Low sun.** pvlib leaves the Perez term out by default, because it grows without bounds towards the
horizon. Without it, however, the light of a low sun is clearly underestimated, and dull winter days
in the north look bright. With the limit of 10, which is reached at about 5° elevation, the
reference fits well. The table compares it with the clear-sky radiation that the DWD derives from
satellite data (from Open-Meteo's satellite API, 21 December 2025 to 20 December 2026), at 12 places
between Hamar in Norway and Cape Town. It shows the DWD value divided by that of the app: the
median of the places and, in brackets, their range.

| Mean sun elevation | without the Perez term | as used |
|---|---|---|
| 3–5° | 1.54 (1.17–1.85) | 1.00 (0.89–1.13) |
| 5–7° | 1.41 (1.27–1.59) | 0.98 (0.94–1.09) |
| 7–10° | 1.28 (1.22–1.37) | 0.98 (0.94–1.07) |
| 10–15° | 1.16 (0.99–1.20) | 0.99 (0.90–1.03) |
| above 15° | 1.01–1.06 | 0.99 |

A single *T<sub>L</sub>* is a climatological approximation. Real aerosol and water-vapour loads
vary, so the clear-sky reference, and with it the CSI, carries roughly ±10 % uncertainty.

## 5. Clear-sky index (CSI)

```
CSI = GHI / GHI_clear
```

- CSI is **undefined** (`null`) when the clear-sky GHI is below **20 W/m²** or the mean sun
  elevation is below **3°**. Near sunrise and sunset the ratio of two small numbers is meaningless.
- CSI is **not clipped**. Values above 1 happen with cloud enhancement, when sunlit cloud edges
  reflect extra light, and over snow, which throws light back to the sky. They are kept and flagged.

Typical values:
- thick low overcast: 0.2–0.45
- thin or broken cloud: 0.5–0.8
- clear sky: 0.9–1.1

## 6. Daylight Score (0–100, heuristic)

```
Score = 100 × ( 0.85 × g(CSI) + 0.15 × a(GHI) ) + fog adjustment
```

- **g(CSI)**, relative quality. A piecewise-linear curve:

  | CSI | 0 | 0.20 | 0.35 | 0.50 | 0.65 | 0.80 | 0.92 | 1.00 |
  |---|---|---|---|---|---|---|---|---|
  | g | 0 | 0.08 | 0.22 | 0.40 | 0.60 | 0.80 | 0.95 | 1.00 |

- **a(GHI)**, absolute intensity, logarithmic between 10 and 800 W/m²:
  `a = clamp(log(GHI/10) / log(800/10), 0, 1)`. A bright summer noon still ranks above a clear
  winter morning, but relative quality dominates. In winter a clear day should look excellent
  even though its absolute GHI is low.
- **Fog adjustment.** A bounded −10 points applies when visibility is below 1 km or a fog
  weather code (45/48) is reported while radiation still looks moderate. GHI already reflects
  thick fog, so the adjustment is small, to avoid counting the fog twice.

**Categories** (adjustable):

| Score | Category |
|---|---|
| 0–20 | very gloomy |
| 21–40 | overcast and dark |
| 41–60 | moderate daylight |
| 61–80 | bright daylight |
| 81–100 | excellent daylight |

Worked examples:
- Clear winter noon (CSI 1.0, GHI 180 W/m²): about 95, *excellent*.
- Winter low overcast (CSI 0.35, GHI 70 W/m²): about 25, *overcast and dark*.

**Daily score.** It uses the energy-weighted daily clear-sky index, ΣGHI / ΣGHI<sub>clear</sub>,
over all daylight slots. Dim twilight hours therefore weigh little.
It is shown in the table "Compare the days". The circle under each day arch shows the mean score of
the best window of that day instead, because its hours stand beside it. Without a window it shows the
daily score.

## 7. Separate indicators

These are kept apart from the score:

- **Absolute intensity**:
  - GHI (W/m²)
  - daily peak
  - daily irradiation in kWh/m², the sum of hourly means × 1 h
- **Relative quality**: CSI.
- **Direct sunshine**: sunshine duration, and the direct share of GHI.
  - Sunshine duration counts from only 120 W/m² of direct radiation (WMO). A full 60 minutes
    therefore does not mean a cloudless sky.
  - An hour with sunshine is called **"direct sunshine"** only if at least **70 %** of the clear-sky
    direct radiation (DNI) gets through. Below that it is **"sun and clouds"**. Without DNI data the
    limit is a total cloud cover of 50 %.
  - This only changes the wording. The score measures how much light arrives, wherever it comes
    from.
- **Bright diffuse daylight**: CSI ≥ 0.5 with a direct share below 30 %. This is the typical
  "bright but no sun" situation under thin cloud.
- **Model agreement**: see section 9.

Illuminance in lux is deliberately not shown. Converting irradiance to lux needs a luminous
efficacy that depends on the sky conditions, and the result would imply false precision.

## 8. Combining models

### Families

Models are grouped into **families** of related forecasting systems. Each family casts **one
vote** per hour.

| Family | Members (representative = first available that covers the hour) | Uncertainty input |
|---|---|---|
| DWD ICON | ICON-D2 → ICON-EU → ICON Global | ICON-EPS mean `_spread` |
| ECMWF IFS | IFS HRES 9 km | IFS ENS mean `_spread` |
| ECMWF AIFS | AIFS Single | AIFS ENS mean `_spread` |
| NOAA GFS | GFS seamless | GEFS mean `_spread` |
| Météo-France | AROME France → ARPEGE Europe → ARPEGE World | – |
| Google WeatherNext 3 | ensemble mean | P10–P90 (σ ≈ (P90 − P10) / 2.5631) |
| Google WeatherNext 2 | ensemble mean (**clouds only**: no radiation, clouds derived from humidity) | – |
| UK Met Office *(off by default)* | UKMO seamless | – |
| HARMONIE-AROME *(off by default)* | KNMI, DMI | – |
| Open-Meteo Best Match | reference line only, **excluded** from the consensus (it blends the models above) | – |

Ensemble members never add weight. A 51-member ensemble counts the same as a single
deterministic run, and its spread only feeds the uncertainty estimate.

### Consensus

For each hour and variable the app computes the following across the contributing family values:
- median and mean
- minimum and maximum
- interquartile range (from 4 families)
- n

The displayed value depends on the aggregation setting:
- *Auto* (default): the median when 3 or more families have data, otherwise the mean.
- *Mean*, *median*, *single model* and *custom selection* are also available.

The clear-sky index and the score are computed from the consensus GHI. Family CSIs are kept for
the agreement measure.

### Correction with satellite data

The satellite shows how much light really arrived in the last hour. If it was darker than forecast,
it mostly still is. Part of the deviation of the clear-sky index is therefore added to the consensus:

```
CSI = CSI_forecast + w × (CSI_measured − CSI_forecast of the measured hour)
```

| Age of the measurement | w | Mean error of the score | November to February |
|---|---|---|---|
| 1 hour | 0.7 | −23 % | −31 % |
| 2 hours | 0.45 | −8 % | −15 % |
| older | 0 | not used | not used |

The errors come from the data of section 9, with the newest forecast of every hour. The same satellite
served as the reference, so its own errors are not included.

- **What changes.** Only the current and the next hour, which are marked with a satellite symbol. A new
  measurement arrives some time after the full hour. Until then, the last one is two hours old and
  corrects the current hour only.
- **What stays.** The values of the models, the agreement, all later hours and the map. If a single
  model is chosen, nothing is corrected.
- **Sunshine.** If it is darker than forecast, direct radiation and sunshine duration fall in
  proportion. If it is brighter, the extra light counts as diffuse, because the measurement does not
  say whether the sun is out.
- **Chance of bright light.** The score of the window moves by as much as the correction.
- **Limits.** The corrected index lies between 0 and 1.1, or the forecast if that is higher. A measured
  index below 0.03 counts as missing: at the edge of its view the service returns zeros. For the same
  reason it is not used where the satellite sees the ground at more than 65° from the vertical, which
  leaves out northern Scandinavia and Iceland, for example.
- **Failures.** Without satellite data the plain forecast is shown.

## 9. Model agreement ("confidence")

Agreement is measured on the clear-sky index:

```
U = max( 1.4826 × MAD(family CSIs),  range(family CSIs) / 4,  mean normalised ensemble spread )
```

- The scaled median absolute deviation is robust to one outlier.
- The range term ensures that one strongly dissenting family still lowers agreement.
- Ensemble spreads (σ of GHI ÷ clear-sky GHI) add within-model uncertainty.

| U | Level |
|---|---|
| < 0.12 | high |
| < 0.25 | moderate |
| otherwise | low |

Adjustments:
- Beyond **120 h** lead time the level drops by one step.
- A single family can never reach *high*.
- With neither two families nor an ensemble spread, the level is *insufficient data*.

**This is model agreement, not a calibrated probability.** Models can agree and still be wrong
together. How likely bright light really is, the app says separately:

### Chance of bright light

The chance answers how often it really got bright when the forecast looked like this. "Bright" means a
mean score above 60, the upper limit of "moderate" in the settings. It is a logistic regression on:

- the mean score of the window, averaged over the model families that cover all of it
- the lead time, held constant from 7 days on
- the sun elevation, because forecasts are less reliable under a low sun

The weights come from [`scripts/fit-chance.mjs`](../scripts/fit-chance.mjs). It compares archived
forecasts of five model families (ICON, IFS, AIFS, GFS and ARPEGE; WeatherNext has no archive) with
the radiation that the DWD derived from satellite images afterwards. The data cover ten places from
Hamar to Madrid between 21 December 2025 and 27 December 2026, with some gaps in the first weeks.
Winter counts as much as the rest of the year. The table shows how often it got bright, for places
and weeks that were not used for the fit (best 2-hour window of a day, 0 to 7 days ahead):

| Forecast chance | 5 % | 15 % | 25 % | 35 % | 45 % | 55 % | 65 % | 75 % | 85 % | 95 % |
|---|---|---|---|---|---|---|---|---|---|---|
| all year | 8 % | 19 % | 27 % | 37 % | 47 % | 57 % | 62 % | 69 % | 82 % | 97 % |
| November to February | 7 % | 14 % | 22 % | 32 % | 43 % | 55 % | 63 % | 69 % | 84 % | 98 % |

The chance can be low although the score of the window is above 60. The score follows the median of the
models, while the chance uses their mean and so reacts to single models that are much darker. In the
archive this was right: where the median was above 60 and at least 8 points above the mean, the average
chance was 60 %, and it got bright in 59 % of the cases.

It is shown in steps of 5 %, between 5 and 95 %. Outside Europe it has not been checked.

## 10. Best daylight windows

- **Hourly resolution.** Data are hourly, so windows start and end on full hours and last 1, 2
  or 3 hours. A 30-minute option is shown as unavailable, because most models provide no
  sub-hourly radiation.
- **Sun height.** Only slots with a mean sun elevation of at least **5°** qualify.
- **Sustained.** Every hour must reach **70 %** of the window's mean utility, so one bright hour
  cannot carry a dull window.
- **Minimum intensity.** The user's minimum GHI, if set, must be met.
- **Utility by priority mode.** The base utility of an hour is
  0.5 × (GHI ÷ the day's peak GHI) + 0.5 × g(CSI). The modes then use:
  - *maximum daylight* (default): the base utility, mildly scaled by model agreement. Diffuse
    light counts fully.
  - *direct sunshine*: 0.7 × the sunshine fraction of the hour + 0.3 × g(CSI).
  - *bright diffuse*: 0.5 × g(CSI) + 0.5 × the diffuse irradiance relative to 60 % of the
    clear-sky GHI.
  - *low precipitation risk*: the base utility × (1 − precipitation probability).
  - *high agreement*: the base utility, strongly scaled by model agreement.
- **Results.** The best non-overlapping windows per day.

## 11. Cloud layers and fog

- **Optical thickness.** Low clouds (below about 2 km) are thick and dark. Mid-level clouds are
  moderately so. High clouds (cirrus) are often thin enough to let much light through.
- **No stacking.** Layer cover percentages overlap and must not be added, so the hourly
  timeline shows each layer as its own row.
- **Predominant layer.** Each day's predominant layer is ranked by cover × optical weight
  (low 1, mid 0.7, high 0.35). Fog wins when it occurs in a third of the daylight hours.
- **Daily cloud cover.** The mean total cover while it is light, weighted by the clear-sky GHI, so
  that the middle of the day counts most. It needs data for 75 % of these hours.
- **Clouds in the day arches.** The arches show a fixed cloud pattern that covers as much area as
  the forecast total cover. It is fitted to the light of every hour, so that the share is right for
  each of them and at every screen size; the shapes differ with the size. It shows the *share*, not
  the position or shape of real clouds. Cloud cover is the value at the end of an hour. Mid-level
  and high clouds are drawn thinner, with the same weights as above, and all clouds are as bright as
  the score.
- **Fog.** Inferred from visibility below 1 km or fog weather codes. Only GFS, ICON-EU, UKMO and
  KNMI provide visibility.

### Rain and snow

Precipitation is shown next to the light. It does not change the score or, by default, the windows.

- **Chance and amount.** The chance is the consensus of the models' precipitation probabilities, the
  amount the consensus of their hourly sums. Snow is included as melted water. Less than 0.1 mm per
  hour counts as dry. A high chance with a small amount is common: the models agree that it will be
  wet, but not on when or how much.
- **Amount of a day.** It covers sunrise to sunset, like the arches. Each model family is summed up
  first, and the consensus is taken of these sums. Models often expect the same shower at different
  hours, so the hourly medians can all be zero although every model expects rain. The amount of a
  day can therefore be larger than the sum of the bars. Only families that cover all daylight hours
  count.
- **Snow.** An hour counts as snow if its consensus weather code is snow (71–77, 85, 86). If that
  code is dry, the models that expect precipitation decide. A day counts as snowy if at least half
  of the water falls as snow.
- **Day arches.** Strokes stand for rain and dots for snow, denser and longer with more per hour on
  a logarithmic scale. They fill the whole clear-sky arch, because the light itself is flat on dull
  days.
- **Summary.** It names the highest chance of rain in the described window from 30 % on.

## 12. Summary text

The summary is assembled from fixed English and German sentence templates. Conditions that can
be checked on the data select them, for example:

- **"Thin high clouds"**: only when high cover ≥ 50 %, low and mid cover < 25 % and CSI ≥ 0.6.
- **"Low cloud / fog persists"**: only when consensus low cover ≥ 80 % and CSI < 0.4.
- **"Clouds keep passing in front of the sun"**: when "sun and clouds" is the most frequent kind
  of light. Hours with "direct sunshine" and "sun and clouds" count together against the others.
- **"The light is bright" under clouds**: only when the headline names a bright spell. Otherwise the
  text says that some light still comes through.
- **"Clears by HH:MM"**: only when low cover starts at 70 % or more and later falls below 50 % for
  the rest of the day. It is left out once that time has passed.
- **Chance of bright light**: that of the best window of the day the text describes, see section 9.
  It is left out while it is bright, and until all models have answered.

- **Headline**: if the current hour is bright, it says until when. Otherwise it depends on the chance
  of bright light within the chosen 4, 7 or 10 days:

  | Chance | Headline |
  |---|---|
  | from 75 % | It gets bright on that day, with the hours. |
  | 50–70 % | It will probably get bright on that day. |
  | 30–45 % | The best chance of light is on that day. |
  | up to 25 % | It will probably not get properly bright. |

  It names the first day with a chance of at least 50 %, else the day with the best chance. When it
  is not certain, the hours are in the text beside it. From 75 % on, it names the whole bright spell:
  an unbroken run of hours of one day with a score above 60, at least as long as the chosen window
  length.
- **"Best overall"**: names the best window if it differs from the one described, and only if its
  mean score is above 60.

No language model is involved, and the same data always produce the same text.

**Day arches.** The dotted line is the clear-sky GHI, the filled part the consensus GHI. Where the
forecast is above the clear-sky value (CSI above 1, see section 5), the dotted line is raised to the
forecast, so that it always is the upper limit. This only affects the drawing: scores, tables and
charts use the calculated value.

**Sky colour.** The sky behind the headline is an illustration of the score, not a photometric
simulation. It runs from slate grey (score 0) to blue (score 100). The horizon turns warmer with the
direct share of the radiation and a low sun, and hours without a score near sunrise or sunset are
shown as dusk.

## 13. Map overlay

- **Sampling.** The overlay samples 7 × 7 points (10 × 5 on wide maps) over the visible map area
  using one chosen model. The agreement layer instead uses GHI from IFS, GFS and ICON Global.
- **Interpolation.** Values are interpolated bilinearly onto a Web-Mercator-aligned canvas. The
  overlay is labelled *"interpolated from <n> sample points (<model>)"*.
- **Purpose.** It is a coarse orientation aid, not a high-resolution product. Small features
  such as fog in a single valley or coastal stratus will not be resolved.
- **Brightness layer (default).** It draws the Daylight Score as light and shade: a dark veil
  where the score is low, the bare map around a score of 45, and a warm glow where it is high.
  Night and twilight count as dark.
- **Cloud and rain fields in the brightness layer.** Where possible, clouds and rain are drawn where
  the DWD model ICON-D2 expects them, in front of the glow. Later and elsewhere they come from IFS
  (below).
  - *Data.* Total cloud cover at the end of the hour on the model's native grid (542 040 triangles
    of about 2 km). Each pixel is the mean of the cells around it, weighted by a Gaussian of 1.3 km.
    The positions of the cells come from the DWD
    ([`scripts/icon-d2-grid.py`](../scripts/icon-d2-grid.py)).
  - *Rain.* Sum of the hour, snow as melted water, in blue in front of the clouds. The scale is
    logarithmic from 0.1 to 10 mm per hour. The data were checked against the original DWD field.
  - *Run.* The latest run, which reaches up to 48 hours ahead (a new one starts every 3 hours).
    Hours before it come from the last run that started at least an hour earlier. They are forecasts
    too, not observations.
  - *Colour.* The more of the sky is covered, the more a cloud colour hides the glow. It is as
    bright as the score. Thin high clouds count like thick ones, because only the total cover is
    used.
  - *Limits.* This is a forecast, not a radar or satellite image. The model resolves cloud fields
    and rain areas, not single clouds and showers. They can turn out elsewhere or at another time,
    the more so the further ahead. The fields always come from ICON-D2 or IFS, also when another
    model is chosen for the brightness, and they do not affect the score.
- **Coarser fields from IFS.** Beyond the latest ICON-D2 run, where ICON-D2 covers less than three
  quarters of the map area, or if its data cannot be loaded, the same fields come from the ECMWF
  model IFS.
  - *Grid.* The native octahedral grid O1280 with 6 599 680 cells of about 9 km worldwide. The
    positions are computed. Each pixel is the mean of the cells around it, weighted by a Gaussian of
    5.8 km.
  - *Run.* The latest run. Those of 00 and 12 UTC reach 15 days ahead, those of 06 and 18 UTC 6
    days; later hours then come from the last long run.
  - *Steps.* Hourly up to 90 hours ahead, then every 3 and from 144 hours on every 6 hours. Clouds
    in between are blended linearly between the two steps. Rain is the sum of the step, spread
    evenly over its hours: short showers therefore look longer and weaker than they would be.
  - *Limits.* Days ahead, the fields show a possible weather pattern, not where a cloud will be at
    that hour. Areas higher than 30° of latitude get no fields, to save data.
- **Cloud layers.** Total, low, mid-level and high cloud show the same fields, each with the
  cover of its own layer. Where there are none, the interpolated cloud cover of IFS is shown. If
  another model is chosen, the layer shows only the interpolated clouds of that model.
- **Rain layer.** It shows the same rain fields without the light, with the same fallback and choice
  of model as the cloud layers.
- **Veil without cloud fields.** If the area is too large, the hour too far ahead or the data cannot
  be loaded, the glow just gets paler with the total cloud cover of the sample points, weighted by
  the opacity of the layers (section 11). This even veil says nothing about where the clouds are.
  Rain is left out then: about 50 sample points would give rain areas that do not exist. The note
  below the legend gives the source of the fields, or the reason why there are none.
- **Cost.** One overlay costs about 45 API calls. It loads by itself for the area around the
  selected location and is cached for an hour. After panning or zooming it reloads only on
  request. It is disabled when the remaining quota is low.

## 14. Building shadows

From zoom level 14 on, the map shows the shadows of buildings for the selected hour.

- **Direction and length.** They follow from the solar position of section 4, computed for the map
  centre: a point at height *h* casts its shadow *h* / tan(elevation) away, opposite the sun. The
  middle of the selected hour is used, or the current time for the running hour. Below 1° elevation
  the length is no longer increased and the shadow fades out; at night there is none.
- **Darkness.** Shaded ground receives only the diffuse light of the sky, so the ratio of shaded to
  sunlit ground is diffuse / GHI. The app takes the share of direct radiation in GHI from the
  consensus and converts it to display brightness: opacity = 1 − (1 − direct / GHI)^(1/2.2). Under
  overcast skies almost all light is diffuse and shadows disappear without a separate cloud rule.
  Below a direct share of 3 % none are drawn.
- **Hourly means.** With broken cloud, shadows in reality come and go; the map shows their mean.
- **Buildings.** Footprints and heights come from the OpenStreetMap data in the basemap tiles. Where
  no height is mapped, the tiles estimate it from the number of storeys or use a flat default.
- **Simplifications.** Level ground, sharp edges, no trees, and no shadows on roofs or walls.
- **Dark basemap.** Black shadows would not be visible there, so the sunlit ground is brightened
  too.
- **Distance.** The clouds are those of the selected location; more than 30 km away from it no
  shadows are shown.

## 15. Limitations

- The clear-sky reference uses one Linke turbidity, so CSI uncertainty is about ±10 %.
  It is larger for a sun below 5° and over snow.
- Fog and low stratus are poorly forecast by every model.
- Visibility comes from only some models.
- WeatherNext 2 has no radiation.
- Model agreement is not a probability. The chance of bright light is one, but it was calibrated in
  Europe only.
- Satellite data correct only the current and the next hour, and only in Europe, Africa and the Middle
  East.
- Data are hourly, so there is no sub-hourly timing.
- Open-Meteo's free tier is for non-commercial use and has daily request limits.

## References

- Ineichen, P. & Perez, R. (2002). A new airmass independent formulation for the Linke turbidity
  coefficient. *Solar Energy* 73(3), 151–157.
- Kasten, F. & Young, A. T. (1989). Revised optical air mass tables and approximation formula.
  *Applied Optics* 28(22), 4735–4738.
- Haurwitz, B. (1945). Insolation in relation to cloudiness and cloud density. *Journal of
  Meteorology* 2, 154–166.
- NOAA Global Monitoring Laboratory, Solar Calculation Details.
- WMO (2018). *Guide to Instruments and Methods of Observation*, Vol. I, ch. 8 (sunshine duration).
- Holmgren, W. F., Hansen, C. W. & Mikofski, M. A. (2018). pvlib python. *JOSS* 3(29), 884.
