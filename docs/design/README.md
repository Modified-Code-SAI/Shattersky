# The Shattersky design

These five files are the design of the game, copied out of the design document
so that every thread can read them next to the code.

| File | What it covers |
| --- | --- |
| [overview.md](overview.md) | The pitch, how a match plays, and the decisions Austin made |
| [genre-research.md](genre-research.md) | How base-raiding games work, and what Shattersky takes and changes |
| [game-design.md](game-design.md) | The full design for version 1.0: islands, units, Paragons, raids, scoring |
| [technical-plan.md](technical-plan.md) | The stack, the architecture, hosting and the risks |
| [build-plan.md](build-plan.md) | The milestones and the workstreams |

## Where this comes from

The source of truth is the design document "Game design document and technical
plan": https://claude.ai/artifact/ACHdD4bPvw56F8MPVwMTbY

These files are a copy of its five tabs, taken on 28 November 2026 (UTC), after
Austin's answers of 27 November 2026 were written into it. The text is unchanged,
with two exceptions:

- The document's three diagrams (the match flow, the architecture and the
  roadmap) cannot be copied as pictures, so each is written out as a table in the
  place where it stood.
- This repository is public, so three lines about the owner's own PC, cloud
  credits and subscription are left out of `technical-plan.md`. Each gap is
  marked where it stood. The design document still has them.

If the design document changes, change these files to match, in the same pull
request as the code that follows the change. Do not edit them on their own: a
design decision is Austin's to make, and it is recorded in the document first.

The formatter and the linter leave this folder alone.
