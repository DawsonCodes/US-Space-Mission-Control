# Space Mission Control

Upcoming rocket launches from every provider worldwide, with live countdowns, launch
pad weather, filters and saved missions.

Live site: <https://dawsoncodes.github.io/Space-Mission-Control/>

![The dashboard, with the featured mission and the mission overview](assets/screenshots/dashboard.png)

## Features

- Every upcoming launch in Launch Library, by provider or by country
- Live countdowns, mission details and launch pad weather
- Search, and filters for mission type, rocket, date, launch site, orbit and status
- A live 3D Earth with every active satellite, launch sites and rockets in flight
- Launch history since 1957 with results, causes of failures and videos
- History by year, country, provider, rocket and result
- Stats with launches per year, success rates, rankings and records
- Saved missions, calendar files and links to a mission
- Works on phones, tablets and desktops

## Data

Launches come from [Launch Library 2](https://thespacedevs.com/llapi). A workflow
updates the files in `data/` several times a day, and the site reads those. Satellites
come from [CelesTrak](https://celestrak.org/), weather from
[Open-Meteo](https://open-meteo.com/) and pad maps from
[OpenStreetMap](https://www.openstreetmap.org/copyright). The Earth is NASA imagery.

A country is the home of the provider, not the place it launches from. NASA missions
also count under the provider flying them.

## More

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) ·
[Animations](ANIMATIONS.md) · [Photo and map credits](assets/images/ATTRIBUTION.md) ·
[MIT License](LICENSE)
