# Contributing

Bug fixes, documentation, accessibility work and new features are welcome.

## Before you start

- Open an issue first for anything bigger than a small fix.
- Keep each pull request to one topic.

## Rules

- Plain HTML, CSS and JavaScript. No framework, TypeScript, bundler or build step.
- No dependencies. There is no `package.json`, and adding one needs an issue first.
- Use relative paths such as `js/main.js`, never `/js/main.js`. The site is served
  from <https://dawsoncodes.github.io/Space-Mission-Control/>, so a leading slash
  points at the wrong place.
- Keep `index.html`, `history.html` and `stats.html` at the root of the repository.
- The dashboard covers every launch provider in every country. Do not limit the
  feed to some of them.

## Branches

Branch from `main` with one of these prefixes:

- `feature/` for new features
- `fix/` for bug fixes
- `docs/` for documentation

## Running it

The app uses ES modules, so opening `index.html` as a file does not work. Start a
server in the project folder:

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000/>.

## Testing

Run every suite. They need Node and nothing else.

```bash
node tests/check-project.mjs
for f in tests/*.test.mjs; do node "$f" || echo "FAILED $f"; done
```

A new suite also needs a step in `.github/workflows/validate.yml`.

Then try what you changed in a browser. Check the console for errors, and check
phone, tablet and desktop widths.

## Where things are

| Path | What it is |
|---|---|
| `index.html`, `history.html`, `stats.html` | The pages |
| `styles/` | Base tokens, layout, components and breakpoints |
| `js/main.js` | Loads data and connects everything |
| `js/render.js` | Draws the dashboard |
| `js/launch-view.js` | The parts of a launch both pages show, and the details of a past one |
| `js/filters.js`, `js/filter-options.js`, `js/menu.js` | Search, filters and their menus |
| `js/history-page.js`, `js/history-filters.js`, `js/history-data.js` | The history page |
| `js/stats-page.js`, `js/stats-data.js`, `js/charts.js` | The stats page |
| `js/history-ui.js` | What those two pages share |
| `js/providers.js` | Provider names, home countries and colors |
| `js/motion.js` | Movement between renders. See [ANIMATIONS.md](ANIMATIONS.md) |
| `js/config.js` | Addresses, limits and timings |
| `scripts/` | Fetch the launch data and the launch history |
| `data/` | Published launch data, written by the workflow |
| `tests/` | One suite per area |

## Launch data

Launch Library allows about 15 requests an hour. `refresh-data.yml` is scheduled for
17 and 47 minutes past the hour, but GitHub only starts it about four times a day. A
run uses at most seven requests, plus retries. While `data/history/` is collecting
every launch since 1957, one run an hour also uses what is left of the allowance. Each
year has a file with full details, and `all.json` is the short list the history and
stats pages read.

To fetch the data yourself:

```bash
node scripts/fetch-data.mjs
node scripts/fetch-history.mjs
```

## Pull request checklist

- [ ] All suites pass
- [ ] No errors in the browser console
- [ ] Works under the GitHub Pages path, with relative paths only
- [ ] No framework, build step or dependency added
- [ ] Documentation updated if behavior or setup changed
- [ ] Screenshots included for visible changes

## Do not commit

- Secrets, API keys or tokens
- `.env` files
- Build output or other generated files
- Editor files such as `.vscode/`, `.idea/` or `*.swp`
