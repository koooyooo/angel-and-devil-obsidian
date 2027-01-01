![logo](logo-small.jpg)

# Angel and Devil (Obsidian plugin)

**English** | [日本語 (README_ja.md)](README_ja.md) | [Website](https://koooyooo.github.io/angel-and-devil-site/en/)

An angel 😇 and a devil 😈 read your note and banter about it. The angel finds concrete things to praise; the devil teases your slips and smuggles in one real, sharp point per turn.

https://github.com/user-attachments/assets/c8639819-61c3-4158-adbb-76ce91a943aa

Available in [Obsidian Community plugins](https://community.obsidian.md/plugins/angel-and-devil). Demo and overview: [project website](https://koooyooo.github.io/angel-and-devil-site/en/). Text banter, animated modal, save to note, reply, memory, and read aloud with Gemini TTS (two voices, pitch-preserving speed, characters react to the voice).

**Age 18+.** This plugin calls the Gemini API with your key. Under the [Gemini API Additional Terms of Service](https://ai.google.dev/gemini-api/terms), the API client must not be directed toward or likely to be accessed by anyone under 18. Use it only if you are 18 or older.

## Installation

### Community plugins (recommended)

Works on Windows / macOS / Linux / iOS / Android, with normal plugin updates.

1. Open **Settings → Community plugins** and turn off **Restricted mode** if needed.
2. Press **Browse**, search for **Angel and Devil**, install it, and enable it.

Or open the [Community directory listing](https://community.obsidian.md/plugins/angel-and-devil) and use **Add to Obsidian**.

### BRAT (optional)

For trying a pre-release from GitHub before it appears in Community plugins:

1. Install and enable [BRAT](https://github.com/TfTHacker/obsidian42-brat).
2. **Settings → BRAT → Add Beta plugin** → `koooyooo/angel-and-devil-obsidian`.
3. Enable **Angel and Devil** under **Settings → Community plugins**.

### Manual install

Do this on a computer (Windows / macOS / Linux). To update, repeat the steps for each release.

1. Download `angel-and-devil.zip` from the [latest GitHub Release](https://github.com/koooyooo/angel-and-devil-obsidian/releases/latest) and extract it (Windows: right-click → **Extract All**; macOS: double-click). You get an `angel-and-devil` folder with `main.js`, `manifest.json`, and `styles.css`.
2. In **Settings → Community plugins**, press the folder icon next to "Installed plugins" to open `<vault>/.obsidian/plugins/`, and move the whole `angel-and-devil` folder into it (you should end up with `<vault>/.obsidian/plugins/angel-and-devil/main.js`).
   - macOS Finder hides `.obsidian`; press `Cmd` + `Shift` + `.` to show it. Create the `plugins` folder if it does not exist.
3. Press the reload icon next to "Installed plugins" and enable **Angel and Devil**.

### Install script (macOS / Linux, for developers)

Download the latest release directly into your Obsidian vault (`data.json` settings are preserved on updates). **It does not work on Windows.**

```sh
curl -fsSL https://raw.githubusercontent.com/koooyooo/angel-and-devil-obsidian/main/install.sh | sh -s -- /path/to/your/vault
```

To install a specific version, pass it as the second argument:

```sh
curl -fsSL https://raw.githubusercontent.com/koooyooo/angel-and-devil-obsidian/main/install.sh | sh -s -- /path/to/your/vault 0.2.0
```

Then in Obsidian: **Settings → Community plugins** → turn off **Restricted mode** if needed, and enable **Angel and Devil** (if updating, turn the plugin off and on again or reload Obsidian).

## Usage

1. You'll need a **Google account**. Get a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey) and enter it in **Settings → Angel and Devil**. Use **Check key** to confirm it works.
2. Open a note and press the 😇😈 button in the note header (or the ribbon icon, or the command **Angel and Devil: Start banter**). Select text first to banter about just that part.
3. Click / tap or press Space to advance, **Skip** to show everything, **Again** to regenerate, **Save to end of note** to append the banter as a quote block.
   - When the banter is over, you can **say one thing back** in the box below it. The Devil answers first and the Angel has the last word (one exchange, once per banter). Your line and their answer are included when you save; if you had already saved, the saved block is updated. The box can be hidden in the settings (**Show the reply box**).

### Recommended settings (full experience, higher cost)

By default, **Remember banters** and **Enable read aloud** are off to limit Gemini spend. For the full experience I use personally (voices + memory; **costs more**, especially TTS), turn on the circled options below. Keep **Confirm every time** on until you know your spend, and use a dedicated API key with a [spend cap](docs/api-key.md#recommended-key-hygiene).

<img src="docs/recommended-settings.jpg" width="575" alt="Recommended settings: Remember banters, Enable read aloud, Confirm every time, and Read aloud automatically" />

- **Remember banters** — after every banter (saving is not needed), both characters leave a memo and rewrite their overall impression of you. Later banters build on them and avoid repeating a point. Memory adds no extra Gemini calls; the memos come back with the banter itself. Another banter on the same note on the same day (for example **Again**) replaces that day's record. Everything is kept as ordinary notes in a vault folder (default `_angel_and_devil/`, configurable):
  - `history.md`: one line per note and day, with a link to the note.
  - `angel_memo_diary.md` / `devil_memo_diary.md`: each character's memos about diary notes (what happened, what they said, what to check next), written in that character's own voice; only the latest 10 are kept. Edit or delete them freely.
  - `angel_memo_content.md` / `devil_memo_content.md`: the same for other notes — articles, book notes, ideas (what the note was about, what it shows about your interests, what they said); the latest 10.
  - `angel_impression.md` / `devil_impression.md`: each character's overall impression of you, built from both kinds of notes in two aspects tagged `[Life]` (life & habits) and `[Mind]` (interests & thinking) and rewritten after every banter; the latest 3 versions are kept and the bottom one is used. Edit it to correct them (for example, "the empty task section is just my template").

  A banter uses the memos of its own kind only, so articles do not push your diary memos out; the impression is shared, so the pair can connect your day to what you have been reading, and the other way around. There is nothing to set up: a note counts as a diary entry when it matches the folder and date format of Obsidian's core **Daily notes** plugin, or, if Daily notes is turned off or not set up, when its file name starts with a date (`2026-11-12.md`, `2026-11-12 Thursday.md`). Set the property `angel-and-devil-kind` to `diary` or `content` to decide for a single note. Memos from earlier versions (`angel_memo.md`) are renamed to the diary memos automatically.
- **Enable read aloud** — adds a 🔊 button; the two voices and the characters reacting to them are much of the fun. Audio can cost more than text.
- **Confirm every time** — asks before each new Gemini TTS call (replays of the same banter use a local cache and make no request).
- **Read aloud automatically** — starts reading when the banter appears (you are still asked first while Confirm is on).

## Network use and privacy

- On your actions (start a banter, memory write after a banter, reply, or read aloud), data is sent to the **Google Gemini API** (`generativelanguage.googleapis.com`) using **your own API key**. There is no server of ours and no telemetry.
- When you start a banter, the note text (or your selection) is sent. Frontmatter and previously saved banter blocks are removed before sending. If the note contains vault photos, you are asked first; the images are sent only when you choose to read them.
- Memory (off by default) also sends each character's latest memos about notes of the same kind (up to 10 each) and current impression with the note. `history.md` is never sent. Memos and impressions are written as soon as a banter is shown.
- Replying to a banter sends the note, the banter, and your reply (plus the memos and impressions when memory is on) to the Gemini API once more.
- Read aloud (off by default) sends the generated banter text to Gemini TTS. Audio is kept in memory only.
- The API key is stored in **SecretStorage**, Obsidian's standard place for plugin secrets (requires Obsidian 1.11.4+, which is this plugin's minimum). Other installed plugins can still read it. Details: [docs/api-key.md](docs/api-key.md).
- Gemini API usage — especially TTS — may be billed to your Google account.
- Use a **dedicated** API key with a **spend cap** — see [Recommended key hygiene](docs/api-key.md#recommended-key-hygiene).

## Disclaimer

This plugin is provided **as is, without warranty of any kind**, as far as the law allows. The author is not liable for any damages arising from its use (see "No Liability" in [LICENSE](LICENSE)). In particular:

- **API costs are yours.** Requests are made with your own Gemini API key, and any charges from Google — especially for read aloud (TTS) — are billed to your Google account. Check [Google's pricing](https://aistudio.google.com/docs/pricing) and set a spend cap and budget alert (see [Recommended key hygiene](docs/api-key.md#recommended-key-hygiene)).
- **Keeping your API key safe is your responsibility.** The author is not liable for any damages or charges caused by a leaked or misused key. See [docs/api-key.md](docs/api-key.md).
- **Your notes are sent to Google.** When you start a banter, the note text (or your selection) is sent to the Gemini API and handled under Google's terms and privacy policy. If you allow photos, those images are sent too. Do not use the plugin on notes you must not share with a third party.
- **AI output can be wrong or uncomfortable.** The banter is generated by AI. It may be inaccurate, misread your note, or feel harsh — the Devil teases on purpose. It is entertainment, not professional advice (medical, mental-health, legal, financial, or otherwise).
- **Your notes are only changed when you ask.** The plugin writes to a note only when you press "Save to end of note". Keep backups of your vault as usual.
- **Age 18+.** The Gemini API Additional Terms require that API clients are not directed toward or likely to be accessed by anyone under 18. This plugin is for users aged 18 and over.
- **Third-party services may change.** Gemini models, voices, pricing, and APIs can change or stop without notice, which may break features.

## Development

```sh
npm install
npm run dev     # watch build -> main.js
npm run build   # type-check + production build
npm test        # unit tests (Vitest)
```

Copy or symlink `main.js`, `manifest.json`, `styles.css` into `<vault>/.obsidian/plugins/angel-and-devil/`, turn off restricted mode, and enable the plugin. Sample notes for manual testing are in `test/fixtures/notes/`.

The persona prompts in `src/characters/<id>/persona.md` come from the CLI / Agent Skill version, [dot-agent-angel-and-devil](https://github.com/koooyooo/dot-agent-angel-and-devil) (`skills/angel-and-devil-note/references/`).

## License

[PolyForm Shield 1.0.0](LICENSE) — Copyright 2026 koooyooo.

You may use, change, and share this plugin for **any purpose, including at work and in companies**. What you may not do is provide a product that **competes** with this plugin, or with a product the author provides using it (for example, selling a copy of it or hosting it as a paid service). See [LICENSE](LICENSE) for the exact terms.

The persona prompts in `src/prompts/` are by the same author and are covered by this license in this repository.
