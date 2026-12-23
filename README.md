# portfolio-chatbot-backend

The API behind [nehalalaa.com](https://nehalalaa.com): an AI agent that can act on the page, a mock
interviewer, and a designer that turns a sentence into a workflow. It runs on Vercel functions with Groq models, and Claude as an optional backup.

The site's code is in [nehal404.github.io](https://github.com/nehal404/nehal404.github.io), and the problems
I hit on the way are in its [lessons learned](https://github.com/nehal404/nehal404.github.io/blob/main/docs/LESSONS.md).

## Run your own

You need Node 18 or newer, a free [Groq](https://console.groq.com) key and a [Vercel](https://vercel.com) account.

```bash
git clone https://github.com/nehal404/portfolio-chatbot-backend.git
cd portfolio-chatbot-backend
npm install
cp .env.example .env.local     # add your Groq key
npx vercel dev                 # try it locally
npx vercel deploy --prod       # put it online
```

Then:

1. Rewrite `SYSTEM_PROMPT` in `api/chat.js`. It holds facts about me, so your agent would introduce the wrong person.
2. Add the same variables in Vercel, with your site's address in `ALLOWED_ORIGINS`.
3. Connect Upstash Redis, so the daily limits really hold.

## What each route does

| Route | What it does |
|---|---|
| `POST /api/chat` | "Ask about Nehal": streams answers grounded in the facts in `SYSTEM_PROMPT`. |
| `POST /api/interview` | Mock interview: `analyze` (CV → profile + 3 predicted job profiles), `turn` (next interviewer message), `report` (rubric scores). |
| `POST /api/design` | Automation designer: `design` (a task in words → a workflow the site draws on a chalkboard), `break` (a visitor's "what if…?" for one step → how the automation copes). |
| `POST /api/contact` | A visitor's message to Nehal → email (Resend) and a Google Sheet row. |
| `GET /api/health` | Health check. |

## How the interview works

- **Scoring:** the CV is matched against 72 job profiles (24 fields × 3 levels, `api/_lib/jobs.js`), scored with weights chosen for this demo: experience 30, required skills 30, education 15, domain years 15, preferred skills 10. There are soft gates for low skill match and short experience; nothing is a hard cutoff.
- **Question order:** the order (`PLAN` in `api/interview.js`) lives in code. The model only sees the current question's intent. It judges whether one follow-up is needed and phrases the next question. The one-follow-up cap is enforced in code.
- **Report:** scores six rubric dimensions from the transcript only, and always defers the decision to a human recruiter.
- **Privacy:** the site strips emails, phone numbers and links before sending. CV text and answers are not stored or logged.

## How the automation designer works

- **Building blocks:** the model may only use the ~40 steps in `api/_lib/catalog.js` (an enum in a strict JSON schema), so every design can be drawn and maps to real n8n nodes.
- **Checked in code:** one trigger, no loops, everything reachable, decisions with two labelled branches, and a sample run that follows real edges (`check()` in `api/design.js`). Small problems are fixed in code; anything else goes back to the model once.
- **Numbers:** hours saved are computed on the site from `roiInputs`, never by the model.
- **Language:** Arabic tasks get Egyptian Arabic designs; the site draws them right to left.
- **Privacy:** emails, phone numbers and links are stripped before the model sees the task; nothing is stored.
- **Eval:** `node scripts/eval-design.mjs [--only id1,id2] [--gap 40]` runs the tasks in `scripts/design-tasks.json` (English, Arabic and inputs that should be refused) and reports validity, language and time. It needs `GROQ_API_KEY` in the environment (`vercel env pull`).

## Guards (`api/_lib/guard.js`)

- **Origin check:** requests from other websites are refused.
- **Daily limits:** per browser, with a looser limit for the whole network behind it, because people in one office or on one mobile network can share an address.

  | | Per browser | Per network | Also |
  |---|---|---|---|
  | Chat messages | 20 | 60 | 4 a minute |
  | Designs | 1 | 10 | 2 a minute, 2,000 a day site-wide; only finished drawings count towards the 1 |
  | "What if" questions | 6 | 30 | 4 a minute, 5,000 a day site-wide |
  | Mock interviews | 1 | 10 | 15 turns and 2 reports (150 and 15 per network) |
  | Contact messages | | 3 | |

- **Browser id:** the site sends a random id as `visitor`. Without one, the address counts as the visitor.
- **Where counts are stored:** in Upstash Redis when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` / `KV_REST_API_TOKEN`) are set. That makes it a hard cap. Browsers and networks are stored as a code that changes every day, never as an id or an IP address, and counts expire after about a day. Otherwise counts are kept in memory per instance, which is a soft limit.

## Claude as the backup (`api/_lib/claude.js`, `api/_lib/budget.js`)

- **Order:** the main Groq model, then Claude, then the small Groq model. Without `ANTHROPIC_API_KEY`, Claude is skipped.
- **Budget:** each day's cap is (monthly budget − spent before today) ÷ days left until the credit renews. Unspent money moves to the next days, and one busy day can't use up the month.
- **Counting:** each call reserves the most it could cost, then the real cost replaces it. If the counts can't be read, Claude isn't used.
- **Test:** `node scripts/test-limits.mjs` checks the limits, the budget and the order with fake services, so it costs nothing.

## Environment

- `GROQ_API_KEY` (required), or `GROQ_API_KEYS`: several comma-separated keys, each from its own account; the designer rotates over them when one is rate-limited
- `GROQ_MODEL` (default `openai/gpt-oss-120b`)
- `GROQ_FALLBACK_MODEL` (default `openai/gpt-oss-20b`, used when the main model is rate-limited)
- `ANTHROPIC_API_KEY` (optional): turns on the Claude backup
- `CLAUDE_MODEL` (default `claude-haiku-5-5`), `CLAUDE_MONTHLY_BUDGET` (dollars, default 95), `CLAUDE_RENEWS_ON` (day of the month the credit renews, default 1)
- `ALLOWED_ORIGINS`: your site's address, if it isn't nehalalaa.com
- Upstash variables (optional, see above)
- `RESEND_API_KEY`, `CONTACT_TO`, `CONTACT_FROM` (optional): email delivery for `/api/contact`
- `CONTACT_WEBHOOK_URL`, `CONTACT_WEBHOOK_SECRET` (optional): a webhook that logs each message (the Google Apps Script in `docs/google-sheet-contact-log.gs`, or n8n)

## Deploy

My own note: Vercel blocks git-based deploys while the commit email isn't linked to a GitHub account, so deploy with the CLI from a copy that has no `.git`:

```bash
D=$(mktemp -d) && cp -R api package.json package-lock.json vercel.json .vercel "$D" && (cd "$D" && vercel deploy --prod)
```

## Halo's tools (`api/_lib/agentTools.js`)

The chat is an agent called **Halo**. It answers from the profile in `api/chat.js` and can
act on the site through four tools. The site reads each tool call from the stream and
renders it as a card.

| Tool | What happens |
|---|---|
| `open_on_site` | The site opens that project's case study or scrolls to a section |
| `assess_fit` | A fit card: requirements matched with evidence, honest gaps, a one-line summary |
| `contact_nehal` | Needs name, email, message and an explicit "yes" in the visitor's latest message (checked in code). Posts to `CONTACT_WEBHOOK_URL` if set, otherwise returns an email draft the visitor sends from their own mail app. 3 per visitor per day |
| `start_mock_interview` | The site switches to the mock interview |

Optional env var: `CONTACT_WEBHOOK_URL` (for example an n8n or Make webhook that emails
or messages Nehal). `api/_lib/groqFetch.js` lowers reasoning effort on gpt-oss.

## Licence

The code is under the [MIT licence](LICENSE). The facts about me in `api/chat.js` (my CV, projects and awards), and
Halo's name and character, are not covered: please write your own.

Made by [Nehal Alaa](https://nehalalaa.com).
