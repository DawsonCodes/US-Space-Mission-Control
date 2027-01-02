# Changelog

Release history for Space Mission Control, newest first.

## v4.0.0 — Every Launch Worldwide

Live Earth

- New Earth page with a 3D globe. Drag to spin it, scroll or pinch to zoom, and
  right-drag to tilt it
- Every active satellite where it is right now, about 17,000 of them, colored by what
  they do. Any group can be hidden
- Click a satellite or search for one to see its orbit, height, speed, owner and the
  country or sea below it, and follow it around the world. The space station also lists
  the spacecraft docked to it
- Day and night as they are at this moment, with city lights, recent clouds from
  weather satellites and the real stars
- Every launch site with an upcoming launch is on the globe, and the next one counts
  down
- When a rocket lifts off, it climbs away from its pad on the globe. The page checks
  with Launch Library before it shows one
- Watch a preview of any launch with a set time, or a replay of one that has flown, all
  the way back to 1957. Launch details have a link to it. Rocket paths are estimates
- Go 12 hours back or ahead, or run time up to 1,000 times faster
- The page moves with what you do. Next and Recent trade places, cards open and make
  room, counts run to their new number, and a picked satellite draws its orbit. Back to
  live runs the sky through the time in between

Providers and countries

- Every launch in Launch Library is on the dashboard, from every provider in every
  country. There were 495 upcoming launches when this was added, up from 333
- Browse by provider or by country. The tabs show the busiest few, and the full list
  has a search box
- Every provider has its own color on its badge, cards and tile. Any of them can be
  changed, and colors chosen earlier still apply
- New Mission overview with totals and a tile for each of the busiest providers or
  countries
- Artemis flights on NASA's own rocket count as NASA missions

Launch history

- New History page with launches since 1957. Search it, or filter by year, country,
  provider, rocket and result
- A chart of launches per year that follows the filters. Click a year to pick it
- The address keeps your filters, so a view can be bookmarked or shared
- Click a launch for its result, rocket, pad, orbit, map and video, and what went wrong
  if it failed. Recent launches also have the weather recorded at the pad
- Replaces the Previous launches panel. Launch history in the More menu opens it, and
  a shared link to a mission that has flown goes to its entry
- New launches are added after they fly. Older ones are still being collected and
  appear by themselves

Launch stats

- New Stats page. Filter it by year, country, provider or rocket
- Launches per year, split by country, provider or result. Point at a year for its
  numbers and click to pick it
- Success rate for every year
- Rankings of the busiest providers, countries and rockets with their success rates.
  Click a row to filter by it
- Records, such as the busiest month and the most successes in a row
- A table with every year in numbers
- See launches opens the same filters on the History page
- A success rate only says 100% when nothing failed, here and on the History page

Search and filters

- New filter bar. Each filter shows its current choice and has its own clear button
- New menus in place of the browser's own. Options show how many launches they leave,
  are grouped, and can be searched when the list is long. On a phone they open from
  the bottom of the screen
- New Rocket and Status filters
- New mission types: communications, navigation, technology and tourism. Science
  splits into Earth, Moon, planets, Sun and astronomy
- Launch site lists every site with an upcoming launch, grouped by country
- New date choices: next 90 days, each of the next years, launches with a set time
  and launches without a date
- Flight type is now part of Orbit
- Sort by provider
- Reset filters shows how many filters are on
- Search takes words in any order, such as spacex florida, and finds launches by
  country, by state and by a provider's usual name

Animations

- All animations redone. Cards slide to their new place when a filter or sort changes,
  the tab highlight travels between tabs, bars and numbers move to their new values,
  countdown digits roll, and dialogs and the saved drawer animate on closing as well
  as opening
- New search box typewriter with 62 suggestions in random order. It only suggests
  searches that find something
- Cards further down the page come in as they are scrolled to
- New Save button animation. The star turns and fills with gold, green spreads across
  the button, and Save rolls over to Saved. Removing a mission plays it backwards
- The close button on dialogs no longer turns

Design

- New tab icon and home screen icon
- About this data redone. It shows when the data last changed, how exact the launch
  dates are, where the data comes from and how many requests were used
- The data source and update times moved from the header to About this data
- The More menu moved to the top of the page, and Coming up lists five launches
- The countdown on the featured mission and in mission details is one strip
- Shorter, plainer text across the site and this changelog, and a much shorter README

Data

- One feed replaces the separate ones for five providers and NASA, for the same six
  requests a run. This removes the cause of the dashboard showing only NASA missions
- Started collecting every launch since 1957, about 7,700 of them
- Each update uses the requests left over that hour for the history, so collecting it
  takes days instead of weeks
- The site says the data updates several times a day, which is how often GitHub runs
  the update. It used to say every 30 minutes

Fixed

- The page no longer jumps while the launches load
- The weather is asked for again if the first request fails
- A launch about 16 days away could show the forecast for an earlier hour
- The caption on a photo was hard to read over a bright picture
- The typing in the search field stopped early now and then

## v3.9.1 — Space Mission Control

- Renamed from U.S. Space Mission Control to Space Mission Control
- The site moved to <https://dawsoncodes.github.io/Space-Mission-Control/>. GitHub
  does not forward the old address, so bookmarks need updating
- Saved missions and settings carry over

## v3.9.0 — Launch Dates and Notifications

Launch dates

- Dates are shown only as exactly as they are known, such as January 2027, Q1 2027 or
  Sometime in 2027. Before, a launch known only by its year showed a countdown to
  December 31
- A launch with a known day counts in days. Only a launch with a set time gets a full
  countdown
- Date filters and Mission insights follow the same rule
- A launch with a day but no time stays listed until that day is over

Notifications

- New design: one small bar at the bottom of the screen
- Loading the page, switching provider and changing the time mode no longer show one
- Removing saved missions can be undone

Fixed

- Saved missions kept their old date when a launch moved
- The Back button needed several presses after viewing missions
- Shared links to a launch that has flown now open it in Previous launches
- Dialogs did not receive keyboard focus, and updating a panel lost it
- Weather could appear under the wrong featured mission
- Photos that fail to load show a placeholder
- Previous launches shows the published cause of a failure, or says there is none
- Random mission could add hundreds of cards to the page
- Text behind dialogs no longer shows through

Added

- Coming up lists the next three launches beside the featured mission
- Shared links to the site show a title, description and picture

Data

- An incomplete list is never published over a complete one
- A failure in completed launches no longer holds back upcoming ones
- A run has a hard limit of 12 requests

## v3.8.7 — Offline Project Audit

- The project audit made real requests to Launch Library and could time out. It now
  runs offline

## v3.8.6 — Data Refresh Author

- Scheduled data updates are committed by GitHub's Actions bot instead of under the
  maintainer's name

## v3.8.5 — Startup Fixes

- Restored the original star background
- The spinner on the startup screen was not spinning
- Notifications no longer appear over the startup screen
- A launch more than six hours past its time is removed from the list
- Scheduled updates moved to 17 and 47 minutes past the hour, because GitHub skips
  many runs on the hour and half hour
- Test dates are relative to today, so the tests no longer expire

## v3.8.4 — Tab Icon and Background

- New tab icon, and a new icon for iOS home screens
- New background with comets and asteroids, removed again in v3.8.5
- The background ran at double speed on 120Hz screens

## v3.8.3 — Audit Fixes, Part 2

- Calendar files for launches without a set time are all-day entries marked as not
  confirmed, instead of a two-hour event at midnight
- Next 24 hours and Next 7 days leave out launches without a real date
- A launch that has flown no longer shows today's weather
- Screen readers no longer announce the update time twice a minute
- The countdown no longer stops at zeros when a launch time passes
- The footer clock follows the chosen time mode
- Highest launch probability is hidden when no launch has one
- The Debug data button shows when it is loading

## v3.8.2 — Dialog Redesign

- Redesigned Mission status legend and About this data, at a width that fits them
- The legend is grouped into before launch, after launch and no status

## v3.8.1 — Audit Fixes

- Security: a launch URL containing a quote could add code to the page. URLs are now
  checked and escaped everywhere
- The dashboard was blank in browsers that refuse to store data
- Screen readers announced the featured mission every second
- The Suborbital filter found nothing
- 25 launches could not be reached from any orbit filter
- A Space Force mission was labeled as Starlink
- The Wiki link opened the launch pad's article instead of the mission's

## v3.8.0 — Countdown and Detail Photos

- The countdown in mission details ran slow and skipped seconds with many launches on
  the page
- Photos in mission details are no longer cut off

## v3.7.3 — Data Age

- The age of the data is shown in hours and days instead of hundreds of minutes

## v3.7.2 — Fixes

- The page discarded complete published data because of its age and showed a partial
  list instead
- Notifications stay still
- Photos fill their frame again
- Mission patches are no longer used as photos
- The split card edge is the same weight as a single one

## v3.7.1 — Update Schedule

- The page checks for new data just after each scheduled update, so every open tab
  agrees on the next check
- Restored four fixes from v3.6.0 that were missing from its merge

## v3.7.0 — Presentation Polish

- Launch photos are shown whole, with more variety between launches
- Notifications float in the corner with a close button
- Random mission opens the mission it picks
- Mission details are wider, with a fourth column on large screens
- Visibility, wind and gusts are shown in miles and mph first
- Fixed a split card edge showing only one color
- Fixed the scrollbar in the saved drawer flashing when a mission is removed

## v3.6.1 — Published Data Fix

- The workflow never published its files, so every visitor used the launch API. It
  now does
- The full list of upcoming launches is published
- Weather at past launches is fetched once by the workflow and published
- Mission insights stays collapsed between visits
- Fixed the startup title flashing white, and selects and cards staying highlighted

## v3.6.0 — Sync, Timing and API Accounting

- Fixed the dashboard showing only NASA missions when the development mirror stood in
  for the launch API. The mirror is now used only for Debug data
- The next check time is the same in every tab and survives a reload
- Every API request is counted and shown in About this data
- A run uses at most seven requests
- Debug data responds at once and gives up on the mirror after five seconds
- Notifications during startup wait until the dashboard is visible
- The project audit loads every module

## v3.5.3 — Development Mirror

- Debug data loads missions from The Space Devs' development mirror, with sample
  missions when offline

## v3.5.0 — Automatic Data

- Launch data is fetched twice an hour by a workflow and published with the site, so
  visitors do not use the launch API
- The page updates itself every 30 minutes and when you return to its tab. The Refresh
  button is gone
- Fixed the dashboard showing only NASA missions after the provider feed failed
- Demo data is now Debug data, at the bottom of the page
- Added screenshots to the README

## v3.4.3 — Previous Launch Details and Accents

- Previous launches open a full view with description, rocket, pad, orbit, result,
  cause and map
- Weather at liftoff for past launches
- Previous launches keeps the 20 most recent
- Cards have a colored edge for their provider, split when NASA shares the mission
- Redesigned the saved missions drawer, soonest first
- Up to 200 upcoming launches instead of 100
- The app says when it is rate limited and for how long, and keeps showing saved data

## v3.4.2 — Startup Polish and Previous Launches

- Added Previous launches to the More menu
- Fixed the dashboard flashing before the startup screen
- The startup title moves into its place on the dashboard
- Partial failures are no longer shown as failures
- Wider mission details on desktop

## v3.4.1 — Controls, Motion and Startup

- Added the startup screen
- Solid gray buttons
- Countdowns show days, hours, minutes and seconds everywhere
- Saving a mission shows confetti
- Fixed launch photos distorting on hover
- Fixed Mission insights replaying its entrance while typing

## v3.4.0 — Theme Polish

- Black and charcoal theme with a gray star background
- Fixed search text being cut off
- Fixed Load more and Show all not hiding

## v3.3.1 — Launch Stabilization

- Fixed horizontal scrolling and zoom on phones
- Every provider is visible without scrolling the tabs
- Each provider has its own color, which can be changed
- Added the typewriter in the search box
- One feed can fail without breaking the dashboard

## v3.3.0 — Interface, Motion and Performance

- Refreshed the design of the whole dashboard
- Added shared animation timings and reduced motion support
- Saved launch data shows first while new data loads
- Added loading placeholders

## v3.2.0 — Provider Expansion and Mission Tools

- Added ULA and Firefly Aerospace
- Added date, launch site and orbit filters
- Added launch site time
- Added calendar files and links to a mission
- Added About this data and the mission status legend
- Added automated checks on GitHub Actions

## v3.1.0 — Rocket Lab and Mission Insights

- Added Rocket Lab
- Added Mission insights
- Added launch pad map links

## v3.0.0 — U.S. Space Mission Control

- Renamed from SpaceX Mission Control
- Added NASA and Blue Origin
- Added provider tabs
- Redesigned the overview, mission details and saved drawer

## v2.1.1 — Final SpaceX Mission Control Hotfix

- Fixed random mission
- Fixed the countdown in notifications

## v2.1.0 — UI Overhaul and Weather

- Redesigned the interface
- Added weather from Open-Meteo

## v2.0.0 — Modular Refactor

- Split the code into ES modules and the styles into separate files

## v1.0.0 — First Version

- SpaceX launch tracker, made for AP Computer Science Principles
