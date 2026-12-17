# Grove · Practice

A calm, mobile-first practice and test site. Timed tests, instant-feedback practice, an answer key with
detailed explanations, and history plus analysis for every domain, all saved back to this repo.

No build step: plain HTML, CSS and JavaScript modules, hosted on GitHub Pages.

## What it does

- **Domains** hold question banks (`data/domains/*.json`). Starting with *APC Written Assessment* and *Superior English Test*.
- **Exam mode**: countdown timer, question navigator, flags, swipe between questions, auto-submit when time runs out.
  An unfinished timed test survives a reload or iOS closing the tab.
- **Practice mode**: check each answer as you go. *Quick 10*, *Review mistakes*, or a custom session by topic or unseen questions.
- **Results**: animated score, pass mark, per-topic breakdown, and a full answer key with explanations, filterable by wrong, skipped or flagged.
- **Question types**: single and multiple choice, true/false, short answer, code (SQL, Rust, DSA) and written / system design with a model answer and rubric for self-grading. See [docs/QUESTION_FORMAT.md](docs/QUESTION_FORMAT.md).
- **Analysis per domain**: average, best, accuracy, bank coverage, score trend, weakest topics, time spent, streak and 4-week activity.
- **Sync**: history is kept on the device and committed to `data/history/<domain>.json` with a GitHub token, so every device sees the same history.
- **Import**: add a JSON file from the app. It merges into an existing domain or creates a new one, and commits it.
- Installable to the iPhone home screen (Share → Add to Home Screen), dark nature theme, respects *Reduce Motion*.

## Setup

1. **Enable GitHub Pages**: *Settings → Pages → Build and deployment → Source: GitHub Actions*.
   The workflow in `.github/workflows/pages.yml` publishes the site on every push to `main`.
2. **Create a token**: [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new),
   *Repository access: Only select repositories → this repo*, *Permissions → Contents: Read and write*.
3. Open the site → **Settings** → paste the token → **Save & test**. Do this once on each device.

The token is stored only in that browser's local storage. It is never committed.

> This repository is public, so committed history and question banks are publicly readable.
> Make the repo private if you'd rather keep them to yourself. Pages on private repos needs a paid GitHub plan.

## Run locally

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

## Layout

```
index.html            app shell
css/app.css           theme and animations
js/app.js             router and views
js/questions.js       question types: normalise, grade, render
js/store.js           banks, history, analytics, sync
js/github.js          GitHub Contents API client
data/domains/         question banks (+ index.json)
data/history/         synced sessions per domain
docs/                 question format and examples
```
