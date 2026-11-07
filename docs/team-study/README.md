# Team view study

Two static variants of the Team view (docs/team-host.md, section Surface). The sample data is made up. `gen.py` writes the HTML, and `shoot.mjs` takes the screenshots headless in WSL (`STUDY_PORT` picks the port of a local server rooted at the repo).

## Variant A, people and plans side by side

- On the left, one glass card per person, with each agent nested under them on a hairline branch: task, project, current tool and state.
- On the right, plans grouped by status (idea, planned, doing, blocked, done), with owner, project and comment count.
- Team settings opens as a side sheet with the instructions every agent loads, the invites and the members with their roles.

## Variant B, presence strip over plan lanes

- Across the top, one compact glass card per person with their running agents.
- Below it, five status lanes, one per plan status, with a card per plan.
- Same side sheet as A.

Neither variant has MonoCode's flat session list or tab strip. Both use the Canopy mark per person in its own color and the glass kit.

## Checks (headless Chromium in WSL, dark, scale 1)

| Shot | Smallest text | Dimmest primary text | Font |
|---|---|---|---|
| A and B at 1712x1000, 2560x1440, and the sheet at 1712x1000 | 11.5 px, none under | rgb(234, 239, 235) = #eaefeb | IBM Plex Sans loaded |

Shots: `shots/variant-a-1712x1000.png`, `shots/variant-a-2560x1440.png`, `shots/variant-a-1712x1000-sheet.png`, `shots/variant-b-1712x1000.png`, `shots/variant-b-2560x1440.png`, `shots/variant-b-1712x1000-sheet.png`.
