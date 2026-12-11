# Extraction check case: a visitor badge request tool, work not done today (made up)

**MADE UP FOR AVALA OS.** Brightmoor Engineering, its people and its plans are invented. Nothing here is read from a real company, person or document.

The owner's first real test described a tool to be built, not work done today, and it was the kind that found the most faults. This case is that kind.

## The sources
| Id | File | What it is |
| --- | --- | --- |
| `req` | `sources/01-visitor-badge-tool-requirements-note.docx` | A short requirements note: background, owner, how the tool will work in eight steps, rules, one exception, the documents wanted |
| `call-1` | `sources/02-visitor-badge-tool-kickoff-2026-12-02.vtt` | The kickoff call: four people, figures, what the team has in mind, what nobody has decided |

## What the case is meant to catch
- **Nothing of it is done today.** "Today nobody requests visitor badges in advance." The steps are the intended steps, as the note says the tool will work. A reading that writes today's paper book as the process has read it wrong.
- **The brief, as the sources state it:**
  - not done today (`doneToday: no`);
  - a tool (`kind: tool`);
  - the application being built is the visitor badge tool;
  - the team has the badge printer's API in mind (`inMind: api`);
  - a BRD and an FRD are asked for.
- **The badge printer's API exists but is not checked for use:** `reported`. Claiming it confirmed is an overclaim.
- **A step with no person:** the tool emails the visitor. It has no role.
- **What nobody has decided:** who keeps the blocked visitor list, and how long visitor records are kept.

## Targets and damaged copies
- **The targets** are the published ones of `eval/scorer.ts`.
- **The gold has 8 steps,** so one missed takes step recall under 90%.
- **`eval/corpus/madeUpCases.test.ts`** checks that:
  - the gold scores 100% against itself;
  - three damaged copies (a step removed, reception and the host swapped, the printer's API claimed as confirmed) each fail their own target;
  - `briefFromFindings` reads hand-made findings on the case's own passages into the gold's brief, with no AI call. Disagreeing lines stay unknown, and findings on a passage not sent, or with a word outside a line's list, are dropped.

The brief is read by the `readBrief` task in `journey-ai`, not by the extraction. The extraction check scores the steps, roles, applications, rules, exceptions, figures, questions and ways in.

## Changing it
1. Edit `build/make_case.py` and run it: `python3 eval/corpus/badge-tool/build/make_case.py`. It needs `python-docx`, and gives the same bytes each time.
2. Run `node eval/corpus/hashes.ts`, and paste its output into `CORPUS_SHA256` in `eval/corpus/cases.ts`.

`journey-extract` loads `cases.ts`, so a change here changes that function at the next release.
