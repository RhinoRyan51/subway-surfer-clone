# Husky on thin ice

A low-poly 3D endless runner for phones and desktop. Steer a husky down three lanes of Antarctic ice, collect golden fish and stay ahead of a leopard seal.

## Controls

| Move | Touch | Keyboard |
|---|---|---|
| Change lane | Swipe left or right | Left / Right or A / D |
| Jump | Swipe up | Up, W or Space |
| Slide | Swipe down | Down or S |
| Pause | Pause button | P or Esc |

## Run locally

It is a static site with no build step or dependencies to install. Serve the `public` folder:

```sh
npx serve public
```

Opening `index.html` directly from disk won't work, because its files are loaded from the site root.

## Deploy to Vercel

Import this repository at [vercel.com/new](https://vercel.com/new) and press **Deploy**. `vercel.json` already sets the output folder, so leave the build settings alone. No environment variables are needed.

## Files

- `public/index.html`: page and menus
- `public/style.css`: menu and score display styles
- `public/game.js`: the game (3D models, track generation, collisions, controls)
- `public/vendor/`: three.js 0.160.0 (MIT)

Difficulty settings are in `LEVELS` near the top of `game.js`: speeds are in metres per second and `gap` is the seconds between obstacles.

Best scores and settings are saved in the player's own browser.
