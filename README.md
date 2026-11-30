# Hacker News Reader (`phil.hackernews`)

An [Omarchy](https://omarchy.org/) shell bar widget plugin that shows the top Hacker News stories of the day in a keyboard-friendly popup reader.

![Hacker News Reader popup panel](screenshots/popup-reader.png)

*Keyboard-navigable popup reader anchored to the Omarchy bar (shown using the [Mondrian Theme](https://github.com/philippe-nougaillon/omarchy-mondrian-theme)).*

![Hacker News bar icon and live tooltip](screenshots/bar-tooltip.png)

*Bar icon with live hover tooltip showing the current #1 Hacker News story.*

## Features

- **Bar icon & live tooltip** showing the current #1 Hacker News story.
- **Popup reader** with story rank, title, points, domain, author, relative age, and direct links to both the article and Hacker News comments.
- **Full keyboard navigation** plus right/middle-click on the bar icon for instant refresh.
- **Configurable background refresh** with an inline toggle switch in the panel header.
- **Safe by design**: all untrusted text is rendered with `Text.PlainText`, markup is neutralized for tooltips, URLs are strictly validated before opening with `xdg-open`, and API responses are bounded in size and validated.
- **Translatable** via Omarchy's `i18n/` catalog system (ships with English in `i18n/en.json`).

## Installation

```bash
omarchy plugin add https://github.com/philippe-nougaillon/hacker-news-reader-plugin.git --enable
```

### Updating

```bash
omarchy plugin update phil.hackernews
```

### Removing

```bash
omarchy plugin remove phil.hackernews
```

## Usage & Shortcuts

- **Bar icon:** Left-click to toggle the popup; right-click or middle-click to refresh stories.
- **Inside the popup:**
  - `Up` / `Down` (or `j` / `k`): move selection between stories and the header toggle
  - `Enter` / `Space`: open the selected story (or toggle background refresh when the header is focused)
  - `C`: open the Hacker News comments thread for the selected story
  - `R`: refresh stories
  - `A`: toggle background auto-refresh
  - `O`: open `https://news.ycombinator.com/`
  - `Esc`: close the popup

## Configuration

Settings can be adjusted in Omarchy's bar widget settings or in `~/.config/omarchy/shell.json`:

| Key | Type | Default | Range | Description |
| --- | --- | --- | --- | --- |
| `autoRefresh` | boolean | `true` | `true` / `false` | Periodically refresh stories in the background |
| `refreshMinutes` | integer | `15` | `5`–`120` (step `5`) | Background refresh interval in minutes |
| `storyCount` | integer | `10` | `3`–`15` | Number of top stories to display |

## Network Access

When enabled, the plugin periodically fetches front-page metadata over HTTPS (`--proto =https --tlsv1.2`) from the public Algolia Hacker News API (`https://hn.algolia.com/api/v1/search?tags=front_page`) using `curl` with an 8-second timeout and a 64 KiB response-size limit. Background refresh can be turned off at any time from the toggle switch in the popup header (`A`) or via `autoRefresh: false`.

## Development & Testing

Validate the plugin manifest and run the regression tests:

```bash
omarchy plugin validate .
node Model.test.js
```

## License

[MIT](LICENSE)
