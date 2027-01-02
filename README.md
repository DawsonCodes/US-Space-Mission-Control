# Space Mission Control

Upcoming rocket launches from every provider worldwide, with live countdowns, launch
pad weather, filters and saved missions.

Live site: <https://dawsoncodes.github.io/Space-Mission-Control/>

![The dashboard, with the featured mission and the mission overview](assets/screenshots/dashboard.png)

## Features

- Every upcoming launch in Launch Library, by provider or by country
- Live countdowns, mission details and launch pad weather
- Search, and filters for mission type, rocket, date, launch site, orbit and status
- The 20 most recent launches with their results and videos
- Saved missions, calendar files and links to a mission
- Works on phones, tablets and desktops

## Data

Launches come from [Launch Library 2](https://thespacedevs.com/llapi). A workflow
checks for changes twice an hour and saves them in `data/`, and the site reads those
files. Weather comes from [Open-Meteo](https://open-meteo.com/) and maps from
[OpenStreetMap](https://www.openstreetmap.org/copyright).

A country is the home of the provider, not the place it launches from. NASA missions
also count under the provider flying them.

## Run it locally

Plain HTML, CSS and JavaScript, with no build step or dependencies.

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000/>.

## More

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) ·
[Animations](ANIMATIONS.md) · [Photo and map credits](assets/images/ATTRIBUTION.md) ·
[MIT License](LICENSE)
