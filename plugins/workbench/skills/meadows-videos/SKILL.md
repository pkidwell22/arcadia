---
name: arcadia-videos
description: Videos and films kept in Artifacts, and their renders. Use to add, make, change, render, list or undo a video or film in Hermes Artifacts (once Arcadia and Meadows), with Baku, FilmCraft, HyperFrames or another program, and to show its render as it runs.
version: 1.0.0
platforms: [macos]
metadata:
  hermes:
    tags: [video, film, arcadia, baku, filmcraft, hyperframes]
    related_skills: [baku, filmcraft, hyperframes, hyperframes-cli, arcadia-sites]
---

# Films in Artifacts

A film in Artifacts plays there, keeps its versions, and shows a render while it runs. Use this skill when the user asks for a video, or asks to change one that is in Artifacts (a message from **Edit with Hermes** gives its id in brackets, and often the moment they mean).

It needs `ffmpeg` and `ffprobe` on this computer. Without them, say so before starting.

Everything goes through one script. Resolve it from the `skill_dir` that `skill_view` returns:

```bash
python3 "$SKILL_DIR/scripts/video.py" list
```

The last line it prints is JSON. `ok: false` comes with a `message` saying what to put right. Never write into `~/.hermes/workbench/` yourself.

## Which tool

Use the ones that are installed here. Any other program that writes a film works as `--tool other`.

| For | Use | Load first |
| --- | --- | --- |
| A 3D shot, or a change inside one | Baku | `baku` |
| The cut: order, trims, sound, colour, export | FilmCraft | `filmcraft` |
| Titles, captions, an explainer, moving type | HyperFrames | `hyperframes`, `hyperframes-cli` |

A film often uses all three: Baku renders shots, HyperFrames renders titles, FilmCraft puts them together and exports. Work on a copy of a project the user already has unless they say to change it.

## Change a film

1. `open <film>` gives its `version`, `path`, `tool` and `project`. Look at the film before changing it: take frames with ffmpeg, at the moment they named if they named one.
2. No `project`, or one that no longer exists? Look for it beside the original, and say so if there is none. The finished film can still be cut, captioned and graded, but nothing inside a shot can change.
3. Render through the script, so the user can watch. It runs your command exactly as given:

```bash
python3 "$SKILL_DIR/scripts/video.py" render "Harbor at Dawn" --tool baku --label "Window shot" \
  --frames /abs/work/frames --first 1 --last 120 -- \
  ba --session harbor render.sequence --out_dir /abs/work/frames --frame_start 1 --frame_end 120 --encode_mp4 /abs/work/window.mp4
```

4. Save the whole film as a new version. In one step, with the export that makes it:

```bash
python3 "$SKILL_DIR/scripts/video.py" render "Harbor at Dawn" --tool filmcraft \
  --publish /abs/work/film.mp4 --base 3 --note "Colder light in the window shot" -- \
  filmcraft-cli --project /abs/work/film.fcproj export /abs/work/film.mp4 --format h264
```

   or, for a file that is already there, `publish <film> <file> --base 3 --note "…"`.
5. Look at the result yourself, then end the reply with the `card` line it printed, alone on the last line, exactly as printed.

- **`--publish` replaces the whole film.** Never publish one shot, or a title on its own, over a film.
- `--base` is the version you opened. `stale_base` means someone saved since: `open` again and look before you save.
- `--note` is what History shows. Say what changed, in a few words.
- `--draft` is for a quick look (half size, fewer samples). It shows at once, marked Draft, and it goes when the final is saved. Use one before any render over about two minutes.
- Baku shows real frames, so always give `--frames`, `--first` and `--last`. HyperFrames shows a count by itself. FilmCraft only shows that it is exporting.
- Run a long render in the background and let it finish. To stop one of Baku's, stop it in Baku (`ba --session <name> job.cancel` or `session.shutdown`); the script then ends by itself. Any other stops with the script.
- A render that failed or was stopped saves nothing; the film stays as it was.

## Make a new one

`new "Title" --size 1920x1080 --tool baku --project /abs/work/film.fcproj` puts an empty film in Artifacts, so the user can watch the first shot being rendered. Then as above, with `--base 1`. For a film that is already finished: `add <file> --title "…" --project <project> --tool <tool>`.

It plays H.264, HEVC, VP8, VP9 and AV1 in `.mp4`, `.m4v`, `.mov` or `.webm`. Export H.264 with `yuv420p` and AAC sound. ProRes masters stay in the project folder.

## Undo

`history <film>`, then `restore <film> <version>`. The earlier version is saved again as a new one, so nothing is lost.
