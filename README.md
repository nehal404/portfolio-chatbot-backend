# portfolio-chatbot-backend

Serverless API behind the agent on [nehalalaa.com](https://nehalalaa.com). Vercel functions, Groq models.

| Route | What it does |
|---|---|
| `POST /api/chat` | "Ask about Nehal": streams answers grounded in the facts in `SYSTEM_PROMPT`. |
| `POST /api/interview` | Mock interview: `analyze` (CV → profile + 3 predicted job profiles), `turn` (next interviewer message), `report` (rubric scores). |
| `GET /api/health` | Health check. |

## How the interview works

- **Scoring:** the CV is matched against 72 job profiles (24 fields × 3 levels, `api/_lib/jobs.js`), scored with the weights of the real hiring platform: experience 35, required skills 25, education 15, domain years 10, preferred skills 8. The batch-relative similarity weight is left out and redistributed. There are soft gates for low skill match and short experience; nothing is a hard cutoff.
- **Question order:** the order (`PLAN` in `api/interview.js`) lives in code. The model only sees the current question's intent. It judges whether one follow-up is needed and phrases the next question. The one-follow-up cap is enforced in code.
- **Report:** scores six rubric dimensions from the transcript only, and always defers the decision to a human recruiter.
- **Privacy:** the site strips emails, phone numbers and links before sending. CV text and answers are not stored or logged.

## Guards (`api/_lib/guard.js`)

- **Origin check:** requests from other websites are refused.
- **Daily limit per visitor:** chat 40 messages, 6 interviews, 80 interview turns, 8 reports.
- **Where counts are stored:** in Upstash Redis when `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` / `KV_REST_API_TOKEN`) are set. That makes it a hard cap. Otherwise counts are kept in memory per instance, which is a soft limit.

## Environment

- `GROQ_API_KEY` (required)
- `GROQ_MODEL` (default `openai/gpt-oss-120b`)
- `GROQ_FALLBACK_MODEL` (default `openai/gpt-oss-20b`, used when the main model is rate-limited)
- Upstash variables (optional, see above)

## Deploy

Vercel blocks git-based deploys while the commit email isn't linked to a GitHub account, so deploy with the CLI from a copy that has no `.git`:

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
or messages Nehal). `api/_lib/groqFetch.js` lowers reasoning effort on gpt-oss and falls
back to `GROQ_FALLBACK_MODEL` (default `openai/gpt-oss-20b`) on rate limits.
