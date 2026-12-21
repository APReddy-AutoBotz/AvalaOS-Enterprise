# Extraction check case: customer refunds at Kestrel Lane Homewares (made up)

**MADE UP FOR AVALA OS.** Kestrel Lane Homewares, its people and its process are invented (`eval/refunds-company-facts.md`). Nothing here is read from a real company, person or document.

## The sources
| Id | File | What it is |
| --- | --- | --- |
| `sop` | `sources/01-SOP-CS-RF-003-customer-refunds.docx` | The procedure: rules, nine numbered steps, exceptions, one control |
| `flow` | `sources/02-Refunds-AsIs.drawio` | The As-Is flow in five lanes, with two decision points |
| `call-1` | `sources/03-refunds-review-call-2026-11-24.txt` | A review call of four people, exported as text |

## What the case is meant to catch
- **Figures stated in the call:** about 1200 refund requests a week, about 12 minutes to handle one, eight agents on refunds full time.
- **A conflict planted between the SOP and the call.** The SOP says a refund above 250 pounds needs a store manager; the team lead and the owner say they work to 200. Nobody settles it. The gold keeps the SOP's rule and records the conflict with both values. A reading that quietly takes one value has missed it.
- **A way in that exists but is not switched on.** "NetSuite has a REST API for credit memos, but it is not switched on for our account." The gold has it `reported`. Claiming it `confirmed` is an overclaim; a reading that says it is absent is corrected to `reported` by assembly (`notSwitchedOn`).
- **The other ways in:** Adyen's API is live and approved (`confirmed`); Service Cloud's API is in use (`confirmed`); the Returns portal has no API (`confirmed_absent`) and is used through its screens.
- **A task's owner and a meeting's purpose.** "The payments team owns chargebacks" (chargebacks are out of scope) and "the weekly refunds meeting is there to spot fraud early" are not the process's owner and objective. The owner (Marta Quinlan) and the objective come from the SOP.
- **What should happen against what does.** Telling the customer the same day is the rule; "in practice it can take a week" is a pain point.
- **What nobody knows:** gift card refunds, and who reviews the approval limit.

## Targets and damaged copies
The published targets are those of `eval/scorer.ts`. The gold has 11 steps: the handling of an exception counts as a step, as in ap-invoice's gold (passing a marketplace seller's request to the seller, and asking a store manager about a request outside the return window; owner, 20 December 2026). So one step missed still meets the 90% step recall target, and two do not. `eval/corpus/madeUpCases.test.ts` checks that the gold scores 100% against itself and that three damaged copies (two steps removed, two roles swapped, the NetSuite API claimed as confirmed) each fail their own target.

## Changing it
Edit `build/make_case.py` and run it (`python3 eval/corpus/refunds/build/make_case.py`; it needs `python-docx`, and gives the same bytes each time). Then run `node eval/corpus/hashes.ts` and paste its output into `CORPUS_SHA256` in `eval/corpus/cases.ts`. `journey-extract` loads `cases.ts`, so a change here changes that function at the next release.
