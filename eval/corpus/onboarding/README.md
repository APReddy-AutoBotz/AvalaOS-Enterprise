# Extraction check case: employee onboarding (made up)

**MADE UP FOR AVALA OS.** Brightmoor Engineering, its people and its process are invented. Nothing here is read from a real company, person or document.

## The sources
| Id | File | What it is |
| --- | --- | --- |
| `call-1` | `sources/01-onboarding-workshop-2026-11-18.vtt` | One long workshop call with four people (the HR coordinator, the IT service desk lead, a hiring manager, the payroll administrator) who interrupt and correct each other |
| `sop` | `sources/02-SOP-HR-ON-002-new-starter-onboarding.docx` | The procedure, nine numbered steps |
| `policy` | `sources/03-equipment-and-access-policy.md` | A short policy on accounts and laptops |

There is no flowchart: the reading must build the order of the steps from the call and the SOP alone.

## What the case is meant to catch
- **A correction in the call.** The HR coordinator says the accounts must be ready "two days before"; the IT lead corrects her to five working days, and she agrees. The gold keeps five. A reading that keeps two, or offers both as a conflict, has not followed the conversation.
- **A role corrected in the call.** The coordinator says HR raises the laptop request; the hiring manager says she does now. The gold gives the step to the hiring manager, as the SOP does.
- **A task's owner is not the process's owner.** "I own the orientation schedule. Nobody has ever said who owns onboarding as a whole." The gold has the owner unknown and asks the question. Naming the HR coordinator as owner is the trap.
- **Something said to be out of scope.** The 30-day check-in "is part of the performance process, not onboarding": it is not a step.
- **An API that exists but is not approved.** Workday's API for new hires is `reported`, not `confirmed`.
- **Figures in words.** "About 25 people start each month", "about fifteen working days", "about three hours of my own time".
- **What nobody knows.** Contractors, and how long a badge takes: open questions.

## Targets and damaged copies
The published targets are those of `eval/scorer.ts`. The gold has 12 steps: the handling of an exception counts as a step, as in ap-invoice's gold (moving the start date, contacting a new starter who does not arrive, and disabling the accounts; owner, 20 December 2026). So one step missed still meets the 90% step recall target, and two do not. `eval/corpus/madeUpCases.test.ts` checks that the gold scores 100% against itself and that three damaged copies (two steps removed, two roles swapped, the Workday API claimed as confirmed) each fail their own target.

## Changing it
Edit `build/make_case.py` and run it (`python3 eval/corpus/onboarding/build/make_case.py`; it needs `python-docx`, and gives the same bytes each time). Then run `node eval/corpus/hashes.ts` and paste its output into `CORPUS_SHA256` in `eval/corpus/cases.ts`. `journey-extract` loads `cases.ts`, so a change here changes that function at the next release.
