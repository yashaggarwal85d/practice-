# Question bank format

Every domain is one JSON file in `data/domains/<id>.json`, listed in `data/domains/index.json`.
Import new files from **Settings → Import questions** in the app, or add them to the repo directly.

When you import, the app merges by id:

- A test with a new `id` is added. A test with an existing `id` is updated.
- Inside a test, a question with an existing `id` is replaced, and a new `id` is appended.

You can import any of three shapes:

| Shape | Looks like | Use it to |
|---|---|---|
| Domain | `{ "id", "name", "tests": [...] }` | Create a domain or add several tests at once |
| Test | `{ "id", "title", "questions": [...] }` | Add or update one test in a domain you pick |
| Questions | `[ {...}, {...} ]` | Add a new test made of these questions |

## Domain

```json
{
  "id": "apc-written",
  "name": "APC Written Assessment",
  "icon": "🩺",
  "color": "#7cc2c7",
  "order": 1,
  "description": "Markdown allowed.",
  "defaults": { "passPercent": 65, "negativeMarking": 0, "durationMinutes": 30 },
  "tests": [ ... ]
}
```

## Test

```json
{
  "id": "paper-1",
  "title": "Paper 1",
  "description": "Optional, markdown.",
  "durationMinutes": 120,          // 0 or missing = untimed
  "passPercent": 65,               // optional, overrides domain default
  "negativeMarking": 0.25,         // marks lost per wrong auto-graded answer
  "shuffle": false,                // default for the "Shuffle order" toggle
  "shuffleOptions": false,         // shuffle MCQ options (not recommended with "All of the above")
  "cases": [                       // optional shared stems: clinical cases, reading passages
    { "id": "c1", "title": "Case 1", "text": "Markdown…" }
  ],
  "questions": [ ... ]
}
```

Questions that share a `"case": "c1"` show the case above them and stay together when shuffled.

## Questions

Common fields:

| Field | Required | Notes |
|---|---|---|
| `id` | yes | Unique within the test. Keep it stable so history keeps matching. |
| `prompt` | yes | Markdown. Code blocks, tables and `___` blanks render nicely. |
| `type` | no | Inferred if missing. See below. |
| `topic` | no | Drives the per-topic analysis. |
| `difficulty` | no | `easy`, `medium`, `hard`. |
| `marks` | no | Default 1. |
| `case` | no | Id of a case in the test. |
| `explanation` | recommended | Markdown, shown in the answer key. |

### `mcq`: single correct answer

```json
{ "id": "q1", "prompt": "…", "options": ["A text", "B text", "C text", "D text"], "answer": "B", "explanation": "…" }
```

`answer` can be a letter (`"B"`), a 0-based index (`1`) or the exact option text.
Options can also be objects with a per-option rationale: `{ "text": "…", "why": "Shown in the answer key" }`.

### `multi`: choose all that apply

```json
{ "id": "q2", "type": "multi", "prompt": "…", "options": ["…", "…", "…", "…"], "answer": ["A", "C"] }
```

All-or-nothing scoring.

### `truefalse`

```json
{ "id": "q3", "type": "truefalse", "prompt": "…", "answer": true }
```

### `short`: typed answer

```json
{ "id": "q4", "type": "short", "prompt": "…", "accept": ["decision", "a decision"] }
{ "id": "q5", "type": "short", "prompt": "2^10 = ?", "accept": ["1024"], "tolerance": 0 }
```

Matching ignores case, extra spaces and a trailing full stop. Add `"caseSensitive": true` if needed.
With `tolerance`, numeric answers within ± tolerance count as correct.

### `code`: SQL, Rust, DSA and other code

```json
{
  "id": "sql1", "type": "code", "language": "sql", "marks": 2,
  "prompt": "…",
  "starter": "SELECT …",
  "reference": "Reference solution",
  "rubric": ["Point 1", "Point 2"],
  "explanation": "…"
}
```

`type: "sql"`, `"rust"` or `"dsa"` also work as shorthand for `code` with that language.

### `essay`: system design and written answers

```json
{
  "id": "sd1", "type": "essay", "marks": 5,
  "prompt": "Design a URL shortener…",
  "reference": "Model answer (markdown)",
  "rubric": ["Estimates", "API", "Data model", "Scaling"]
}
```

Aliases: `design`, `system-design`, `long`, `text`.

`code` and `essay` answers are **self-graded**. After you submit, compare with the reference, tick the rubric points you covered, and choose *Missed*, *Partly* or *Nailed it*. The score updates and re-syncs.

See [`examples/coding-and-design.json`](examples/coding-and-design.json) for a complete example of every type.

## History files

Sessions are committed to `data/history/<domain-id>.json`:

```json
{
  "domainId": "apc-written",
  "updatedAt": "…",
  "summary": { "attempts": 12, "averagePercent": 71.5, "bestPercent": 88, "timeSpentSec": 9000, "…": "…" },
  "attempts": [
    {
      "id": "…", "testId": "sample-paper-a", "title": "…", "mode": "test",
      "startedAt": 1765980000000, "finishedAt": 1765981800000, "durationSec": 1800,
      "score": 12, "maxScore": 16, "percent": 75,
      "counts": { "correct": 12, "wrong": 3, "skipped": 1 },
      "questions": [ { "testId": "…", "qid": "c1q1", "tp": "Musculoskeletal", "r": 1, "st": "correct", "sc": 1, "mx": 1, "t": 74 } ]
    }
  ]
}
```

`r` is your response (option index, list of indices, or text), `st` the status, `t` seconds spent.

## Mock exam domains (IELTS Academic)

A domain with `"kind": "mock"` lists full-length mock files instead of `tests`:

```json
{ "id": "ielts-academic", "kind": "mock", "engine": "ielts",
  "mocks": [ { "id": "ielts-academic-mock-01", "number": 1, "title": "Mock 1",
               "file": "data/mocks/ielts-academic/ielts-academic-mock-01.json", "topics": ["…"] } ],
  "tests": [] }
```

Each mock file uses the IELTS mock JSON format (sections `listening`, `reading`, `writing`,
`speaking`; question groups with `template` / `table` / `options` / `visual`). To add a mock,
drop the file in `data/mocks/ielts-academic/` and add an entry to `mocks`. The app runs the
sections in order, reads the Listening script aloud with the device's voices, marks Listening and
Reading with the file's band tables, and lets you band Writing and Speaking against the model
answers. Attempts are saved to `data/history/ielts-academic.json` with `mode: "mock"`.

APC mocks use `"engine": "apc"` on the `apc-written` domain, with files in `data/mocks/apc-written/`
(`papers[].cases[].questions[]`, keyed `options`, `correct_option`). `openQuestions` maps a
question id to a note shown in the answer key while that answer is still under review.

Mock-style multiple-choice questions also work in ordinary domains:
`question_id`, `options: [{ key, text, is_correct, explanation }]`, `correct_option`,
`short_explanation` / `expert_explanation`, and cases that hold their own `questions`
are all understood.
