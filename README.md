# Arcadia

A Mountain Meadow Systems product built on [Hermes](https://github.com/NousResearch/hermes-agent).

Arcadia gives Hermes Desktop a dark look and a page for what you and the agent make, with a page for each project, two sidebars, a media page, bookmarks, a greeting and a few small things around it. It is a theme and thirteen plugins. Take only what you want; only Media (Radio + Podcasts) and Arcadia collection (Artifacts) need another.

This is an independent project. It isn't made or endorsed by Nous Research. This is just stuff I built for myself that you might find useful. It will always be free for you to use, modify, make fun of, take credit for, etc, etc.

https://github.com/user-attachments/assets/81442937-582f-489b-9cc4-a4ae0d115cc5

The gliding sidebars, side chats and some of the look aren't in the public version yet.

## What's in it

| Plugin | What it does |
| --- | --- |
| **Arcadia theme** (`arcadia-theme`) | The theme: a black workspace, frosted panels and serif lettering. A painting by Caspar David Friedrich can go behind it (`wallpaper` at the top of its `plugin.js`). |
| **Artifacts** (`workbench`) | A page for what you and Hermes make: sites, docs, books, films and files, kept on your own computer. See [below](#the-artifacts-page). |
| **Arcadia collection** (`arcadia-collection`) | Something to open from the first day: a hundred paintings, a weather page made of paintings, a game to break them in and eight classic books. Needs Artifacts. See [below](#the-collection). |
| **Projects** (`pm-projects`) | A page for each project, with its own instructions, notes, attached artifacts and scheduled jobs. Chats in the project's folder read them. See [below](#projects). |
| **Arcadia extras** (`pm-extras`) | A page for your scheduled jobs, a look at a chat by resting the pointer on it in the sidebar, and quoting a line of a chat into the message box. See [below](#arcadia-extras). |
| **Sessions navigation** (`pm-session-navigation`) | The left sidebar: chats, projects and scheduled jobs in one list, with previews and a page for each job. |
| **Session details** (`pm-session-details`) | The right sidebar: what this chat is using and doing: context, services, audio, performance, files and terminal. |
| **Settings frost** (`pm-settings-frost`) | Settings in the look of the theme. |
| **One-click question answers** (`pm-clarify-quick-pick`) | Answers a single-choice question from the agent with one click. |
| **Radio + Podcasts** (`pm-radio-podcasts`) | Internet radio, podcasts found by name or added by their feed's address, news feeds and Apple Music playlists, with a player that stays while you work. |
| **Media** (`pm-media`) | One page for radio, podcasts, news and music. Needs Radio + Podcasts. |
| **Work browser library** (`pm-browser-library`) | Your Chrome bookmarks, from an export you choose, in the Browser pane and on a page of their own. |
| **New chat greeting** (`pm-girl-splash`) | A greeting by time of day on the new chat page. In a project it stands with that project's painting. |
| **Plan usage** (`pm-plan-usage`) | How much is left on each provider plan you are signed in to. |

## Install

You need Hermes 1.0.8 or later. A Hermes plugin runs with the same access as Hermes itself, so read the code of anything you install, this included.

All of it:

```sh
hermes plugins pack install https://raw.githubusercontent.com/pkidwell22/arcadia/main/hermes-pack.yaml
```

Or one plugin, by its folder name:

```sh
hermes plugins install "pkidwell22/arcadia#plugins/arcadia-theme" --enable
```

Then, in Hermes Desktop:

1. Open **Plugins** (under **Capabilities**, or **Hermes Market** in the redesigned interface) and turn on each one you installed. Hermes leaves them off after an install from the command line. Turning on the theme also selects it.
2. In **Settings > Appearance**, turn **Redesigned interface** off. These plugins are made for the classic interface; see below.
3. For the right sidebar, press **⌘⇧\\**, pick **Arcadia unified sidebar** and click **Done**. Hermes opens a terminal in it at first; click **Workspace** at its top for the chat's details.
4. For the greeting, put your name in **Settings > Plugins > New chat greeting**, or leave it empty.

Artifacts, Projects, Arcadia extras and Radio + Podcasts have two halves, **Desktop** and **Agent**, each with its own switch. Leave both on. For Artifacts the second is what teaches Hermes to make things in it, for Projects it is what lets a chat read the project, for Arcadia extras it is what reads the jobs and the chats, and for Radio + Podcasts it is what fetches shows and feeds.

Only one radio can play: while Hermes's own Radio plugin is on, Radio + Podcasts waits.

### The redesigned interface

The Artifacts page, Projects, Arcadia extras, the theme, the Media page and Settings work there too. The greeting doesn't appear, and both sidebars belong to the classic interface.

## The Artifacts page

An open-source version of artifacts. (It was called Meadows in 1.1.0 and Arcadia until 1.3.1; nothing you made in it moves.) Ask for a page, a dashboard, a tracker or a small game in any chat, and Hermes makes it as a real site that opens beside the chat and stays in Artifacts.

- A new site starts with its title set large and a figure from an old painting beside it. Say that you want it plain, or what look you want, and it goes without.
- **Open** it from the card under the reply, or from **Artifacts** in the sidebar (with Sessions navigation on, the folder icon at its foot). **Code** shows its HTML, which you can edit; **Phone**, **Tablet** and **Full** show it at that width, where there is room for them.
- In the classic interface its row stands in for Hermes's own **Artifacts**, a list of the images and files from your chats. That page is still in the command menu (**⌘K**), and its row comes back when you turn this plugin off.
- **Point**: click a part of the page, say what should change, and that goes into the message box. Nothing is sent until you send it.
- **Edit with Hermes** starts a message about the site. While Hermes works, an open site follows along: each step that changes the page is shown as a **Draft**, and holding the half-filled square shows the page as it was. The finished version then takes its place. What you have typed in a page is never covered.
- **History** keeps every version, and restores one as a new version.
- A site can remember what you enter, fetch public data on a schedule, and show your own Google Calendar, Gmail, Tasks or a Sheet once you allow exactly that.
- Docs, folders, EPUB books with a reader, films with their versions, and any other file live there too.
- **Another computer**: once you have saved another computer's Hermes under **Settings > Gateways**, a line over the page's name lets you show the Artifacts kept there. Your chats stay where they are.

A site runs in a frame that can't reach Hermes or your files, and that lets it load nothing from the network. One limit: a page's own script could still send its frame to another address, and carry along what is in that site. For a site that shows your Google data that way is closed too. Everything is in `workbench` and the `sites` folders inside `~/.hermes`, and stays there when you remove the plugin. There is no link to share.

It works in the default profile. Fetching data on a schedule needs a Mac with Apple's Command Line Tools, films need `ffmpeg`, and Google data needs Hermes's Google Workspace skill to be signed in.

## The collection

Turn on **Arcadia collection**, and the next time Hermes starts these are in Artifacts:

- **Paintings**: a hundred of them, from Van Eyck to Klimt, with a painting for each day, rooms to walk through and a wall that sorts itself by color, time, light or place. For the other 899, open **Full library** in it and press **Put it in a message**: that asks Hermes to download them from the museums and archives that share them (about 2 GB to download, half a gigabyte to keep).
- **Weather**: a forecast where every sky is a painting. Tell it your town; Hermes sets it up and refreshes it every hour. This one works on a Mac.
- **Arcade**: break a wall made of a painting, and another painting is behind it. That one is the next wall. Mouse, touch or arrow keys; twelve paintings.
- **Books**: *Moby-Dick*, *The Secret Garden*, *Alice in Wonderland*, *Walden*, *Frankenstein*, *Dracula*, *Pride and Prejudice* and *The Odyssey*, on the shelf in painted covers.

Each is added once. What you delete stays away, and what you change is yours, also after an update.

## Projects

A page for each project in Hermes: its name, its chats, and what they should know.

- **Instructions** are read by every chat that starts in one of the project's folders.
- **Context** attaches things from Artifacts, which a chat can open when it needs them.
- **Memory** holds short notes about the project. You can write them, and so can a chat.
- **Scheduled** runs a job in the project's folder every day, on weekdays or once a week.

**New project**, on the Projects page and in the command menu (**⌘K**), is the project's page before it exists: type the name where it will stand, say what the project is about, and add a folder if you have one.

Each new project gets a figure from an old painting, picked by its name. To choose it yourself, scroll: a wheel at the right turns through all 24. On the project's page, the button at the right of the line changes the figure or takes it away. In a new chat in the project the same figure stands with the greeting. Projects you already have keep the figure they have, or none.

Open Projects from the first row of the sidebar's project list or from the command menu. It works in the default profile. Everything is kept in `~/.hermes/pm-projects`, and nothing is written into the project's own folder. A new project without a folder gets an empty one in `~/Projects`.

## Arcadia extras

Three small things that work with the theme or without it.

- **Scheduled jobs** have a page: every job in plain words ("Monday to Friday at 7:30 AM"), and each on its own with what it does, when it runs next and its past runs. You can make, change, pause, run and delete jobs there. Hermes's own page is one click away, for a job's model, skills and scripts, and for ready-made jobs.
- **Chat previews**: rest the pointer on a chat in the sidebar to see the last question and its answer.
- **Quoting**: highlight words in a chat, then press the button beside them or **⌘L** (**Ctrl+L**). They go into that chat's message box as a quote, with room under it for what you want to say.

In the sidebar its Scheduled jobs row stands in for Hermes's own. That one comes back when you turn this plugin off.

## The lettering

The theme is drawn for **Michelangelus**, a typeface by Studiogusto. It is not included, and its licence doesn't allow passing it on. Without it the theme uses Georgia, and Rockwell where the Mac has it.

## What it reads and sends

- **Plan usage** asks each provider you are already signed in to how much of your plan is left, with the login Hermes already holds, and sends that login only to the provider it belongs to. For Grok and Ollama Cloud it uses addresses those services don't document, so they may stop working.
- **Radio + Podcasts** fetches the stations and feeds you choose. It looks up stations at Radio Browser, shows in Apple's podcast directory, and song details at MusicBrainz and Apple's search. Feeds are fetched through Hermes's own gateway. An Apple Music playlist is read from its public page after you paste its link, and its songs play as Apple's short previews. If you connect the Music app on a Mac, it controls that app with AppleScript, and Hermes and macOS each ask you first.
- **Work browser library** reads only the export file you pick.
- **Arcadia collection** fetches nothing by itself. When you ask for the full library, its `library.py` downloads the pictures from Wikimedia Commons and the museums listed in `library.json`. When you give Weather a town, its place, rounded to about a kilometer, goes to Open-Meteo and the US National Weather Service every hour.
- **Artifacts** keeps everything on this computer, and shows another one's only after you pick it. It asks Google for data only for a site you allowed, with the sign-in Hermes already has and only to read. A site's `refresh.py` fetches public pages, sealed off from your files. Questions you ask in a doc or a book go to the model you choose there.
- **Projects** adds a project's instructions, notes and the names of its folders and artifacts to the chats in it, so the model you chat with reads them.
- **Arcadia extras** reads your jobs and the last few messages of the chat you point at, on this computer, and sends them nowhere.
- The rest make no requests of their own. There is no tracking in any of them.

## Update and remove

To update everything, install the pack again over itself. (`hermes plugins update` passes these plugins by, because a pack keeps each one at an exact version.)

```sh
hermes plugins pack install --force https://raw.githubusercontent.com/pkidwell22/arcadia/main/hermes-pack.yaml
```

If you installed only some of them, do the same for each, by its folder name:

```sh
hermes plugins install "pkidwell22/arcadia#plugins/arcadia-theme" --force
```

To remove one:

```sh
hermes plugins remove arcadia-theme
```

Choose another theme before you remove this one.

### From Meadow Systems

Up to 1.2.0 the project was called Meadow Systems, and so was its theme. Choose another theme, remove the old one, then update as above:

```sh
hermes plugins remove meadow-systems
hermes plugins pack install --force https://raw.githubusercontent.com/pkidwell22/arcadia/main/hermes-pack.yaml
```

The other plugins keep their names, and nothing you made in Artifacts moves.

## Good to know

- These plugins restyle and rearrange parts of the Hermes window, so a Hermes update can break one until it is updated here. Turn the plugin off if something looks wrong; nothing in Hermes itself is changed.
- They are made on a Mac. Windows and Linux are untested.
- A few extras appear only in a customized build of Hermes and stay hidden in the ordinary one.
- This repo is generated from a private one. Issues and suggestions are welcome. A change you send is carried over by hand and arrives here with the next release.

## Licence

MIT, see [LICENSE](LICENSE). Borrowed code and pictures keep their own terms: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
