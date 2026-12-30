import { DEFAULT_SCORING } from '../../config/scoring';
import { PEREZ_MAX_AIRMASS } from '../../domain/clearSky';
import { useI18n } from '../../i18n';
import { useSettings } from '../../state/settings';

function CurveTable() {
  return (
    <div className="scroll-x" role="region" aria-label="g(CSI)" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th>CSI</th>
            {DEFAULT_SCORING.relativeCurve.map(([c]) => (
              <td key={c} className="tnum">
                {c.toFixed(2)}
              </td>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th>g(CSI)</th>
            {DEFAULT_SCORING.relativeCurve.map(([c, g]) => (
              <td key={c} className="tnum">
                {g.toFixed(2)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Legend3({ lang }: { lang: 'en' | 'de' }) {
  const rows =
    lang === 'de'
      ? [
          ['Modellausgabe', 'Werte, die Open-Meteo direkt aus den Wettermodellen liefert (Strahlung, Bewölkung, Sicht …). Es handelt sich um Prognosen, nicht um Beobachtungen.'],
          ['Abgeleitete Schätzung', 'Physikalisch begründete Berechnungen der App: Sonnenstand, Klarhimmelstrahlung, Klarhimmelindex, Tagessummen.'],
          ['Heuristik', 'Von der App festgelegte Bewertungen: Daylight Score, Kategorien, Übereinstimmungsstufen, Fenster-Auswahl, Textbausteine.'],
        ]
      : [
          ['Model output', 'Values delivered by Open-Meteo directly from the weather models (radiation, cloud cover, visibility …). These are forecasts, not observations.'],
          ['Derived estimate', 'Physically based calculations by the app: solar position, clear-sky irradiance, clear-sky index, daily totals.'],
          ['Heuristic', 'Assessments defined by the app: Daylight Score, categories, agreement levels, window selection, summary sentences.'],
        ];
  // A definition list stacks on phones, where a two-column table would overflow with long German words.
  return (
    <dl className="mt-3 grid max-w-[80ch] gap-x-6 border-t border-line sm:grid-cols-[max-content_1fr]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="pt-2.5 font-semibold text-ink sm:border-b sm:border-line sm:pb-2.5">{k}</dt>
          <dd className="border-b border-line pb-2.5 pt-1 text-ink-2 sm:pt-2.5">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function MethodologyEn({ bounds }: { bounds: number[] }) {
  return (
    <>
      <p>
        Daylight Finder answers one question: <strong>when will it be noticeably bright outside?</strong> In winter, the
        difference between a dark, overcast day and a bright one is often not “sun or no sun” but how much diffuse light
        makes it through the clouds. The app therefore looks at solar radiation relative to what a cloudless sky would
        deliver, rather than at cloud cover alone.
      </p>
      <h2>Three kinds of numbers</h2>
      <Legend3 lang="en" />

      <h2>Data sources</h2>
      <p>
        All forecasts come from the free <a href="https://open-meteo.com/">Open-Meteo</a> APIs (forecast API and
        ensemble API), requested directly from your browser, one request per model. Model initialisation times are read
        from Open-Meteo’s model metadata. In Europe, Africa and the Middle East, the radiation that the DWD derives from
        satellite images is added every 15 minutes while the sun is up. Locations are found with the Open-Meteo geocoder (place names) and{' '}
        <a href="https://photon.komoot.io/">Photon</a> (postcodes, addresses, map clicks).
      </p>

      <h2>Variables and timing</h2>
      <ul>
        <li>
          <strong>Radiation</strong> (global horizontal irradiance GHI, direct, diffuse, DNI) is the <em>mean over the
          preceding hour</em>. A value stamped 14:00 describes 13:00–14:00, and the app labels it that way.
        </li>
        <li>
          <strong>Sunshine duration</strong> is the number of seconds in the preceding hour with direct normal irradiance
          above 120 W/m² (the WMO definition).
        </li>
        <li>
          <strong>Cloud cover, visibility, temperature, humidity</strong> are instantaneous values at the time stamp.
          Precipitation probability refers to the preceding hour.
        </li>
        <li>
          <strong>Wind</strong> is the speed and direction 10 m above ground at the time stamp; gusts are the maximum of the
          preceding hour and come from only some models. Directions are combined as vectors, so 350° and 10° give north.
          Trees and buildings can make the wind at your spot quite different. Wind does not affect the Daylight Score.
        </li>
        <li>
          All times are requested as Unix timestamps and converted with the location’s IANA time zone, so days with
          daylight-saving changes (23 or 25 hours) are handled correctly.
        </li>
        <li>Missing values stay missing. They are never treated as zero; a model past its horizon simply drops out.</li>
      </ul>

      <h2>Clear-sky model and clear-sky index</h2>
      <p>
        The sun position is computed with the NOAA solar position algorithm. The clear-sky irradiance uses the
        Ineichen–Perez model (2002) with the Kasten–Young air mass, the site elevation reported by the API and a Linke
        turbidity of {DEFAULT_SCORING.clearSky.linkeTurbidity.toFixed(1)} (adjustable in the settings). It is averaged
        over the same preceding hour as the forecast (12 sub-samples), so forecast and potential are comparable. The
        implementation is tested against pvlib. For a low sun, the formula’s Perez term is included up to an air mass of{' '}
        {PEREZ_MAX_AIRMASS}; this was checked against clear-sky values that the DWD derives from satellite data.
      </p>
      <p>
        The <strong>clear-sky index</strong> is CSI = GHI / GHI<sub>clear</sub>. It is not clipped: values above 1 occur
        with cloud enhancement (bright cloud edges reflecting additional light) and over snow. In the day arches, the dotted
        line is then raised to the forecast light, so that it always is the upper limit. CSI is undefined when the clear-sky
        irradiance is below {DEFAULT_SCORING.csiMinClearSkyGhi} W/m² or the sun is lower than{' '}
        {DEFAULT_SCORING.csiMinElevation}° – near sunrise and sunset the ratio of two small numbers is meaningless.
      </p>

      <h2>Combining models</h2>
      <p>
        Models are grouped into <strong>families</strong> of related forecasting systems (e.g. ICON-D2, ICON-EU and ICON
        Global form the DWD ICON family). For every hour, each family contributes exactly one value: from its
        highest-resolution member that covers that hour. Ensemble means and their 30–64 members never add weight; they
        only feed the uncertainty estimate. Open-Meteo’s “Best Match” is itself a blend of these models and is shown for
        reference only.
      </p>
      <p>
        The consensus across families is the <strong>median</strong> when at least three families have data and the
        mean otherwise (configurable: mean, median, a single model or a selected set). Minimum, maximum, interquartile
        range (from four families) and the number of contributing families are kept for every value.
      </p>
      <p>
        <strong>Satellite data</strong> correct the current and the next hour, which then carry a satellite symbol. If the
        last hour was darker or brighter than forecast, {DEFAULT_SCORING.nowcastWeights[0]! * 100} % of the difference is
        carried over after one hour and {DEFAULT_SCORING.nowcastWeights[1]! * 100} % after two. Over the past year this
        would have reduced the error of the current hour by about a quarter. The values of the models, later hours and the map stay as
        they are. Without satellite data the plain forecast is shown.
      </p>

      <h2>Daylight Score (0–100)</h2>
      <p>
        <code>Score = 100 × (0.85 × g(CSI) + 0.15 × a(GHI))</code>
      </p>
      <ul>
        <li>
          <strong>g(CSI)</strong> – relative quality: a piecewise-linear curve that rewards the share of the clear-sky
          potential reaching the ground. Thick low overcast typically gives CSI 0.2–0.45, thin or broken cloud 0.5–0.8,
          clear sky 0.9–1.1.
        </li>
        <li>
          <strong>a(GHI)</strong> – absolute intensity on a logarithmic scale between 10 and 800 W/m², so that a bright
          summer noon still ranks above a clear winter morning.
        </li>
        <li>
          A bounded fog adjustment of {DEFAULT_SCORING.fogPenalty} points applies when visibility is below{' '}
          {DEFAULT_SCORING.fogVisibility} m (or fog is reported) while the radiation still looks moderate.
        </li>
      </ul>
      <CurveTable />
      <p>
        Daily scores use the energy-weighted daily CSI (ΣGHI / ΣGHI<sub>clear</sub>), so dim twilight hours carry little
        weight. They are shown in the table “Compare the days”. The circle under each day arch shows the score of the best
        window of that day instead. Categories (heuristic, adjustable): 0–{bounds[0]} very gloomy, {bounds[0]! + 1}–{bounds[1]} overcast and
        dark, {bounds[1]! + 1}–{bounds[2]} moderate daylight, {bounds[2]! + 1}–{bounds[3]} bright daylight,{' '}
        {bounds[3]! + 1}–100 excellent daylight.
      </p>

      <h2>Separate indicators</h2>
      <ul>
        <li>
          <strong>Absolute intensity</strong>: GHI in W/m², daily peak and daily irradiation in kWh/m² (sum of hourly
          means × 1 h).
        </li>
        <li>
          <strong>Relative quality</strong>: clear-sky index.
        </li>
        <li>
          <strong>Direct sunshine</strong>: sunshine duration and direct share of GHI. Sunshine duration already counts
          from {DEFAULT_SCORING.sunshineDniThreshold} W/m² of direct radiation, so a full hour does not mean a cloudless
          sky. Below {DEFAULT_SCORING.sunnyMinSunShare * 100} % of the clear-sky direct radiation the app says “sun and
          clouds”. The score is not affected.
        </li>
        <li>
          <strong>Bright diffuse light</strong>: CSI ≥ {DEFAULT_SCORING.diffuseMinCsi} with a direct share below{' '}
          {DEFAULT_SCORING.diffuseMaxDirectFraction * 100} % – the typical “bright but no sun” situation under thin cloud.
        </li>
      </ul>

      <h2>Model agreement (“confidence”)</h2>
      <p>
        Agreement is measured on the clear-sky index across families:{' '}
        <code>U = max(1.4826 × MAD, range / 4, mean normalised ensemble spread)</code>. The median absolute deviation is
        robust to one outlier, the range term ensures that one strongly dissenting model still lowers agreement, and the
        ensemble spread (σ of GHI divided by clear-sky GHI; for WeatherNext 3 derived from P10–P90) adds within-model
        uncertainty. High agreement: U &lt; {DEFAULT_SCORING.confidenceHigh}; moderate: U &lt;{' '}
        {DEFAULT_SCORING.confidenceModerate}; otherwise low. Beyond {DEFAULT_SCORING.confidenceLeadHours} hours lead time
        the level drops by one step, and a single family can never reach “high”.
      </p>
      <p>
        <strong>This is model agreement, not a calibrated probability.</strong> Models can agree and still be wrong
        together.
      </p>

      <h2>Chance of bright light</h2>
      <p>
        The chance says how often it really got bright when the forecast looked like this. “Bright” means a mean Daylight
        Score above {DEFAULT_SCORING.categories[2]}. It depends on the scores of all model families, the lead time and the
        height of the sun. For this, a year of archived forecasts for ten places in Europe was compared with the radiation
        that the German Weather Service (DWD) derived from satellite images afterwards. For places and weeks that were not
        used for the calibration, the chance was off by 6 percentage points at most. It is shown in steps of 5 %. Outside
        Europe it has not been checked.
      </p>
      <p>
        The headline follows the chance: from {DEFAULT_SCORING.chanceBright} % on “it gets bright”, from{' '}
        {DEFAULT_SCORING.chanceLikely} % “it will probably get bright”, and from {DEFAULT_SCORING.chancePossible} % it
        names the day with the best chance.
      </p>

      <h2>Best daylight windows</h2>
      <p>
        Data are hourly, so windows start and end on full hours and last 1, 2 or 3 hours (30-minute windows would need
        sub-hourly radiation, which is not available for most models). Only hours with a mean sun elevation of at least{' '}
        {DEFAULT_SCORING.windowMinElevation}° qualify. Every hour of a window must reach{' '}
        {DEFAULT_SCORING.windowSustainRatio * 100} % of the window’s mean utility, so a single bright hour cannot carry a
        dull window. Utility depends on the chosen priority: maximum daylight (relative and absolute, diffuse light
        included), direct sunshine, bright diffuse light, low precipitation risk or high model agreement.
      </p>

      <h2>Cloud layers and fog</h2>
      <p>
        Low clouds (below ~2 km) are thick and dark, mid-level clouds moderately so, and high clouds (cirrus) are often
        thin enough to let much diffuse light through. Layers are therefore shown separately – their cover percentages
        overlap and must not be added. The summary only mentions thin high cloud when high cover is ≥ 50 % while low and
        mid cover are below 25 % and the CSI is at least 0.6; it only reports persistent low cloud or fog when low cover
        is ≥ 80 % and CSI below 0.4. Fog is inferred from visibility below 1 km or fog weather codes; visibility is only
        provided by some models.
      </p>
      <p>
        The clouds drawn in the day arches are a fixed pattern that covers as much area as the forecast cloud cover. They
        show the share of the sky that is covered, not real clouds. Thin high clouds are drawn more transparent.
      </p>
      <p>
        The brightness map draws the cloud fields where the DWD model ICON-D2 expects them, on its grid of about 2 km. They
        reach up to 48 hours ahead and cover Central Europe. The model resolves cloud fields, not single clouds: fields and
        gaps can turn out elsewhere or at another time. Thin high clouds look like thick ones here. The clouds on the
        map do not affect the score. The map layers for total, low, mid-level and high cloud show the same fields, unless
        another model is chosen.
      </p>
      <p>
        For later hours and other areas the fields come from the European model IFS, worldwide and up to 15 days ahead, but
        on a coarser grid of about 9 km. It gives hourly values for about four days, then one every 3 and later every
        6 hours; clouds in between are blended. Days ahead, the fields show a possible weather pattern, not where a cloud
        will be at that hour. Without any fields the yellow only gets paler with more clouds, which says nothing about where
        they are.
      </p>

      <h2>Rain and snow</h2>
      <p>
        Rain is shown next to the light and does not affect the score. The chance is the consensus of the models’
        precipitation probabilities, the amount that of their hourly sums; snow counts as melted water, and less than
        0.1 mm per hour as dry. The amount of a day covers sunrise to sunset. For it, each model is summed up first,
        because models often expect the same shower at different hours. It can therefore be larger than the sum of the
        hourly bars. The summary names the chance of rain from {DEFAULT_SCORING.rainMentionProb} % on.
      </p>
      <p>
        On the map, rain areas come from the same forecasts as the clouds: ICON-D2, and IFS for later hours and other
        areas. They are a forecast, not a radar image: showers can fall elsewhere or at another time. Where IFS only gives
        sums over 3 or 6 hours, they are spread evenly, so short showers look longer and weaker. Without any fields the
        brightness map leaves rain out, and the rain layer shows rough amounts from a few sample points.
      </p>

      <h2>Summary text</h2>
      <p>
        The summary is assembled from fixed sentence templates selected by checkable conditions on the data above. No
        language model is involved, and the same data always produce the same text.
      </p>

      <h2>Limitations</h2>
      <ul>
        <li>
          The clear-sky reference uses a single Linke turbidity rather than a measured aerosol climatology, so CSI
          carries roughly ±10 % uncertainty.
        </li>
        <li>Fog and low stratus are notoriously hard to forecast for every model.</li>
        <li>WeatherNext 2 provides no radiation; its cloud cover is derived from humidity.</li>
        <li>The map overlay is a coarse interpolation of a few sample points of one model; only the cloud and rain fields are finer.</li>
        <li>
          Building shadows use the true sun position and are as dark as the share of direct radiation in the hourly mean.
          Building heights come from OpenStreetMap and are partly estimated; terrain and trees are ignored.
        </li>
        <li>Illuminance in lux is not shown to avoid false precision.</li>
        <li>Open-Meteo’s free tier is for non-commercial use and has daily request limits.</li>
      </ul>

      <h2>Privacy</h2>
      <p>
        There is no account, no analytics and no cookie. Settings, favourites, recent places and the last forecasts stay in
        your browser. To show a forecast, the browser asks the services below directly. Like every web server, they see
        your IP address.
      </p>
      <ul>
        <li>
          <strong>Open-Meteo</strong> receives the coordinates of the chosen place and of the map area, and the text of a
          place search. The cloud and rain fields come from its public storage at Amazon Web Services.
        </li>
        <li>
          <strong>OpenFreeMap</strong> delivers the map and so learns which area you are looking at.
        </li>
        <li>
          <strong>Photon</strong> (komoot) receives the text of a place search with the approximate current place, and the
          coordinates of a point you click on the map or enter.
        </li>
        <li>
          <strong>“Use my location”</strong> asks for your permission first. The position then goes to Photon for the name of
          the place and to Open-Meteo for the forecast.
        </li>
        <li>
          <strong>GitHub Pages</strong> hosts this website. A shared link contains the chosen place, but in the part of the
          address that browsers do not send to the server.
        </li>
      </ul>

      <h2>Attribution</h2>
      <p>
        Weather data by <a href="https://open-meteo.com/">Open-Meteo.com</a> (CC BY 4.0), based on models of DWD, ECMWF,
        NOAA, Météo-France, Google DeepMind, UK Met Office, KNMI and DMI, and on satellite data of the DWD. Clouds and rain of
        the map: ICON-D2 by <a href="https://www.dwd.de/">Deutscher Wetterdienst</a> and IFS by{' '}
        <a href="https://www.ecmwf.int/">ECMWF</a> (both CC BY 4.0). Map data ©{' '}
        <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, tiles by{' '}
        <a href="https://openfreemap.org/">OpenFreeMap</a>. Geocoding by Open-Meteo (GeoNames) and Photon (komoot).
      </p>
    </>
  );
}

function MethodologyDe({ bounds }: { bounds: number[] }) {
  return (
    <>
      <p>
        Daylight Finder beantwortet eine Frage: <strong>Wann wird es draußen spürbar hell?</strong> Im Winter liegt der
        Unterschied zwischen einem dunklen, trüben Tag und einem hellen oft nicht bei „Sonne oder keine Sonne“, sondern
        darin, wie viel diffuses Licht durch die Wolken dringt. Die App betrachtet deshalb die Solarstrahlung im
        Verhältnis zu dem, was ein wolkenloser Himmel liefern würde – nicht nur den Bedeckungsgrad.
      </p>
      <h2>Drei Arten von Zahlen</h2>
      <Legend3 lang="de" />

      <h2>Datenquellen</h2>
      <p>
        Alle Prognosen stammen aus den kostenlosen <a href="https://open-meteo.com/">Open-Meteo</a>-APIs
        (Forecast- und Ensemble-API) und werden direkt aus dem Browser abgefragt, eine Anfrage je Modell. Die
        Initialisierungszeiten stammen aus den Modell-Metadaten von Open-Meteo. In Europa, Afrika und dem Nahen Osten kommt
        bei Tageslicht alle 15 Minuten die Strahlung hinzu, die der DWD aus Satellitenbildern ableitet. Orte werden über den Open-Meteo-Geocoder
        (Ortsnamen) und <a href="https://photon.komoot.io/">Photon</a> (Postleitzahlen, Adressen, Kartenklicks) gefunden.
      </p>

      <h2>Größen und Zeitbezug</h2>
      <ul>
        <li>
          <strong>Strahlung</strong> (Globalstrahlung GHI, direkt, diffus, DNI) ist der <em>Mittelwert der vorangegangenen
          Stunde</em>. Ein Wert mit Zeitstempel 14:00 beschreibt 13:00–14:00 und wird so beschriftet.
        </li>
        <li>
          <strong>Sonnenscheindauer</strong> ist die Anzahl Sekunden der vorangegangenen Stunde mit einer direkten
          Normalstrahlung über 120 W/m² (WMO-Definition).
        </li>
        <li>
          <strong>Bewölkung, Sichtweite, Temperatur, Feuchte</strong> sind Momentanwerte zum Zeitstempel. Die
          Niederschlagswahrscheinlichkeit bezieht sich auf die vorangegangene Stunde.
        </li>
        <li>
          <strong>Wind</strong> ist Geschwindigkeit und Richtung in 10 m Höhe zum Zeitstempel. Böen sind das Maximum der
          vorangegangenen Stunde und kommen nur von einem Teil der Modelle. Richtungen werden als Vektoren gemittelt, 350°
          und 10° ergeben also Nord. Bäume und Gebäude können den Wind vor Ort deutlich verändern. Der Wind fließt nicht in
          den Daylight Score ein.
        </li>
        <li>
          Zeiten werden als Unix-Zeitstempel abgefragt und mit der IANA-Zeitzone des Ortes umgerechnet; Tage mit
          Zeitumstellung (23 oder 25 Stunden) werden korrekt behandelt.
        </li>
        <li>Fehlende Werte bleiben fehlend und werden nie als Null gewertet; ein Modell jenseits seiner Reichweite fällt weg.</li>
      </ul>

      <h2>Klarhimmelmodell und Klarhimmelindex</h2>
      <p>
        Der Sonnenstand wird mit dem NOAA-Algorithmus berechnet. Die Klarhimmelstrahlung folgt dem Ineichen-Perez-Modell
        (2002) mit Kasten-Young-Luftmasse, der von der API gemeldeten Geländehöhe und einer Linke-Trübung von{' '}
        {DEFAULT_SCORING.clearSky.linkeTurbidity.toFixed(1).replace('.', ',')} (in den Einstellungen änderbar). Sie wird
        über dieselbe vorangegangene Stunde gemittelt wie die Prognose (12 Stützstellen). Die Umsetzung ist gegen pvlib
        getestet. Für tief stehende Sonne ist der Perez-Term der Formel bis zu einer Luftmasse von {PEREZ_MAX_AIRMASS}{' '}
        enthalten; geprüft wurde das an Klarhimmelwerten, die der DWD aus Satellitendaten ableitet.
      </p>
      <p>
        Der <strong>Klarhimmelindex</strong> ist CSI = GHI / GHI<sub>klar</sub>. Er wird nicht begrenzt: Werte über 1
        entstehen durch helle Wolkenränder und über Schnee. In den Tagesbögen wird die gestrichelte Linie dann auf das
        vorhergesagte Licht angehoben, damit sie immer die Obergrenze zeigt. Unterhalb von {DEFAULT_SCORING.csiMinClearSkyGhi} W/m² Klarhimmelstrahlung
        oder {DEFAULT_SCORING.csiMinElevation}° Sonnenhöhe ist der CSI undefiniert – das Verhältnis zweier sehr kleiner
        Zahlen wäre bedeutungslos.
      </p>

      <h2>Kombination der Modelle</h2>
      <p>
        Modelle werden zu <strong>Familien</strong> verwandter Vorhersagesysteme zusammengefasst (z. B. bilden ICON-D2,
        ICON-EU und ICON Global die DWD-ICON-Familie). Für jede Stunde liefert jede Familie genau einen Wert – vom
        höchstaufgelösten Mitglied, das diese Stunde abdeckt. Ensemble-Mittel und ihre 30–64 Mitglieder erhalten kein
        zusätzliches Gewicht; sie fließen nur in die Unsicherheit ein. Open-Meteos „Best Match“ ist selbst eine
        Kombination dieser Modelle und wird nur als Referenz gezeigt.
      </p>
      <p>
        Der Konsens über die Familien ist der <strong>Median</strong>, wenn mindestens drei Familien Daten liefern,
        sonst der Mittelwert (einstellbar: Mittelwert, Median, Einzelmodell oder Auswahl). Minimum, Maximum,
        Interquartilsabstand (ab vier Familien) und die Anzahl beteiligter Familien werden zu jedem Wert geführt.
      </p>
      <p>
        <strong>Satellitendaten</strong> korrigieren die laufende und die nächste Stunde, die dann ein Satellitensymbol
        tragen. War die letzte Stunde dunkler oder heller als vorhergesagt, werden nach einer Stunde{' '}
        {DEFAULT_SCORING.nowcastWeights[0]! * 100} % des Unterschieds übernommen und nach zwei Stunden{' '}
        {DEFAULT_SCORING.nowcastWeights[1]! * 100} %. Im vergangenen Jahr hätte das den Fehler für die laufende Stunde um
        etwa ein Viertel verringert. Die Werte der Modelle, spätere Stunden und die Karte bleiben unverändert. Ohne
        Satellitendaten steht dort die reine Vorhersage.
      </p>

      <h2>Daylight Score (0–100)</h2>
      <p>
        <code>Score = 100 × (0,85 × g(CSI) + 0,15 × a(GHI))</code>
      </p>
      <ul>
        <li>
          <strong>g(CSI)</strong> – relative Qualität: eine stückweise lineare Kurve, die den Anteil des
          Klarhimmel-Potenzials am Boden bewertet. Dicke tiefe Bewölkung ergibt meist CSI 0,2–0,45, dünne oder
          aufgelockerte Bewölkung 0,5–0,8, klarer Himmel 0,9–1,1.
        </li>
        <li>
          <strong>a(GHI)</strong> – absolute Intensität, logarithmisch zwischen 10 und 800 W/m², damit ein heller
          Sommermittag vor einem klaren Wintermorgen liegt.
        </li>
        <li>
          Eine begrenzte Nebelkorrektur von {DEFAULT_SCORING.fogPenalty} Punkten gilt bei Sichtweiten unter{' '}
          {DEFAULT_SCORING.fogVisibility} m (oder gemeldetem Nebel), solange die Strahlung noch mäßig wirkt.
        </li>
      </ul>
      <CurveTable />
      <p>
        Tageswerte nutzen den energiegewichteten Tages-CSI (ΣGHI / ΣGHI<sub>klar</sub>), sodass dämmrige Stunden kaum
        zählen. Sie stehen in der Tabelle „Tage im Vergleich“. Der Kreis unter jedem Tagesbogen zeigt dagegen die
        Punktzahl des besten Fensters an diesem Tag. Kategorien (Heuristik, einstellbar): 0–{bounds[0]} sehr trüb,{' '}
        {bounds[0]! + 1}–{bounds[1]} bedeckt und dunkel, {bounds[1]! + 1}–{bounds[2]} mäßiges
        Tageslicht, {bounds[2]! + 1}–{bounds[3]} helles Tageslicht, {bounds[3]! + 1}–100 ausgezeichnetes Tageslicht.
      </p>

      <h2>Getrennte Kennzahlen</h2>
      <ul>
        <li>
          <strong>Absolute Intensität</strong>: GHI in W/m², Tagesmaximum und Tagessumme in kWh/m².
        </li>
        <li>
          <strong>Relative Qualität</strong>: Klarhimmelindex.
        </li>
        <li>
          <strong>Direkte Sonne</strong>: Sonnenscheindauer und Direktanteil. Die Sonnenscheindauer zählt schon ab{' '}
          {DEFAULT_SCORING.sunshineDniThreshold} W/m² Direktstrahlung; eine volle Stunde bedeutet also keinen wolkenlosen
          Himmel. Unter {DEFAULT_SCORING.sunnyMinSunShare * 100} % der Direktstrahlung bei klarem Himmel heißt es „Sonne
          und Wolken“. Der Score ändert sich dadurch nicht.
        </li>
        <li>
          <strong>Helles diffuses Licht</strong>: CSI ≥ {String(DEFAULT_SCORING.diffuseMinCsi).replace('.', ',')} bei einem
          Direktanteil unter {DEFAULT_SCORING.diffuseMaxDirectFraction * 100} % – die typische Lage „hell, aber ohne Sonne“
          unter dünner Bewölkung.
        </li>
      </ul>

      <h2>Modellübereinstimmung („Konfidenz“)</h2>
      <p>
        Die Übereinstimmung wird am Klarhimmelindex über die Familien gemessen:{' '}
        <code>U = max(1,4826 × MAD, Spannweite / 4, mittlere normierte Ensemble-Streuung)</code>. Hoch: U &lt;{' '}
        {String(DEFAULT_SCORING.confidenceHigh).replace('.', ',')}; mittel: U &lt;{' '}
        {String(DEFAULT_SCORING.confidenceModerate).replace('.', ',')}; sonst gering. Ab{' '}
        {DEFAULT_SCORING.confidenceLeadHours} Stunden Vorlaufzeit sinkt die Stufe um eins; eine einzelne Familie
        erreicht nie „hoch“.
      </p>
      <p>
        <strong>Das ist Modellübereinstimmung, keine kalibrierte Wahrscheinlichkeit.</strong> Modelle können sich einig sein
        und trotzdem gemeinsam danebenliegen.
      </p>

      <h2>Chance auf helles Licht</h2>
      <p>
        Die Chance sagt, wie oft es bei einer solchen Vorhersage tatsächlich hell wurde. „Hell“ heißt: im Mittel mehr als{' '}
        {DEFAULT_SCORING.categories[2]} Punkte. Sie hängt von den Punktzahlen aller Modellfamilien, der Vorlaufzeit und der
        Sonnenhöhe ab. Dafür wurden archivierte Vorhersagen eines Jahres für zehn Orte in Europa mit der Strahlung
        verglichen, die der Deutsche Wetterdienst danach aus Satellitenbildern abgeleitet hat. An Orten und in Wochen, die
        nicht zur Eichung dienten, lag die Chance höchstens 6 Prozentpunkte daneben. Sie wird in Schritten von 5 % gezeigt.
        Außerhalb Europas ist sie nicht geprüft.
      </p>
      <p>
        Danach richtet sich die Überschrift: Ab {DEFAULT_SCORING.chanceBright} % „wird es hell“, ab{' '}
        {DEFAULT_SCORING.chanceLikely} % „wird es wahrscheinlich hell“, und ab {DEFAULT_SCORING.chancePossible} % nennt sie
        den Tag mit der besten Chance.
      </p>

      <h2>Beste Tageslichtfenster</h2>
      <p>
        Die Daten sind stündlich, daher beginnen und enden Fenster zur vollen Stunde und dauern 1, 2 oder 3 Stunden.
        Nur Stunden mit einer mittleren Sonnenhöhe von mindestens {DEFAULT_SCORING.windowMinElevation}° zählen. Jede
        Stunde eines Fensters muss {DEFAULT_SCORING.windowSustainRatio * 100} % des mittleren Nutzens erreichen, damit
        eine einzelne helle Stunde kein trübes Fenster trägt. Der Nutzen hängt von der gewählten Priorität ab.
      </p>

      <h2>Wolkenschichten und Nebel</h2>
      <p>
        Tiefe Wolken sind dick und dunkel, mittelhohe mäßig, hohe Wolken (Zirren) oft so dünn, dass viel diffuses Licht
        durchkommt. Die Schichten werden daher getrennt dargestellt – ihre Bedeckungsgrade überlappen und dürfen nicht
        addiert werden. „Dünne hohe Wolken“ erscheinen nur bei hoher Bedeckung ≥ 50 %, tiefer und mittlerer unter 25 % und
        CSI ≥ 0,6; „anhaltende tiefe Bewölkung oder Nebel“ nur bei tiefer Bedeckung ≥ 80 % und CSI unter 0,4.
      </p>
      <p>
        Die Wolken in den Tagesbögen sind ein festes Muster, das so viel Fläche bedeckt wie die vorhergesagte Bewölkung.
        Sie zeigen den bedeckten Anteil des Himmels, keine echten Wolken. Dünne hohe Wolken sind durchscheinender
        gezeichnet.
      </p>
      <p>
        Die Helligkeitskarte zeichnet Wolkenfelder dort ein, wo das DWD-Modell ICON-D2 sie erwartet, in einem Raster von
        etwa 2 km. Das geht bis zu 48 Stunden voraus und für Mitteleuropa. Das Modell bildet Wolkenfelder ab, keine
        einzelnen Wolken: Felder und Lücken können an anderer Stelle oder zu anderer Zeit auftreten. Dünne hohe Wolken
        sehen hier wie dicke aus. Die Wolken auf der Karte ändern den Score nicht. Die
        Kartenebenen für gesamte, tiefe, mittelhohe und hohe Bewölkung zeigen dieselben Felder, sofern kein anderes Modell
        gewählt ist.
      </p>
      <p>
        Für spätere Stunden und andere Gegenden stammen die Felder vom europäischen Modell IFS, weltweit und bis zu 15 Tage
        voraus, aber in einem gröberen Raster von etwa 9 km. Es liefert rund vier Tage lang stündliche Werte, danach alle 3
        und später alle 6 Stunden; dazwischen werden die Wolken überblendet. Mehrere Tage im Voraus zeigen die Felder eine
        mögliche Wetterlage, nicht, wo zu dieser Stunde eine Wolke sein wird. Ganz ohne Felder wird das Gelb mit mehr
        Bewölkung nur blasser; wo die Wolken sind, sagt das nicht.
      </p>

      <h2>Regen und Schnee</h2>
      <p>
        Regen wird neben dem Licht angezeigt und ändert den Score nicht. Das Risiko ist der Konsens der
        Niederschlagswahrscheinlichkeiten, die Menge der Konsens der Stundensummen; Schnee zählt als Schmelzwasser, weniger
        als 0,1 mm pro Stunde gilt als trocken. Die Tagesmenge gilt von Sonnenauf- bis Sonnenuntergang. Dafür wird erst
        jedes Modell für sich summiert, weil die Modelle denselben Schauer oft zu verschiedenen Stunden erwarten. Sie kann
        deshalb größer sein als die Summe der stündlichen Balken. Der Text oben nennt das Regenrisiko ab{' '}
        {DEFAULT_SCORING.rainMentionProb} %.
      </p>
      <p>
        Auf der Karte stammen die Regengebiete aus denselben Prognosen wie die Wolken: aus ICON-D2, für spätere Stunden und
        andere Gegenden aus IFS. Sie sind eine Prognose, kein Radarbild: Schauer können an anderer Stelle oder zu anderer
        Zeit fallen. Wo IFS nur Summen über 3 oder 6 Stunden liefert, werden sie gleichmäßig verteilt; kurze Schauer wirken
        dadurch länger und schwächer. Ganz ohne Felder lässt die Helligkeitskarte den Regen weg, und die Regenebene zeigt grobe Mengen aus
        wenigen Stützpunkten.
      </p>

      <h2>Zusammenfassung</h2>
      <p>
        Der Text wird aus festen Satzbausteinen zusammengesetzt, die durch prüfbare Bedingungen ausgewählt werden. Es
        ist kein Sprachmodell beteiligt; gleiche Daten ergeben immer denselben Text.
      </p>

      <h2>Grenzen</h2>
      <ul>
        <li>Die Klarhimmel-Referenz nutzt eine feste Linke-Trübung statt gemessener Aerosole; der CSI ist daher auf etwa ±10 % unsicher.</li>
        <li>Nebel und Hochnebel sind für alle Modelle schwer vorherzusagen.</li>
        <li>WeatherNext 2 liefert keine Strahlung; seine Bewölkung ist aus der Feuchte abgeleitet.</li>
        <li>Das Karten-Overlay ist eine grobe Interpolation weniger Stützpunkte eines Modells; nur Wolken- und Regenfelder sind feiner.</li>
        <li>
          Gebäudeschatten folgen dem tatsächlichen Sonnenstand und sind so dunkel, wie es dem Anteil der Direktstrahlung im
          Stundenmittel entspricht. Die Gebäudehöhen stammen aus OpenStreetMap und sind teils geschätzt; Gelände und Bäume
          bleiben unberücksichtigt.
        </li>
        <li>Beleuchtungsstärke in Lux wird bewusst nicht angezeigt, um Scheingenauigkeit zu vermeiden.</li>
        <li>Die kostenlose Open-Meteo-Nutzung ist nicht-kommerziell und hat Tageslimits.</li>
      </ul>

      <h2>Datenschutz</h2>
      <p>
        Es gibt kein Konto, keine Auswertung des Nutzungsverhaltens und keine Cookies. Einstellungen, Favoriten, zuletzt
        gewählte Orte und die letzten Prognosen bleiben in deinem Browser. Für eine Prognose fragt der Browser die folgenden
        Dienste direkt an. Wie jeder Webserver sehen sie dabei deine IP-Adresse.
      </p>
      <ul>
        <li>
          <strong>Open-Meteo</strong> erhält die Koordinaten des gewählten Ortes und des Kartenausschnitts sowie den Text
          einer Ortssuche. Die Wolken- und Regenfelder kommen aus dem öffentlichen Speicher von Open-Meteo bei Amazon Web
          Services.
        </li>
        <li>
          <strong>OpenFreeMap</strong> liefert die Karte und erfährt so, welches Gebiet du ansiehst.
        </li>
        <li>
          <strong>Photon</strong> (komoot) erhält den Text einer Ortssuche mit dem ungefähren aktuellen Ort sowie die
          Koordinaten eines Punktes, den du auf der Karte anklickst oder eingibst.
        </li>
        <li>
          <strong>„Meinen Standort verwenden“</strong> fragt zuerst um Erlaubnis. Die Position geht dann an Photon für den
          Ortsnamen und an Open-Meteo für die Prognose.
        </li>
        <li>
          <strong>GitHub Pages</strong> stellt diese Webseite bereit. Ein geteilter Link enthält den gewählten Ort, aber in
          dem Teil der Adresse, den Browser nicht an den Server senden.
        </li>
      </ul>

      <h2>Quellen und Lizenzen</h2>
      <p>
        Wetterdaten von <a href="https://open-meteo.com/">Open-Meteo.com</a> (CC BY 4.0) auf Basis von Modellen von DWD,
        ECMWF, NOAA, Météo-France, Google DeepMind, UK Met Office, KNMI und DMI sowie von Satellitendaten des DWD. Wolken
        und Regen der Karte:
        ICON-D2 vom <a href="https://www.dwd.de/">Deutschen Wetterdienst</a> und IFS vom{' '}
        <a href="https://www.ecmwf.int/">EZMW</a> (beide CC BY 4.0). Kartendaten ©{' '}
        <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende, Kacheln von{' '}
        <a href="https://openfreemap.org/">OpenFreeMap</a>. Ortssuche über Open-Meteo (GeoNames) und Photon (komoot).
      </p>
    </>
  );
}

export function MethodologyPage() {
  const i18n = useI18n();
  const bounds = useSettings((s) => s.categories);
  return (
    <article className="prose-daylight shell pb-20 pt-8 lg:pt-14">
      <h1 className="headline mb-6">{i18n.t('nav.methodology')}</h1>
      {i18n.lang === 'de' ? <MethodologyDe bounds={bounds} /> : <MethodologyEn bounds={bounds} />}
    </article>
  );
}
