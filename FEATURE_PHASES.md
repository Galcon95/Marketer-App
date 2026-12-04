# Marketer App – Features by Phase

How the app was built, phase by phase and step by step, with the commit that built each step. Details of every
feature: [FEATURES.md](FEATURES.md). Agent design and evals: [docs/AGENT.md](docs/AGENT.md).

Status as of 2026-12-04. ✅ built · 🟡 partly built · ⬜ planned, not built · ⏸ parked or dropped (reason given).

| Phase | Name | Goal | Status | When |
|---|---|---|---|---|
| 0 | Foundation | Client, server, model access, tests, CI | ✅ Done | 2026-10-19 → 11-27 |
| 1 | Knowledge Hub (RAG) | The author's books in a searchable base with cited answers | ✅ Done (chapter detection v2 planned) | 2026-10-20 → 11-11 |
| 2 | Content Studio | Grounded marketing texts, campaign kits, pictures and video prompts | ✅ Done (carousels planned) | 2026-10-21 → 11-29 |
| 3 | Community | Find discussions where the book helps; answer them; Facebook, YouTube, Substack; MCP servers | ✅ Done | 2026-10-21 → 11-24 |
| 4 | Agent Workspace | The marketing agent: cycles on a schedule, every post approved in Telegram | 🟡 Done for the admin; multi-user and multi-agent campaign later | 2026-11-12 → 12-02 |
| A | Accounts and data | Sign-in, one library per user, budgets, everything in Supabase | ✅ Done | 2026-11-05 → 11-16 |
| Q | Quality and observability | Evals, prompt versions, structured outputs, tracing, logs | ✅ Done | 2026-10-23 → 11-27 |
| G | Guardrails and security | Untrusted text as data, injection guard, output guard, security pass | ✅ Done (audit page planned) | 2026-10-22 → 11-27 |
| R | Release | Hosting, guest demo, manual and "Ask the app", privacy notice | ✅ Done | 2026-11-19 → 11-27 |

Why this order: the RAG base (phase 1) comes first because everything else is grounded in it: generated posts cite
it, the agent searches it, the MCP server serves it. Content generation (phase 2) reused the retrieval at once.
The Discussion Relevance Agent (phase 3) needed both, plus guardrails, because it is the first feature that reads
other people's text. Accounts and the move to Supabase (A) came before the social connections, since a Page or
channel token must belong to one user and be stored encrypted. The marketing agent (phase 4) came last: it ties
the agent, the social connections and Telegram together and runs without the author at the screen.

How each step was built: planned in small steps the author could test one at a time; built against the local
server with tests next to the code (models, Facebook, Google, Telegram and Supabase faked); the full test suite
and ruff before each commit; evals at the end of a feature; deployed only when the author said so
([AGENTS.md](AGENTS.md)).

---

## Phase 0 – Foundation

| # | Feature | Commit |
|---|---|---|
| 0.1 | ✅ GUI first, against a dummy API (Next.js), so the screens were agreed before the server existed | `4e5843e` |
| 0.2 | ✅ FastAPI server, PDF upload | `8aff727` |
| 0.3 | ✅ LangChain + LangGraph, every model through OpenRouter (`core/llm.py`); one stack, no provider SDKs | `37ad20a` |
| 0.4 | ✅ Server restructured into `app/` packages (`rag`, `agents`, `api`, `core`, `social`, `market`) | `459fcef` |
| 0.5 | ✅ BookCraft design system (tokens, Tailwind preset, primitives); light/dark theme following the system | `600e2d8` |
| 0.6 | ✅ Unit tests: pytest for the server, Vitest for the client; no real service is ever called | `ee665f2` |
| 0.7 | ✅ Every prompt in a Markdown file (`server/prompts/`, loaded by `core/prompt_files.py`); no prompt changed in the move (all prompt versions stayed the same) | `00cb980` |
| 0.8 | ✅ CI on GitHub Actions: ruff, pytest, ESLint, the TypeScript check, Vitest | `87e7d4b`, `bf3b376` |
| 0.9 | ✅ `AGENTS.md` (working agreement for coding agents) and a release skill | `5a204fb` |

## Phase 1 – Knowledge Hub (RAG over the books)

| # | Feature | Commit |
|---|---|---|
| 1.1 | ✅ Ingestion in the background: PDF → chapters → 500-token chunks (80 overlap) → embeddings → vector store; live status `queued → chunking → embedding → ready` | `37ad20a` |
| 1.2 | ✅ Semantic search and "Ask your book": a LangGraph Q&A with `[n]` citations (chapter, page, quote), "the books don't cover this" when they don't | `37ad20a` |
| 1.3 | ✅ Book summaries as a LangGraph map-reduce: chapters in parallel, then an overview with themes; front and back matter skipped | `37ad20a` |
| 1.4 | ✅ Book covers from the PDF; links that open the PDF at the cited page | `6de08d6` |
| 1.5 | ✅ Chat history: a `condense` step rewrites follow-ups into standalone questions; past chats saved | `ba5a863` |
| 1.6 | ✅ Chapter detection: from the PDF's bookmarks, else from larger heading fonts, else from heading lines; running headers dropped | `ba5a863`, `f19dc0b` |
| 1.7 | ✅ Tool calling in the chat, one round: `list_books`, `check_platform_fit`, `draft_social_post` (book content stays a fixed RAG step, not a tool) | `6408fbd` |
| 1.8 | ✅ Structured retrieval: book, chapter and page filters read from the question by one structured call, resolved to real metadata in code ("chapter 17" → "CHAPTER XVII. …") | `d622515` |
| 1.9 | ✅ No duplicate uploads (SHA-256 checksum); delete a book with a preview of what goes with it | `e8f902f`, `afa16ba` |
| 1.10 | ✅ RAG eval with RAGAs: 13 questions with reference answers, HTML report with history | `9a8a27f` |
| 1.11 | ✅ Retrieval tuned with the eval: relevance floor 0.3, "book · chapter" chunk headers, hybrid BM25 search tried and kept off (less relevant answers) | `7acb337` |
| 1.12 | ✅ Vectors in pgvector with exact search (checked: same top 6 as tuned Chroma for all eval questions). Latest: faithfulness 0.99, context recall 0.97 | `e070343` |
| 1.13 | ✅ Upload limit 50 MB (Supabase free plan) with advice to compress or split | `a5536b1` |
| 1.14 | ✅ The chosen book's summary always in the background of the chat ("What is this book about?") | `b23a3ca` |
| 1.15 | ⬜ Chapter detection v2: scoring of candidates → review in the GUI → model fallback → DOCX and EPUB | – |
| 1.16 | ⏸ Cross-encoder re-ranker: not tried (needs a local model or a separate re-rank API) | – |

## Phase 2 – Content Studio

| # | Feature | Commit |
|---|---|---|
| 2.1 | ✅ Grounded asset generator: blurb, social post, reply, video script, newsletter, ad copy, lead magnet, persona; six platforms with their own rules; tones and lengths; grounded or zero-shot | `37ad20a`, `8772446` |
| 2.2 | ✅ Social replies: the post plus the author's angle become a search query, then a reply in the conversation's voice | `6de08d6` |
| 2.3 | ✅ "How human" slider: style guidance, AI-cliché and AI-pattern detection; from 60 up every post and reply is rewritten once | `6de08d6`, `847f938` |
| 2.4 | ✅ Campaign kit (zero-shot LangGraph pipeline): 3 personas → 5 posts and a blurb in parallel → polish | `8772446` |
| 2.5 | ✅ Content Studio on one page: Single asset and Campaign kit tabs, two columns, campaign paging and delete | `202f113`, `db34459` |
| 2.6 | ✅ Asset library: edit, delete, verify each sentence against the books, copy without citation markers; export as CSV or Markdown | `db34459`, `85f9c58` |
| 2.7 | ✅ Reply length: short, standard, long | `138dea5` |
| 2.8 | ✅ Ad pictures with `gemini-3.1-flash-image` through OpenRouter: the real cover (cropped from the paperback cover PDF) in a scene with a headline; the model's reply re-encoded as PNG; publish with a caption on the Page | `0fa5759`, `0d20602`, `9baec81` |
| 2.9 | ✅ Video prompts for AI video tools (OpenArt, Veo, Kling): 1–3 clips with prompt, spoken line, sound, avoid; clip length computed from the spoken line | `0bd8e0a`, `447fc1f` |
| 2.10 | ✅ Start frames: the first second of a clip as a still with the real cover, for image-to-video | `447fc1f` |
| 2.11 | ⬜ Carousel post and carousel ad: slides with a swipeable preview, export as images or PDF (shown as "coming soon") | `97cbfc7` (placeholder) |
| 2.12 | ⬜ GIF and short video from the carousel slides | – |
| 2.13 | ⏸ Shorts made in the app (animated text, or a video model through OpenRouter): parked; the author makes videos in the tool from 2.9 | – |
| 2.14 | ⏸ Local pictures with ComfyUI: parked by the author | – |

## Phase 3 – Community

| # | Feature | Commit |
|---|---|---|
| 3.1 | ✅ `mcp-book-knowledge` MCP server (Streamable HTTP, inside the API process): `list_books`, `search_book`, `get_book_summary`, `ask_book`; titles and authors accepted as book ids | `e114f04`, `63cda14` |
| 3.2 | ✅ `mcp-guardrails` MCP server and the MCP tool console: the app is a real MCP client of its own servers (forms from the input schema, call log) | `ba5a863` |
| 3.3 | ✅ Discussion Relevance Agent (LangGraph): a research loop with two tools (`get_book_profile`, `search_book_material`), then assess → draft → check → rewrite → finalize; *contribute / more_context / skip*; no passage → skip, enforced in code | `01bcd31` |
| 3.4 | ✅ Agent eval: 12 labelled discussions incl. keyword traps and a planted injection; first run 11/12 right decisions, injection ignored | `01bcd31`, `882d2bf` |
| 3.5 | ✅ Reddit scan: Tavily search per subreddit, one triage call ranks threads high / medium / low (a pipeline, not an agent) | `7800d0c` |
| 3.6 | ✅ Facebook Page (Graph API): readers' comments to the agent in own-Page mode; Reply as the Page, Publish posts; write a new post from the book in the Page tab | `35a4b67`, `3216f46`, `32b40bd` |
| 3.7 | ✅ Other people's text scanned for prompt injection and flagged; output guard before anything is posted | `5ffe9c6` |
| 3.8 | ✅ Each user connects their own Page (Facebook Login) and own YouTube channel (Google sign-in); tokens encrypted (Fernet); signed single-use login state | `2d9dd82` |
| 3.9 | ✅ YouTube channel tab: comments by video, own-channel mode, Reply as channel | `2d9dd82` |
| 3.10 | ✅ Substack: Scan Substack like Reddit (Tavily); My Substack from its RSS feed | `6cdb1c7` |
| 3.11 | ⬜ Meta App Review and Google app verification, so users other than the apps' testers can connect | – |
| 3.12 | ⏸ Browser layer for Reddit: dropped (Reddit blocked the login); steps 1–2 kept on branch `browser-layer` | – |

## Phase 4 – Agent Workspace (the marketing agent)

| # | Feature | Commit |
|---|---|---|
| 4.1 | ✅ Page inbox agent: new Facebook comments → reply proposals in Telegram, posted only after "Make it so" (human in the loop) | `2277832` |
| 4.2 | ✅ YouTube comments in the same Telegram flow | `b45c2d7` |
| 4.3 | ✅ Schedule set in the app: times of day or every few hours, chosen days, the author's time zone | `bfd071e` |
| 4.4 | ✅ Cycles with pause / resume / run now and a cycle log; Telegram `/help` | `c9d73fd` |
| 4.5 | ✅ Engagement: with no new comments, a question under a recent own Facebook post | `73ffa7e` |
| 4.6 | ✅ Book post at the end of each cycle: the next topic of the books, with a call to action and the book's link; books and links chosen in the app; test mode | `5ccbacc` |
| 4.7 | ✅ Agent runs survive a restart (Postgres checkpointer); less memory while processing a book (fits Render's 512 MB) | `6e9a4a6` |
| 4.8 | ✅ YouTube engagement: comments under own videos from the video's transcript, own daily limit, videos take turns, a quiet video gets another comment after a day; a "thought" about a topic instead of only questions | `2c4ebba`, `adafa1a`, `f056a20`, `5f9f861`, `734c9c7`, `8bd07e5` |
| 4.9 | ✅ Telegram Edit button: post the author's own version of a proposal | `5f0ffcc` |
| 4.10 | ✅ Book posts with an ad picture (a switch), New picture / Without picture in Telegram | `37ebe4d` |
| 4.11 | ✅ Telegram commands: `/post_facebook`, `/post_youtube`, `/post_facebook_pic`, `/status`, `/pause`, `/resume`, `/guests`, `/online` | `3c68707`, `c1e5fa8`, `734c9c7`, `cdce915` |
| 4.12 | ✅ Book links: the universal Books2Read link suggested instead of a store page | `90259b9` |
| 4.13 | ⏸ The agent for every user: deferred, admin only (one bot, one inbox); other users see a notice | `0b661de` |
| 4.14 | ⬜ Multi-agent campaign workflow: Strategist → Copywriter → Auditor → human checkpoint | – |

## A – Accounts and data

| # | Feature | Commit |
|---|---|---|
| A.1 | ✅ Supabase Auth (email and password), login page; the server checks the JWT locally | `a315750` |
| A.2 | ✅ One user = one library; another user's data answers 404; a test checks that every route needs a sign-in | `9ef2460`, `92b1a96` |
| A.3 | ✅ Limits and budgets in `limits.toml` (per user $1 a day, $10 a month, 20 requests a minute; app-wide $20 a day) | `18a5b35` |
| A.4 | ✅ Personal API keys for the MCP servers (only the hash stored) | `e7796d6` |
| A.5 | ✅ Move to Supabase in seven steps: projects and keys → assets and chats → usage log → books and summaries → vectors (pgvector) → files (private Storage) → cleanup and lock-down | `c56fc09` … `efdb932` |
| A.6 | ✅ Usage and cost log with OpenRouter's exact cost; drawer in the top bar; Excel export by day, book, purpose, campaign | `dcc2296`, `9220201` |

## Q – Quality and observability

| # | Feature | Commit |
|---|---|---|
| Q.1 | ✅ Developer debug mode switches LangSmith tracing (off for customers and in tests) | `8e63f6f` |
| Q.2 | ✅ Timeouts and retries of model calls (504 "try again"); request ids in JSON logs; prompt versions as hashes of all prompt text | `6369312` |
| Q.3 | ✅ Structured outputs validated with Pydantic, one retry, no raw fallback | `d43c6e0` |
| Q.4 | ✅ Prompt engineering measured: temperature per task, worked examples, section check; the AI-cliché list kept because it measured better | `7acb337` |
| Q.5 | ✅ Evals: RAG (RAGAs), agent (12 discussions), guard (red-team set, no model calls), Ask the app (16 questions) | `9a8a27f`, `882d2bf`, `389c8d0`, `79ab92e` |

## G – Guardrails and security

| # | Feature | Commit |
|---|---|---|
| G.1 | ✅ Input guard on every endpoint that reaches a model: cleaned, length-limited, injections blocked | `7b1a63a`, `4b98d37` |
| G.2 | ✅ Untrusted text only as quoted data (`<passage>`, `<post>`, `<tool_result>`), closing tags inside neutralized | `d43c6e0` |
| G.3 | ✅ Injection scan of outside text (flagged, not blocked) and output guard before posting | `5ffe9c6` |
| G.4 | ✅ Security pass: security headers, gitleaks / pip-audit / npm audit / Dependabot in CI, no public API docs, MCP servers off on the public server, audit log, `SECURITY.md` | `389c8d0`, `9e17f2c` |
| G.5 | ✅ Injection guard measured and improved: attacks caught 28% → 80% (dev) / 62% (holdout), false alarms 25% → 6% (holdout) | `389c8d0` |
| G.6 | ✅ Only the author's own book links survive in model-written text (`core/links.py`) | `e075f49` |
| G.7 | ⬜ An audit log page in the GUI (today: `GET /audit`, admin only) | – |

## R – Release

| # | Feature | Commit |
|---|---|---|
| R.1 | ✅ Server on Render (free plan, manual deploys, kept awake by a cron ping), client on Vercel (deploys on every push) | `6e9a4a6`, `e148061` |
| R.2 | ✅ Guest demo: "Try as guest" with two public-domain books, own limits, sessions end after an hour, visitors told apart behind Render's proxy | `209715a`, `734c9c7`, `6699215` |
| R.3 | ✅ Red button and alarms: a cost spike switches the demo off and alerts the admin in Telegram | `209715a` |
| R.4 | ✅ Privacy notice and a beta / AI-generated note under every page | `aa16516` |
| R.5 | ✅ User manual as the Help page, one Markdown file that follows the screens | `4d847f6` |
| R.6 | ✅ "Ask the app": a help assistant that answers from the manual (context stuffing, about $0.001 a question) | `46e96cb` |
| R.7 | ✅ Login page with a different library picture on each visit | `3c68707`, `5308312` |
| R.8 | ⬜ Sidebar pages Asset Library, Audiences and Settings | – |
