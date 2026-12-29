# Contributing

Bug reports, ideas and pull requests are welcome. For larger changes, please open an issue first.

## Reporting a bug

Please include the link from the address bar. It contains the place, the hour and all settings that
matter for the view. If you do not want to share your place, choose another one where the problem
also occurs.

## Working on the code

[Getting started](README.md#getting-started) explains the setup. Before you open a pull request:

```bash
npm run lint
npm test
npm run test:e2e
```

The same checks run on every pull request.

- **Language.** Code, comments and documentation are in English. Texts of the interface go into
  `src/i18n/en.ts` and `src/i18n/de.ts`, always into both.
- **Calculations.** `src/domain/` contains pure functions without network or DOM. Every change there
  needs a test.
- **Scoring.** All parameters are in `src/config/scoring.ts`. If you change one, update
  [docs/METHODOLOGY.md](docs/METHODOLOGY.md) and the Methodology page of the app as well.
- **Weather data in tests.** The tests use recorded responses and never call the live services.
