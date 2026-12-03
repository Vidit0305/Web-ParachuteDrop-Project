# 🪂 Parachute Drop — First-Person Skydiving

You jump from a plane at 2,200 m and fall in first person. Steer through rings in the sky, pull your parachute at the right moment, then fly the canopy down and land on the bullseye.

It's a browser game built with Three.js. There's no build step and nothing to install.

## How a jump works

1. **In the plane.** You wait at the open door. When the jump light turns green, jump (Space or the JUMP button). If you wait too long, the jumpmaster pushes you out.
2. **Free fall.** There are 12 rings stacked down the sky, leading towards the drop zone.
   - Every ring counts towards a streak multiplier, up to ×5.
   - Hitting a ring dead centre scores extra.
   - Diving head-down makes you fall faster and moves you forward. Flattening out slows you down.
3. **Pull.** The altimeter has a green band from 550 to 300 m.
   - Pulling between 450 and 350 m is a perfect pull.
   - Pulling below 230 m is too late. The automatic activation device (AAD) fires your reserve, with a big penalty.
4. **Under the canopy.** Steer to the target with the wind in mind. You can dive with the front risers or brake with the rear risers.
5. **Flare.** Pull both toggles about 5–9 m above the ground for a tiptoe landing. Flare too early and the canopy stalls.

Points come from the rings, the pull altitude, the distance from the centre of the bullseye and how soft the landing was.

There are three modes:

| Mode | Rings | Wind | Points |
|---|---|---|---|
| Rookie | big | light | ×1 |
| Pro | tighter | steady crosswind | ×1.5 |
| Daredevil | tiny | gusty | ×2 |

## Controls

| Action | Keyboard | Phone |
|---|---|---|
| Jump / pull / flare | Space | big round button |
| Turn | A / D or ← / → | joystick left / right |
| Dive (free fall) / front risers (canopy) | W / ↑ | joystick up |
| Slow down (free fall) / brake or flare (canopy) | S / ↓ | joystick down |
| Look around | drag the screen | drag |
| Look up at the canopy | C | drag up |
| Pause | P / Esc | ⏸ |

## Features

- First-person view with your arms out in free fall, a wrist altimeter, and your hands on the toggles under the canopy.
- A real ram-air canopy with suspension lines. It inflates over about 2.5 seconds when you pull.
- A world 12 km across:
  - patchwork fields, forests, villages, a river and roads
  - an airfield with a runway, a hangar and a windsock
  - flags and a cheering crowd around the bullseye
  - mountains on the horizon
- Layers of cloud you fall through, plus air streaks, camera shake and a speed vignette.
- **Sound:**
  - Synthesised with Web Audio: the turboprop engine, wind that roars with speed, ring chimes, the chute snapping open, canopy flutter, altimeter beeps, the landing thud and the crowd cheering.
  - Voices: a Hindi jumpmaster and instructor ("ग्रीन लाइट! जाओ, जाओ, जाओ!"), with subtitles.
- An HUD with the altimeter dial, a heading-up radar showing the target, the next rings and the wind, and an arrow pointing to the next ring when it's off screen.
- Name entry, plus a leaderboard with a global view and a "my jumps" view.

## Run locally

```bash
npx serve .        # or: python3 -m http.server 8000
```

## Deploy on Vercel

1. Push this folder to a GitHub repo.
2. In Vercel, choose **New Project → Import** and select the repo. There's no framework and no build command.
3. **Optional global leaderboard:** in the Vercel project, open **Storage → connect "Upstash for Redis"**, then redeploy. `api/leaderboard.js` uses `KV_REST_API_URL` / `KV_REST_API_TOKEN`. Without Redis, scores are kept on each device.

## Voices

The clips in `audio/voice/` are made with [Piper](https://github.com/rhasspy/piper) neural TTS:

```bash
pip install piper-tts   # plus ffmpeg; download hi_IN-pratham-medium into ./voices
python3 tools/make_voices.py ./voices
```

## Credits

- [Three.js](https://threejs.org) (MIT).
- Voices: Piper TTS voice models (see their licences on Hugging Face).
