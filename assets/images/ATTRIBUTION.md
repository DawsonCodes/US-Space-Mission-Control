# Image and map attribution

## Launch photos

Photos come from [Launch Library 2](https://thespacedevs.com/llapi) by The Space
Devs. They load from their original address and are not copied into this
repository.

`js/images.js` uses the first photo it finds for a launch, in this order:

1. The photo for that mission
2. A photo of the pad
3. A photo of the rocket

Mission patches and logos are not used.

When there is no photo, or it fails to load, a plain panel is shown with the words
"No mission image available".

## Maps

Pad map links open [OpenStreetMap](https://www.openstreetmap.org/) at the
coordinates Launch Library lists for the pad. The app does not load map tiles.

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors,
available under the Open Database License.

## The Earth page

| What | Where it is from |
|---|---|
| Earth by day | NASA Blue Marble, by way of the FreeTiler.com packages. NASA Earth Observatory |
| City lights | NASA Black Marble, by way of the FreeTiler.com packages. NASA Earth Observatory |
| Borders and country names | [Natural Earth](https://www.naturalearthdata.com/), by way of [world-atlas](https://github.com/topojson/world-atlas) |
| Stars | [d3-celestial](https://github.com/ofrohn/d3-celestial) by Olaf Frohn |
| Satellite orbits and owners | [CelesTrak](https://celestrak.org/) |
| Clouds | [Live Cloud Maps](https://github.com/matteason/live-cloud-maps) by Matt Eason. Contains modified EUMETSAT data |

The clouds load from their own address when the page is opened, and
`assets/screenshots/earth.jpg` shows them too. Everything else is in
this repository. Licenses are in [assets/earth/LICENSES.md](../earth/LICENSES.md).
