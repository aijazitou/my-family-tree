# Project context

Current state and open items only. Rules are in `PROJECT_RULES.md`.

## Current state (28 December 2026)

Stage 2 (Gmail sign-in) written; to be deployed and checked. New repository on GitHub for free testing, with its own Worker and database. The existing family tree app and repository stay as they are.

## Stages

1. Plan and documents (done).
2. Repository, Worker, database and Gmail sign-in (checking). Deploys from GitHub; dashboard only.
3. Create one tree, import a data file and view it.
4. Editing, including "Allow adding parents".
5. "My trees" page and access tests.
6. Share link and admins.
7. Website owner page and "Contact us".

## Testing

- The first test tree imports the existing data file with "Allow adding parents" off. Raise its people limit first if it has more than 100 people.

## Open items

- Confirm the proposed values in `PROJECT_RULES.md`: admin daily limits, link expiry default, who sees years.
- Choose the contact method: new email address or WhatsApp Business number.
- `RULES_PEOPLE.md` from the existing project is needed before stages 3 and 4.
- Before public launch: move off GitHub Pages after checking the new host's terms.
