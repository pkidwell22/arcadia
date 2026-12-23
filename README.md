# Michelangelus for Hermes

A dark look for [Hermes Desktop](https://github.com/NousResearch/hermes-agent), and nine plugins that go with it: two sidebars, a media page, bookmarks, a greeting and a few small things. Take only what you want; Media is the only one that needs another (Radio + Podcasts).

This is an independent project. It isn't made or endorsed by Nous Research.

![Hermes Desktop with the Michelangelus theme](docs/overview.webp)

## What's in it

| Plugin | What it does |
| --- | --- |
| **Michelangelus** (`michelangelus`) | The theme: a black workspace, frosted panels and serif lettering. A painting by Caspar David Friedrich can go behind it (`wallpaper` at the top of its `plugin.js`). |
| **Sessions navigation** (`pm-session-navigation`) | The left sidebar: chats, projects and scheduled jobs in one list, with previews and a page for each job. |
| **Session details** (`pm-session-details`) | The right sidebar: what this chat is using and doing: context, services, audio, performance, files and terminal. |
| **Settings frost** (`pm-settings-frost`) | Settings in the look of the theme. |
| **One-click question answers** (`pm-clarify-quick-pick`) | Answers a single-choice question from the agent with one click. |
| **Radio + Podcasts** (`pm-radio-podcasts`) | Internet radio, podcast episodes and a feed reader, with a player that stays while you work. |
| **Media** (`pm-media`) | One page for radio, podcasts and news. Needs Radio + Podcasts. |
| **Work browser library** (`pm-browser-library`) | Your Chrome bookmarks, from an export you choose, in the Browser pane and on a page of their own. |
| **New chat greeting** (`pm-girl-splash`) | A greeting by time of day on the new chat page. |
| **Plan usage** (`pm-plan-usage`) | How much is left on each provider plan you are signed in to. |

## Install

You need Hermes 1.0.8 or later. A Hermes plugin runs with the same access as Hermes itself, so read the code of anything you install, this included.

All of it:

```sh
hermes plugins pack install https://raw.githubusercontent.com/pkidwell22/michelangelus-for-hermes/main/hermes-pack.yaml
```

Or one plugin, by its folder name:

```sh
hermes plugins install "pkidwell22/michelangelus-for-hermes#plugins/michelangelus" --enable
```

Then, in Hermes Desktop:

1. Open **Plugins** (under **Capabilities**, or **Hermes Market** in the redesigned interface) and turn on each one you installed. Hermes leaves them off after an install from the command line. Turning on the theme also selects it.
2. In **Settings > Appearance**, turn **Redesigned interface** off. These plugins are made for the classic interface; see below.
3. For the right sidebar, press **⌘⇧\\**, pick **Michelangelus unified sidebar** and click **Done**. Hermes opens a terminal in it at first; click **Workspace** at its top for the chat's details.
4. For the greeting, put your name in **Settings > Plugins > New chat greeting**, or leave it empty.

Only one radio can play: while Hermes's own Radio plugin is on, Radio + Podcasts waits.

### The redesigned interface

The theme, the Media page and Settings work there too. The greeting doesn't appear, and both sidebars belong to the classic interface.

## The lettering

The theme is drawn for **Michelangelus**, a typeface by Studiogusto. It is not included, and its licence doesn't allow passing it on. Without it the theme uses Georgia, and Rockwell where the Mac has it.

## What it reads and sends

- **Plan usage** asks each provider you are already signed in to how much of your plan is left, with the login Hermes already holds, and sends that login only to the provider it belongs to. For Grok and Ollama Cloud it uses addresses those services don't document, so they may stop working.
- **Radio + Podcasts** fetches the stations and feeds you choose. It looks up stations at Radio Browser and song details at MusicBrainz and Apple's search. Feeds are fetched through Hermes's own gateway. If you connect the Music app on a Mac, it controls that app with AppleScript, and Hermes and macOS each ask you first.
- **Work browser library** reads only the export file you pick.
- The rest make no requests of their own. There is no tracking in any of them.

## Update and remove

```sh
hermes plugins update
hermes plugins remove michelangelus
```

Choose another theme before you remove this one.

## Good to know

- These plugins restyle and rearrange parts of the Hermes window, so a Hermes update can break one until it is updated here. Turn the plugin off if something looks wrong; nothing in Hermes itself is changed.
- They are made on a Mac. Windows and Linux are untested.
- A few extras appear only in a customized build of Hermes and stay hidden in the ordinary one.
- This repo is generated from a private one. Issues and suggestions are welcome. A change you send is carried over by hand and arrives here with the next release.

## Licence

MIT, see [LICENSE](LICENSE). Borrowed code and pictures keep their own terms: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
