# New chat greeting

A small greeting by time of day over your name, set as a large serif line, with the layered Hermes girl standing in front of it.

- **Your name:** Settings > Plugins > New chat greeting. Empty shows the greeting alone.
- **Entrance:** the greeting, name and portrait fade in once per app load, in 240 ms.
- **Motion:** the ink layers follow the pointer and settle when it leaves. Reduce Motion keeps everything still.
- **Beside a sidebar:** while a sidebar opens or closes, the greeting changes size with it instead of in one step.
- **If Hermes changes:** it only appears on the new chat page it knows. If an update changes that page, Hermes shows its own picture instead of a broken one.

## Rebuild

`desktop/plugin.js` is made from `source/plugin.template.js`, with the ink layers and the cut-out embedded, out of the official drawing in Hermes (`assets/nous-girl-white.svg`). It needs a Mac and Pillow:

    python3 source/build.py
