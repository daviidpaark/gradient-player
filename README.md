# Gradient Player

A [Spicetify](https://spicetify.app) extension that adds a full-window player to Spotify's desktop app: the whole album cover, a background made from its colors, a waveform seek bar, synced lyrics and the queue. Open it with the waveform button in the bottom bar.

## Features

- **Colors from the cover**: The background blends the cover's own colors, and the controls take its accent color. Text stays readable on any cover.
- **Waveform seek bar**: Drawn from Spotify's own analysis of the song, with small marks where it estimates that sections begin, and the other song's color where Mix blends two songs. Click or drag anywhere to seek.
- **Queue**: Shows what plays next, or the full track list when you play an album. Click a song to jump to it. Its **⋯** button, or a right-click, offers Play next, Remove from queue, and the pages of its artists and album. The playlist it plays from is named above the list; click the name to open it.
- **Lyrics**: Spotify's lyrics, scrolling with the song. Click a line to jump there. Songs without lyrics show the queue instead.
- **Minimal mode**: Click the cover to keep only the cover, the song and the controls, with the previous and next songs around them, the lyrics below if you turn them on, and a visualizer that pulses with the beat.
- **Mix**: Turns Spotify's Mix (blending songs into each other) on or off for the playlist that is playing. While two songs blend, their covers and colors melt into each other too. The button is next to the volume slider and appears only where Spotify offers Mix. On a playlist of your own, Mix is saved to the playlist, so everyone who opens it gets it; on any other playlist it only changes your view.
- **The rest of the player**: Shuffle, repeat, volume, devices, and an optional heart.
- **Full screen**: The button next to Close fills the whole screen. Press Esc to leave.
- **Window**: The window's own buttons are hidden while the player is open and come back when it closes. Drag the window by the top of the player, as in Spotify itself.

## Settings

Open the **⋯** menu next to the volume slider.

| Setting | Options (default first) |
| --- | --- |
| Background | Blur and colors, Blur, Colors, Dark |
| Seek bar | Live bars, Bars, Wave, Line |
| Section marks | Shown, Hidden |
| Lyrics | Shown, Hidden |
| Heart | Hidden, Shown |
| Full-width volume (hides the small buttons) | Off, On |
| Visualizer (minimal mode) | Glow, Waves, Standing bars, Centered bars, Off |
| Beat pulse (minimal mode) | On, Off |

## How It Works

- Nothing runs while the player is closed.
- Lyrics are requested once per song, only when Spotify says the song has them, and only while the player is open. The waveform, section marks and beats come from one song analysis.
- The Figtree font loads from Google Fonts the first time the player opens. Without it, Spotify's own font is used.
- Gradient Player uses internal parts of Spotify's desktop app, so a Spotify update can break a feature until Gradient Player is updated.

## Requirements

- [Spicetify](https://spicetify.app) installed and configured (`spicetify backup` run at least once)
- Spotify desktop app
- Spotify Premium for Mix

## Install

### Windows (PowerShell)

```powershell
iwr -useb "https://raw.githubusercontent.com/daviidpaark/gradient-player/main/install.ps1" | iex
```

### macOS / Linux

```bash
curl -fsSL "https://raw.githubusercontent.com/daviidpaark/gradient-player/main/install.sh" | bash
```

The script downloads `gradient-player.js` into Spicetify's `Extensions` folder, registers it in `config-xpui.ini` and runs `spicetify apply`, which restarts Spotify. To update, run the installer again.

## Uninstall

### Windows (PowerShell)

```powershell
iwr -useb "https://raw.githubusercontent.com/daviidpaark/gradient-player/main/uninstall.ps1" | iex
```

### macOS / Linux

```bash
curl -fsSL "https://raw.githubusercontent.com/daviidpaark/gradient-player/main/uninstall.sh" | bash
```

## Development

There is no build step. Run the tests with `node --test`.

## Icons and Font

Icons come from [Phosphor](https://github.com/phosphor-icons/core) (MIT), except the lyrics and Mix icons, which are the ones Spotify's desktop app uses for the same features. The font is [Figtree](https://github.com/erikdkennedy/figtree) (OFL).

## Disclaimer

This project is an independent, open-source extension and is not affiliated with, sponsored by, or endorsed by Spotify. Spotify is a registered trademark of Spotify AB.

## AI Disclosure

> [!NOTE]
> This is a personal homelab project developed with the assistance of **Claude Code (Claude Opus)**. It is shared publicly for other Spotify and Spicetify users. Feedback and issue reports are welcome.

## License

[MIT License](LICENSE) © 2026 David Park
