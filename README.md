# Daylight Finder

**When will it be bright outside again?**

Daylight Finder compares the solar radiation forecast by several independent weather models with the
light a cloudless sky would give. From that it tells you which hours and days will actually be
bright, including the soft light under thin cloud that an ordinary weather app calls "overcast".

**[Open Daylight Finder](https://lampenbauer.github.io/daylight-finder/)** – free, without an
account, in English and German.

[![The forecast for Berlin: a headline says when it gets bright, and seven days stand side by side as arches of light](docs/screenshots/forecast.jpg)](docs/screenshots/forecast.jpg)

It runs entirely in the browser, with no backend and no API keys. The weather data come from
[Open-Meteo](https://open-meteo.com/), the map from [OpenFreeMap](https://openfreemap.org/).

## What you see

**The answer first.** One sentence says when it gets bright, or how long it stays bright. Below it,
4, 7 or 10 days share one horizon: the dotted arch is the light of a clear sky, the filled part is
the light that gets through, and clouds and rain cover as much of it as forecast. The page
starts with today, and its sky takes its colour from the selected hour.

**One hour everywhere.** Drag the sun along the arches, use the arrow keys or play the hours back.
Sky, map, timeline and charts follow.

**A map of light, clouds and rain.** It shows where it is brighter at that hour, with cloud and rain
fields on a grid of about 2 km in Central Europe and 9 km elsewhere. Zoomed in, buildings cast
shadows in their true direction and length.

[![The map around Berlin with bright areas in yellow, clouds in grey and rain in blue](docs/screenshots/map.jpg)](docs/screenshots/map.jpg)

**Every hour in detail.** Light received and lost to clouds, the Daylight Score from 0 to 100, cloud
layers, fog, rain, wind, temperature, and how far the models agree.

[![One day hour by hour, with the light balance of the selected hour](docs/screenshots/hours.jpg)](docs/screenshots/hours.jpg)

**At home on every screen.** Light and dark theme, installable as an app, and the last forecast is
available offline. It works with the keyboard, offers tables for the charts and respects reduced
motion.

<p align="center">
  <a href="docs/screenshots/dark.jpg"><img src="docs/screenshots/dark.jpg" width="73%" alt="The forecast in the dark theme"></a>
  <a href="docs/screenshots/phone.jpg"><img src="docs/screenshots/phone.jpg" width="21.7%" alt="The forecast on a phone"></a>
</p>

**Links that show the same view.** "Share" copies a link with the place, hour, models and map
position. Recipients see it in their own language and theme.

## How it works

The *clear-sky index* is the forecast radiation divided by the radiation of a cloudless sky at the
same place and time. The *Daylight Score* turns it into a number from 0 to 100, with a small share
for absolute brightness. Everything else, from the choice of the best window to the wording of the
summary, follows fixed and documented rules. No language model is involved.

[docs/METHODOLOGY.md](docs/METHODOLOGY.md) explains every step and its limits. All parameters are in
[`src/config/scoring.ts`](src/config/scoring.ts).

### Models

Models are grouped into **families**, and each family has one vote in the consensus. The member with
the highest resolution that covers the hour and the place speaks for its family.

| Family | Sources | Type | Radiation | Default |
|---|---|---|---|---|
| DWD ICON | ICON-D2 (2 km) → ICON-EU (7 km) → ICON Global (13 km); ICON-EPS mean for spread | physical | yes | on |
| ECMWF IFS | IFS HRES 9 km; IFS ENS mean for spread | physical | yes | on |
| NOAA GFS | GFS seamless; GEFS mean for spread | physical | yes | on |
| Google WeatherNext 3 | ensemble mean with P10–P90 | AI | yes | on |
| Météo-France | AROME France (2.5 km) → ARPEGE Europe → ARPEGE World | physical | yes | on |
| ECMWF AIFS | AIFS Single; AIFS ENS mean for spread | AI | yes | on |
| Google WeatherNext 2 | ensemble mean, 6-hourly | AI | no, clouds only | on |
| UK Met Office | UKMO seamless | physical | yes | off |
| HARMONIE-AROME | KNMI and DMI | physical | yes | off |
| Open-Meteo Best Match | blend, shown for reference and excluded from the consensus | blend | yes | on |

In Europe, Africa and the Middle East, the current and the next hour are also corrected with the light
that a satellite has just measured.

### Limitations

- The clear-sky reference assumes a typical haziness of the air, so the clear-sky index carries about
  ±10 % uncertainty.
- Fog and low stratus are hard to forecast for every model.
- "Agreement" says how close the models are to each other. It is not a probability. The chance of
  bright light is one: it was calibrated with a year of forecasts and satellite data, but only in
  Europe.
- Data are hourly, so there is no finer timing.
- Clouds and rain on the map are a forecast, not a radar or satellite image.

Forecasts can be wrong. Do not use Daylight Finder for safety-critical decisions.

## Getting started

You need npm and Node.js 22 (22.13 or newer) or 24 and later.

```bash
git clone https://github.com/Lampenbauer/daylight-finder.git
cd daylight-finder
npm install
npm run dev
```

Then open http://localhost:5173.

| Script | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Type check and production build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript only |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright). Run `npx playwright install chromium` once before. |

The tests use real Open-Meteo responses for Berlin, recorded on 29 December 2026, and never call the
live services. `node scripts/record-fixtures.mjs` records new ones; the expected values then have to
be updated. `node scripts/fit-chance.mjs` repeats the calibration of the chance of bright light.

### Project structure

```
src/
  config/      weather models and all scoring parameters
  api/         requests to Open-Meteo, satellite data, geocoding, map grids, cloud and rain fields
  domain/      pure logic: time zones, sun position, clear sky, consensus, score, windows, summary
  hooks/       forecast queries and environment
  state/       settings, places, selection, shareable link
  i18n/        English and German texts
  components/  sky, forecast, charts, map, layout, settings, pages
tests/         recorded weather and test helpers
e2e/           Playwright tests
scripts/       recording of test data, calibration of the chance, generator for the ICON-D2 grid
docs/          methodology and screenshots
```

### Configuration

| Environment variable | Purpose | Default |
|---|---|---|
| `BASE_PATH` | Path the app is served from | `/` |
| `VITE_OPEN_METEO_FORECAST_HOST` | Host of the forecast API | `https://api.open-meteo.com` |
| `VITE_OPEN_METEO_ENSEMBLE_HOST` | Host of the ensemble API | `https://ensemble-api.open-meteo.com` |
| `VITE_OPEN_METEO_SATELLITE_HOST` | Host of the satellite API | `https://satellite-api.open-meteo.com` |

### Hosting your own copy

The workflow [deploy.yml](.github/workflows/deploy.yml) tests every push to `main` and every pull
request, and publishes `main` to GitHub Pages. In a fork, set **Settings → Pages → Source** to
**GitHub Actions** once. Any other static host works as well, without rewrite rules. The addresses
for link previews in `index.html` have to be adapted.

Open-Meteo's free API is for **non-commercial use** and has request limits:

- A full forecast for a place in Germany costs about 25–30 calls and is cached for 30 minutes.
- The satellite data of the last hours are one small request every 15 minutes while the sun is up.
- The brightness overlay of the map costs about 45 calls and is cached for an hour.
- Cloud and rain fields come from Open-Meteo's
  [public storage](https://openmeteo.s3.amazonaws.com/index.html#data_spatial/) and do not count.

The app pauses and says so when a limit is reached. For commercial use you need an API key from
Open-Meteo, which has to be added to the requests in `src/api/`.

## Privacy

There is no account, no analytics and no cookie. Settings, favourites, recent places and the last
forecasts stay in your browser. The browser asks these services directly, and like every web server
they see your IP address:

| Service | Receives |
|---|---|
| [Open-Meteo](https://open-meteo.com/) | Coordinates of the chosen place and the map area, text of a place search. Its cloud and rain fields are stored at Amazon Web Services. |
| [OpenFreeMap](https://openfreemap.org/) | The map area you are looking at |
| [Photon](https://photon.komoot.io/) by komoot | Text of a place search with the approximate current place, coordinates of a point you click on the map or enter |
| GitHub Pages | The request for the website itself |

"Use my location" asks for permission first. The position then goes to Photon for the name of the
place and to Open-Meteo for the forecast. A shared link contains the chosen place, but in the part of
the address that browsers do not send to the server.

## Contributing

Bug reports, ideas and pull requests are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md). Please
report security problems [privately](SECURITY.md).

## Licence

The code is available under the [MIT License](LICENSE). Data and other material have their own terms:

- **Weather data:** [Open-Meteo.com](https://open-meteo.com/),
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), based on models of DWD, ECMWF, NOAA,
  Météo-France, Google DeepMind, UK Met Office, KNMI and DMI, and on satellite data of DWD. This includes the recorded responses in
  `tests/fixtures/`.
- **Cloud and rain fields:** Deutscher Wetterdienst (ICON-D2) and ECMWF (IFS), both CC BY 4.0, by way
  of Open-Meteo. The cell positions in `public/icon-d2-grid.bin` are derived from data of Deutscher
  Wetterdienst.
- **Map:** © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL),
  © [OpenMapTiles](https://openmaptiles.org/), tiles by [OpenFreeMap](https://openfreemap.org/).
- **Place search:** Open-Meteo with [GeoNames](https://www.geonames.org/) data (CC BY 4.0) and
  [Photon](https://photon.komoot.io/) with OpenStreetMap data.
- **Font:** [Geologica](https://github.com/monokromskriftforlag/geologisk),
  [SIL Open Font License 1.1](public/geologica-license.txt).

The build lists the licences of all bundled libraries in `licenses.md`.
