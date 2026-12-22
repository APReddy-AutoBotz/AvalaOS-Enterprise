# The user guide, brought to the twenty-seventh release: changes ready to paste

Written on 22 December 2026 by the third chat for the guide chat and the owner, in the form of the owner's project note on releases 24 and 25. It gives, chapter by chapter, the text to add or change for **releases 26 (20 December 2026) and 27 (21 December 2026)**.

- **The guide is not in this repository.** It is the document "Avala OS user guide", kept in the owner's project. This file holds only the changes to paste into it. Chapter numbers are the guide's own.
- **Words in quotation marks are the screen's own**, copied from the code that is live. The rest is the guide's own text, for the owner to approve.
- **Both releases are live.** The board's own columns were switched on a day after release 26, on the evening of 21 December 2026.
- **Seen on a screen, in the demo:** the board's Columns, the payback lines, the recorded sample call and the homepage. The parts not seen are listed at the end.

---

## Through the whole guide

**The line under the title:** "Last checked against the twenty-seventh release (21 December 2026)."

## "What is new", at the top of the guide (add above the twenty-fifth release's line)

> - **Twenty-seventh release, 21 December 2026:**
>   - a payback worked out without a running cost is marked provisional, and "No payback" shows when the savings do not cover the running cost;
>   - a recorded sample call in the demo;
>   - a new homepage, where you can follow one requirement from its source to its test.
> - **Twenty-sixth release, 20 December 2026:**
>   - your team's own columns on the Delivery board (switched on 21 December);
>   - an address that does not exist says so;
>   - different ways into one application are no longer listed as a conflict;
>   - notes with one speaker per line are quoted line by line.

## Start here

### Add before "Signing in"

> **Before you sign in.** The homepage at avalaos.com explains the product on a made-up invoice process. Three parts are worth knowing:
>
> - **The product tour** shows the five stages: Assess, Validate, Assemble, Launch and Audit. Pick a stage, or press **Play the tour**. It does not move until you do. Press a picture (**Open larger**) to see it at a size you can read.
> - **Is it worth the investment?** (**Payback** in the menu) works one example through, with figures typed in to show the arithmetic. Chapter 6 says how to do the same for your own process.
> - **Follow one requirement from source to delivery** takes the sample's rule on duplicate invoices through five steps: the procedure's words, the business requirement, the functional requirement, the choice of automation and the test. Each step opens the demo's document with the row marked. **Back to the example**, in the bar at the top, returns you to the five steps.
>
> **Explore the invoice sample** opens the demo. Try anything there; nothing is saved.

### Signing in: replace the sentence on invitations with

> **Sign-up is by invitation.** Use the email address your invitation was sent to. The form for a new account says so, and offers **Book a walkthrough** or **explore the invoice sample** if you have no invitation.

### Add at the end of the chapter

> **If a page says "This page does not exist".** The address may be mistyped, or the page may have moved. The page has links to the homepage, **My work** and the demo.

## 1. My work

### Add to "What you see", after "Needs you"

> A process that has no steps yet asks its analyst to "Add sources and start the process model". Its approver is not asked to approve it until there are steps.

## 3. On every process

### The questions: add after "A disagreement is listed once, under Conflicts"

> **Several ways into one application are not a conflict.** If one source says an application is reached through its screens and another says it has an API, both are kept as ways in. It is a conflict only when the sources disagree about the same way in, and then the values are in plain words: "can be used", "exists, not confirmed for use", "not available" or "not known".

## 4. Sources

### Add after the list of files that are read

> **Notes with one speaker per line.** In a text file (.txt), when two or more lines of a paragraph begin with a name and a colon ("Meera: …"), each speaker's line is a passage of its own. A quote then points to the line it came from.

## 6. Assessment

### "Benefit and payback": replace its line under "Result" with

> - **Benefit and payback**: worked out only from figures you enter. See "Working out the payback" below.

### Add after "What happens next", as a part of its own

> ### Working out the payback
>
> **What it is for.** It turns the hours the automation could take into money, and says how soon the build could pay for itself.
>
> **What to do.** Under **Benefit and payback**, enter the **Currency**, the **Cost of an hour of this work**, the **Build cost, once** and the **Running cost a year** (licences, hosting, support). Press **Save figures**.
>
> **Always enter the running cost.** If it costs nothing to run, enter 0. If you leave it blank, the payback is still worked out, but it is marked: "Provisional: no running cost is entered, so it counts as zero. Enter it, or 0 if there is none." The real payback will be longer if there is a cost. **Net over 3 years** is marked in the same way: "Provisional: without the running cost a year."
>
> **When it does not pay back.** If the running cost is as much as the savings or more, there is nothing to earn the build cost back from. The screen says: "The savings do not cover the running cost."
>
> **When only part of the range pays back.** Where the hours are a range, the payback can read, for example, "14 months at best", with "At the low end of the hours the savings do not cover the running cost."
>
> **The same result elsewhere:**
>
> | Where | No running cost entered | The savings do not cover the running cost |
> |---|---|---|
> | Processes, **Portfolio**, the Payback column | The months, with "Provisional" under them | "No payback" |
> | The assessment report | The months, with the whole "Provisional: …" line | "No payback: the savings do not cover the running cost." |
> | The BRD, under Benefits | The months, with "(provisional: no running cost entered)" | "No payback: the savings do not cover the running cost" |
>
> In the Portfolio, "No costs" means that the payback cannot be worked out yet: the hours, the cost of an hour or the build cost is missing.

## 11. Delivery board

### "What you see": replace the first bullet with

> - Six columns to start with: **To do**, **In progress**, **In review**, **Testing**, **Ready for release** and **Done**. Work that is **Blocked** or **On hold** is listed above its lane, as **Not moving**. Your team can set its own columns (see "Your team's own columns" below).

### "What you see": in the last bullet, add **Columns** after **Export**

### Add after "What to do", as a part of its own

> ### Your team's own columns
>
> **What it is for.** Each board can have columns named as your team works, for example "With the vendor" or "Accepted by the business". Until you set them, a board has the usual eight: the six above, Blocked and On hold.
>
> **Who can do it.** Anyone who can change the board. Approvers and Viewers do not see the button.
>
> **What to do.**
>
> 1. On the board, press **Columns**. The window lists the board's columns in order.
> 2. Type over a name to change it.
> 3. Choose each column's **kind**. This is the part that matters: only the kind decides what Avala OS counts.
> 4. Use the arrows to put the columns in order. New work goes to the first one, so it must be a "Not started" column.
> 5. Press **Add a column** for a new one. It starts as "Started, not finished"; change the name and the kind.
> 6. Press **Save columns**. The board says "The columns of … are saved."
>
> | Kind | What it means for the counts |
> |---|---|
> | "Not started" | Waiting. New work arrives in the first of these. |
> | "Started, not finished" | Counts towards the cycle time. |
> | "Done: counts as finished" | Counts as done in the lane's progress, the sprint, the burndown, My work and Ask Avala. You can have more than one. |
> | "Held: neither started nor finished, shown apart" | Not drawn as a column. Its work is listed above the lane, as **Not moving**. |
>
> **A column is retired, never deleted,** because the board's history names it. **Retire** can be pressed once the column holds no work; until then it says, for example, "Holds 3 items: move them first". The number includes epics, so it can be higher than the number above the column. A retired column is listed at the foot of the window, with **Bring back**. A column you have just added and not saved has **Remove** instead.
>
> **What a board needs.** At least two columns, and at most 12 at a time (30 with retired ones). The first must be "Not started", and at least one must count as done. Each column needs its own name, of at most 40 characters. If something is missing, the window says what, and nothing is saved.
>
> **What changes with your columns.**
>
> - **The history** of an item shows each column by the name it has today.
> - **The burndown and cycle time** read every day by the column's kind today. If you change a column's kind, past days are counted by the new kind too. The sprint says so.
> - **Import from Jira** puts an item in your column of the same name. If there is none, it goes by what the status means in Jira. If nothing fits, it goes to the first column, and the import says so before you add anything.
> - **Export:** the Jira file carries your columns' names as the status. The Azure DevOps file carries them as tags, except for work not started.
> - **My work and the weekday email** leave out items in a column that counts as done.
>
> Columns belong to one board. Changing them on one board changes no other.

## 13. A call with the people who know

### Add after "Where it starts"

> **See one first, in the demo.** The demo has a recorded sample call: a made-up call about the invoice process with its AP Manager. It shows the panel and the review at work, and it uses no AI.
>
> 1. In the demo, open the invoice process and press **Answer them**. In **Close the gaps**, press **Play a recorded call**, beside **Prepare a call**. The demo's own **Prepare a call** offers it too, under "See the assistant at work on this sample".
> 2. The briefing opens as it would before a real call. Press **Play the recorded sample call**.
> 3. Press **Next note** to bring in the notes one at a time. There are six. Watch **Ask next** change, and **Found in your notes** and **Raised from your notes** fill.
> 4. After the last note, press **End the call and review**. Tick what you would keep.
>
> Every screen of it says that it is made up, that nothing is read by the AI and that nothing is saved. There is no Save. **Play it again** starts from the briefing, and **Back to the sample** returns to the process's questions.

---

## Pictures

**New. All of them can be taken in the demo, signed out:**

- the board's **Columns** window, with one column of the team's own;
- a board with that column on it;
- **Benefit and payback** with the "Provisional" line;
- the Portfolio with "Provisional" under a payback;
- the recorded call's panel at note 4 of 6, where a question is raised from a note;
- the recorded call's review;
- the homepage's five steps, and the BRD row it marks;
- the page for an address that does not exist.

**Retake:**

- the Delivery board (the **Columns** button is new);
- the questions of the sample process (**Play a recorded call** is new, in the demo only);
- the form for a new account (its line on invitations).

## Nothing to add for these

- The Processes list keeps each process's name readable at every width.
- Changes to how a reading treats a flowchart's last task and work done by email. The guide does not go into this detail.
- Faster pages, page-load measures and other work a person does not see.

## Not seen on a screen for this note

- The form for a new account, the page for an address that does not exist, and My work's line for a process with no steps. Their words come from the code.
- Import from Jira and the two export files on a board with its own columns. The rules come from the code and its tests.
- My work and the weekday email for a person whose item is in a team's own done column.
- The payback on a real process. The figures typed in the demo were made up.
