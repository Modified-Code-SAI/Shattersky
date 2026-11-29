# Shattersky art archive

This branch keeps a full copy of the Shattersky art work folder from the art PC
(`C:\GameDev\projects\shattersky\art`). It was saved on 29 November 2026, before that folder
was cleared off the PC to free space for other work. Please do not delete this branch.

It is not part of the game. Nothing here is built, tested or published: the game lives on
`main`. This branch shares no history with `main`, so it never makes the game site bigger,
and the automatic checks do not run on it.

## What is in it

| Path            | What it is                                                                     |
| --------------- | ------------------------------------------------------------------------------ |
| `art/`          | The whole art folder, file for file: 1,730 files, 1.82 GB.                     |
| `manifest.json` | Every file's size and SHA-256 fingerprint, as it was on the PC.                |
| `README.md`     | This note.                                                                     |

Inside `art/` are the concept pictures, the models (raw and web-ready), the rigs, the
textures, the style frames and renders, the scripts that build everything, and the work files
in between. `art/README.md` is the art folder's own guide: what each folder holds and how to
rebuild the art from nothing.

Three things to know:

- **A few text files were cleaned.** 21 text files had the PC's user name or a GitHub login
  inside (lines of logs, and saved pull request texts). Here those words are replaced by
  `<user>` and `<removed>`. `manifest.json` lists them under `redacted`, with both
  fingerprints. Nothing else was changed.
- **The ComfyUI pictures are not stored twice.** The PC's `C:\GameDev\apps\comfyui\output`
  folder held 113 Shattersky pictures that were exact copies of files in `art/concepts` and
  `art/style/targets`. `manifest.json` lists each one under `comfyui_output_copies`, with the
  art file it equals.
- **The game's code is not here.** The PC's copy of the game repository
  (`C:\GameDev\projects\shattersky\repo`) was already all on GitHub, on `main`.

## How to get it back

On a computer with git, this downloads only the archive and not the game:

```bash
git clone --single-branch --branch claude/project-thread-evhgwy https://github.com/Modified-Code-SAI/Shattersky.git shattersky-art
```

Then copy the `art` folder inside it to `C:\GameDev\projects\shattersky\art`.

To clone the game without this archive, use `--single-branch` too:
`git clone --single-branch https://github.com/Modified-Code-SAI/Shattersky.git`.

## Licences

The art's sources and licence terms are in `art/docs/licences-art.md`, and for everything in
the game in `docs/licences.md` on `main`. Read the Hunyuan3D-2 terms there before any
commercial release.
