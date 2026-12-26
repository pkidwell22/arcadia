---
name: painting-library
description: Use to download the full painting library for the Paintings site in Hermes Artifacts, to go on with a download that stopped, or to say how much of it is there.
version: 1.0.0
---

# The painting library

The Paintings site in Artifacts came with a hundred paintings. The rest, about nine hundred, are fetched from the museums and archives that share them. One script does it. Resolve it from the `skill_dir` that `skill_view` returns:

```bash
python3 "$SKILL_DIR/../../library.py" status
```

The last line it prints is JSON. `left` is how many are still to come.

## Fetch them

1. Run `status`. Say in one line how many are coming, that about 2 GB is downloaded and about half a gigabyte kept, and that it takes about half an hour. The user asked for this, so do not ask again. Stop only if `free_gb` is under 5, and say so.
2. Start it in the background, with a notice when it ends:

```bash
python3 "$SKILL_DIR/../../library.py" fetch
```

3. End your turn. The site shows new paintings as they arrive, whenever its page is reloaded. Do not watch or poll the download.
4. When it ends, read its last line and tell the user how many paintings there are now.

It goes one picture at a time for each museum and waits when it is told to. Do not start a second one, and do not make it faster.

## When some are missing

A museum may be down or may have moved a picture. `failed` names those. Run `fetch` once more later; it only takes what is missing. If the same ones fail again, say which, and leave it: the site works without them.

Never write into the library folder yourself, and never fetch the pictures another way.
