/**
 * Typed client for the Marketer App API (server/server.py, models in server/app/core/schemas.py).
 * Called from the browser; the server allows http://localhost:3000 via CORS. Every request carries the signed-in
 * user's Supabase access token (Authorization: Bearer …).
 */

import { accessToken, signOut } from "./supabase";

/** Base URL of the FastAPI server; override with NEXT_PUBLIC_API_URL. */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";


/* ---------- Types (mirror server/app/core/schemas.py) ---------- */
/** Kind of content a source holds; decides how it will be ingested (parsed vs. transcribed). */
export type SourceKind = "document" | "video" | "audio" | "text";
/** uploaded = stored on the server, not processed yet; queued … embedding = ingestion running. */
export type SourceStatus = "uploaded" | "queued" | "transcribing" | "chunking" | "embedding" | "ready" | "failed";
/** Statuses during which ingestion is still running and the UI should keep polling. */
export const PROCESSING_STATUSES: SourceStatus[] = ["queued", "transcribing", "chunking", "embedding"];

/** Mirrors server/app/core/storage.py. The server enforces these too; checking here gives instant feedback. */
export const UPLOAD_EXTENSIONS = [".pdf"];
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // server/limits.toml max_upload_mb (Supabase Storage free plan)
/** A larger book can be stored on the server's disk instead, if the user chooses so: limits.toml max_server_upload_mb. */
export const MAX_SERVER_UPLOAD_BYTES = 500 * 1024 * 1024;
/** Where an uploaded book is kept: Supabase Storage (default) or the server's disk (books over MAX_UPLOAD_BYTES). */
export type UploadStore = "supabase" | "server";
/** Kinds of marketing content the generator can produce. */
export type AssetType =
  | "blurb" | "social_post" | "social_reply" | "video_script" | "youtube_video"
  | "newsletter" | "ad_copy" | "lead_magnet" | "persona" | "reader_question" | "video_prompt";
/** Writing style options for generated assets (mirror server/app/core/schemas.py). */
export type Tone = "neutral" | "inspiring" | "friendly" | "professional" | "punchy" | "literary";
export type Length = "short" | "standard" | "long"; // not used for social posts and replies (the platform decides)
export type Platform = "x" | "linkedin" | "instagram" | "facebook" | "tiktok" | "youtube"; // for posts, replies, videos

/** Status of one backend dependency (API, vector DB, LLM); `detail` is a human-readable note. */
export interface ServiceStatus { name: string; ok: boolean; detail: string }
/** Response of GET /health: overall API status plus one entry per dependency. */
export interface Health { ok: boolean; services: ServiceStatus[] }

/** A project (marketing campaign) grouping sources, chunks and generated assets. */
export interface Project {
  id: string;
  name: string;
  description: string;
  created_at: string; // ISO 8601 timestamp (UTC)
  source_count: number; // computed by the server on every read
  chunk_count: number;
  asset_count: number;
  token_count: number; // LLM tokens used by all generated assets of the project
}

/** Response of GET /me: the signed-in user, their own project (client) and whether they are the app's admin. */
/** One of the user's personal API keys for the MCP servers (GET /api-keys): never the key itself. */
export interface ApiKeyInfo {
  id: string;
  name: string; // what it is for, e.g. "Claude Desktop"
  shown: string; // the key's first characters, e.g. "mk_AbC123x7"
  created_at: string;
  last_used_at?: string | null; // updated at most every few minutes; null = never used
}
/** Response of POST /api-keys: the new key itself, shown this one time only. */
export interface ApiKeyCreated extends ApiKeyInfo { key: string }

export interface Me {
  user_id: string;
  email: string;
  admin: boolean; // may see the app-wide usage and costs and use the MCP console
  guest?: boolean; // the shared guest account of the public demo: the app hides what it may not do
  mcp?: boolean; // the MCP servers run on this server (MCP_SERVERS); false: no Keys button, no MCP servers page
  project: Project; // with counts
}

/** Response of POST /guest ("Try as guest"): a Supabase session of the demo's guest account (never its password). */
export interface GuestSession { access_token: string; refresh_token: string; expires_in: number }

/**
 * POST /guest: sign in as the public demo's shared guest account. Open (no access token is sent); the server may
 * first start the demo afresh, if nobody used it for 15 minutes.
 * @returns The session, for supabase.auth.setSession.
 * @throws ApiError (404 no demo on this server, 429 too many visitors, 503 Supabase down) or Error (unreachable).
 */
export async function startGuestDemo(): Promise<GuestSession> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/guest`, { method: "POST" });
  } catch {
    throw new Error(`Could not reach the API at ${API_URL}`);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(typeof body?.detail === "string" ? body.detail : `API error ${res.status}`, res.status);
  }
  return (await res.json()) as GuestSession;
}

/** One uploaded file in a project, plus its ingestion state. */
export interface Source {
  id: string;
  project_id: string;
  filename: string; // sanitized original file name
  kind: SourceKind;
  size_bytes: number;
  status: SourceStatus;
  progress: number; // progress of the current status step, 0-100
  chunk_count: number;
  created_at: string; // ISO 8601 timestamp (UTC)
  error: string | null; // set when status is "failed"
  author: string; // from the PDF's metadata; "" if unknown
}

/** Where a chunk came from: chapter/page for documents, start/end time ("HH:MM:SS") for media. */
export interface ChunkLocation { chapter: string | null; page: number | null; start_time: string | null; end_time: string | null }
/** A piece of text cut from a source; the unit that is embedded and retrieved. */
export interface Chunk { id: string; source_id: string; text: string; location: ChunkLocation; token_count: number }
/** One page of a source's chunks (offset/limit pagination); `total` counts all chunks of the source. */
export interface ChunkPage { items: Chunk[]; total: number; offset: number; limit: number }
/** One search result: a chunk and its similarity score (0-1, higher is better). */
export interface SearchHit { chunk: Chunk; score: number }
/** Response of POST /search: the query and its hits, best first. */
export interface SearchResponse { query: string; hits: SearchHit[] }

/** Reference from a generated asset back to a supporting chunk; `quote` is an excerpt of it. */
export interface Citation { chunk_id: string; source_id: string; location: ChunkLocation; quote: string; score: number }
/** A generated piece of marketing content; `citations` is empty when not grounded. */
export interface Asset {
  id: string;
  project_id: string;
  asset_type: AssetType;
  grounded: boolean; // true = generated with RAG over the project's sources
  brief: string; // the instructions it was generated from
  text: string;
  citations: Citation[];
  created_at: string; // ISO 8601 timestamp (UTC)
  tokens: number; // LLM tokens (prompt + completion) used to generate it
  tone: Tone;
  length: Length;
  audience: string;
  platform: Platform | null; // set for social posts and replies
  reply_to: string; // the post it replies to (social_reply only)
  search_query: string; // what was searched in the books ("" when zero-shot)
  edited: boolean; // true once the user changed the text
  humanize: number; // the "how human" setting it was generated with (0-100)
  ai_tells: string[]; // AI-typical phrases still found in the final text (empty = none)
  source_ids: string[]; // the book(s) it was generated for; empty = all books
  campaign_id: string; // set for assets of a campaign kit (POST /campaigns), "" otherwise
  persona: string; // campaign posts: the persona the post is written for
  angle: string; // campaign posts: hook, teaser, question, behind the scenes or call to action
  model?: string | null; // chat model that wrote it; missing for older assets
  prompt_version?: string | null; // prompts that wrote it, e.g. "generation@d229d08e"; missing for older assets
  published_id?: string; // id of the post on the author's Facebook Page; "" = not published
  published_url?: string; // link to that post
  published_at?: string | null; // when it was published (ISO 8601, UTC)
  cost?: number | null; // USD of the model calls that wrote it; null = not recorded (older assets, campaign kits)
}

/** Shapes of an ad picture (server core/images.FORMATS): feed square or portrait, stories, wide for link ads. */
export type ImageFormat = "square" | "portrait" | "story" | "landscape";
export const IMAGE_FORMATS: Array<{ value: ImageFormat; label: string; ratio: string; hint: string }> = [
  { value: "square", label: "Square", ratio: "1:1", hint: "Facebook and Instagram feed" },
  { value: "portrait", label: "Portrait", ratio: "4:5", hint: "Feed, takes more space on phones" },
  { value: "story", label: "Story", ratio: "9:16", hint: "Stories and reels" },
  { value: "landscape", label: "Wide", ratio: "16:9", hint: "Link ads and posts with a link" },
];
/** Longest headline the server draws into a picture. */
export const MAX_IMAGE_HEADLINE = 80;

/** A generated ad picture of an asset (POST /assets/{id}/images); the PNG itself is at adImagePath(id). */
export interface AdImage {
  id: string;
  project_id: string;
  asset_id: string;
  source_id: string | null; // the book whose cover it shows; null after that book was deleted
  format: ImageFormat;
  headline: string; // "" = no text in the picture
  scene: string;
  model: string;
  prompt_version: string;
  cost: number | null; // USD
  created_at: string;
  published_id?: string | null; // posted on the author's Facebook Page (once): the post's id, link and time
  published_url?: string | null;
  published_at?: string | null;
}

/** Request body of POST /assets/{id}/images: an ad picture (headline, scene, format), or for a video prompt the start
 * frame of one clip (clip; 9:16, no text, from that clip's Prompt line). */
export interface AdImageRequest {
  source_id?: string; // needed when the asset is about several books (or all)
  headline?: string;
  scene?: string;
  format?: ImageFormat;
  clip?: number; // video prompts only
}
/** The author's own Facebook Page (server/.env FACEBOOK_PAGE_*). */
export interface FacebookPage { id: string; name: string; followers: number | null; link: string | null }
/** A post on the author's Facebook Page. */
export interface FacebookPost {
  id: string; message: string; created_time: string; permalink_url: string | null; picture: string | null;
  comment_count: number;
}
/** A comment on a Page post (parent_id set = a reply to a comment). Someone else's text, except from_page ones. */
/** Prompt-injection risk of someone else's text (server guard.scan_third_party). */
export type InjectionRisk = "none" | "low" | "high";

export interface FacebookComment {
  id: string; post_id: string; message: string; created_time: string;
  author: string | null; // null when Facebook does not return the name
  from_page: boolean; // written by the Page (your own replies)
  parent_id: string | null; reply_count: number; permalink_url: string | null;
  answered: boolean; // the Page has replied to it
  injection_risk: InjectionRisk; // prompt-injection scan of the message (readers' comments only)
  injection_findings: string[]; // "rule: excerpt" lines
}
/** A post with its comments, newest first (GET /facebook/comments). */
export interface FacebookThread { post: FacebookPost; comments: FacebookComment[] }
/**
 * Response of GET /facebook/status: does the user have a Page to work on; `error` says why it is not reachable.
 * `source`: "user" = connected by this user with Facebook Login, "server" = the admin's Page from server/.env, "" = none.
 * `login_available`: the server is set up for Facebook Login.
 */
export interface FacebookStatus {
  connected: boolean; page: FacebookPage | null; error: string; source: "user" | "server" | ""; login_available: boolean;
}
/** A Page the user manages, to choose after a Facebook Login that found several. */
export interface FacebookPageChoice { id: string; name: string }
/** The author's own YouTube channel. `subscribers` is null when the channel hides the number. */
export interface YouTubeChannel { id: string; name: string; subscribers: number | null; link: string | null }
/** A video of the channel. `title` is "" when YouTube did not return it (deleted, private). */
export interface YouTubeVideo { id: string; title: string; url: string; thumbnail: string | null }
/** A comment under a video, or a reply to one (parent_id set). Someone else's text, except from_channel ones. */
export interface YouTubeComment {
  id: string; video_id: string; message: string; created_time: string;
  author: string | null;
  from_channel: boolean; // written by the channel (your own comments and replies)
  parent_id: string | null; reply_count: number; permalink_url: string | null;
  answered: boolean; // the channel replied in its thread at or after it
  injection_risk: InjectionRisk; injection_findings: string[];
}
/** A video with its latest comments, newest first (GET /youtube/comments). */
export interface YouTubeThread { video: YouTubeVideo; comments: YouTubeComment[] }
/** Response of GET /youtube/status; `error` says why the channel is not reachable (e.g. connect again). */
export interface YouTubeStatus { connected: boolean; channel: YouTubeChannel | null; error: string; login_available: boolean }
/**
 * When the marketing agent runs on its own (PUT /automation). `manual`: only when asked; `scheduled`: every
 * `every_minutes`, or (when that is 0) at the `times` of day ("HH:MM"), only on `days` (0 = Monday), in `timezone`.
 */
export interface AutomationSchedule {
  mode: "manual" | "scheduled";
  every_minutes: number;
  times: string[];
  days: number[];
  timezone: string;
  quiet_from: string; // "22:00"; "" = no quiet hours
  quiet_to: string;
  engage: boolean; // Facebook, no new comments: propose a question under an own recent post without comments
  engage_days: number; // how recent that Facebook post must be
  daily_limit: number; // Facebook: own questions and book posts per day (replies to readers do not count)
  youtube_engage_days: number; // how recent a video without comments must be
  youtube_daily_limit: number; // YouTube: own comments under videos per day
  // under an own video: a comment about one of its topics and the book, a question, or nothing; `engage` is Facebook's
  youtube_engage: "off" | "thought" | "question";
  book_post: boolean; // end each cycle with a new post about the next topic of the books
  book_post_picture: boolean; // the book post comes with an ad picture (about $0.07 each)
  books: string[]; // the books the agent uses (ids); [] = the server's default (FACEBOOK_INBOX_BOOKS)
  book_links: Record<string, string>; // book id → where to get it (the book post's link)
  test_mode: boolean; // propose everything, publish nothing
  humanize: number; // 0-100: how human the agent's replies, questions and book posts sound
}
/** What became of a proposal; "waiting" until the author answers. */
export type CycleOutcome = "waiting" | "posted" | "skipped" | "failed" | "blocked" | "gave_up" | "answered" | "tested";
/** One proposal of a cycle. */
export interface CycleEntry {
  kind: "reply" | "comment" | "post";
  platform: "facebook" | "youtube";
  item_id: string;
  thread_id: string;
  author: string;
  excerpt: string;
  outcome: CycleOutcome;
  url: string;
  revisions: number;
  proposed_at: string;
  decided_at: string | null;
}
/** One cycle of the marketing agent (GET /automation/cycles). */
export interface AutomationCycle {
  id: string;
  trigger: "schedule" | "app" | "telegram";
  status: "running" | "done" | "error" | "interrupted";
  started_at: string;
  ended_at: string | null;
  entries: CycleEntry[];
  note: string;
}
/**
 * Response of GET/PUT /automation. `active`: the agent on the server runs for this user; `note` says why not.
 * `available` false: the agent works for another user (one agent per server for now), so no schedule is shown.
 */
export interface AutomationStatus {
  schedule: AutomationSchedule;
  saved: boolean;
  paused: boolean;
  next_run: string | null; // null: manual or paused
  last_run: string | null;
  active: boolean;
  available: boolean;
  note: string;
  books: string[]; // the books the agent uses now (the chosen ones, or the server's default)
  without_summary: string[]; // of those: no summary yet, so no topics for book posts
}
/** Body of POST /generate. `k` = number of chunks to retrieve as context (server default 5). */
/**
 * Body of POST /generate. For "social_reply", reply_to (the post) is required and brief is an optional
 * angle; for all other types brief is required. Options not given use the server defaults.
 */
export interface GenerateRequest {
  asset_type: AssetType;
  brief: string;
  grounded: boolean;
  k?: number;
  tone?: Tone;
  length?: Length;
  audience?: string;
  platform?: Platform;
  reply_to?: string;
  humanize?: number; // 0-100: how human it should sound (default 60)
  source_ids?: string[]; // the book(s) to work on; omitted = all books
}

/** Body of POST /campaigns: a short book brief for a zero-shot campaign kit (the model sees only this). */
export interface CampaignRequest {
  title: string;
  author?: string;
  genre?: string;
  themes?: string[];
  premise: string; // hook / premise
  comparables?: string; // "for fans of ..."
  audience?: string; // optional audience focus for the personas
  humanize?: number; // 0-100 (default 60)
  source_id?: string | null; // the book in the library, if it is one
}
/** Response of POST /campaigns: the stored assets of one kit. */
export interface CampaignResponse { campaign_id: string; personas: Asset[]; posts: Asset[]; blurb: Asset; tokens: number }
/** One campaign kit in the campaign list: its row, without the assets' texts. */
export interface CampaignSummary {
  campaign_id: string; title: string; source_id: string | null; created_at: string; tokens: number;
  asset_count: number; audience: string;
  cost: number | null; // USD of the kit's model calls; null = not recorded (older kits)
}
/** Response of GET /campaigns: one page of kits, newest first, and how many there are in all. */
export interface CampaignPage { items: CampaignSummary[]; total: number }
/** Optional filters of GET /assets (all left out = every asset of the project). */
export interface AssetFilters {
  asset_type?: AssetType; source_id?: string; grounded?: boolean; in_campaign?: boolean; limit?: number;
}

/** Verification result for one claim (sentence); chunk_id/score are set only when verified. */
export interface VerifyItem { claim: string; status: "verified" | "not_found"; chunk_id: string | null; score: number | null }
/** Response of POST /verify: one item per claim, in text order. */
export interface VerifyResponse { items: VerifyItem[] }

/** Response of POST /ask: an answer written from the books, with its cited and all retrieved passages. */
/** One question and answer of an "Ask the app" chat (POST /help/ask; kept in the browser, not saved). */
export interface HelpTurn { question: string; answer: string }

/** Response of POST /help/ask: Markdown from the manual, and the sections it is based on (/help#anchor). */
export interface HelpResponse {
  answer: string;
  covered: boolean; // false: the manual does not describe it
  sections: { title: string; anchor: string }[];
  tokens: number;
}

export interface AskResponse {
  question: string;
  search_query: string; // what was searched: the question, or its standalone rewrite for a follow-up
  filters: string; // book/chapter/page filters taken from the question (structured retrieval); "" = none
  answer: string; // plain text with [n] markers matching `citations`
  citations: Citation[];
  passages: SearchHit[]; // all retrieved passages, best first
  model: string;
  prompt_version?: string | null; // prompts that wrote it, e.g. "qa@5c14fd46"
  tokens: number;
  conversation_id: string | null; // send it with the next question to continue the chat
  tool_calls: ToolCallRecord[]; // tools the model called for this answer, in call order
}
/** One tool call the chat model made (list_books, check_platform_fit, draft_social_post), with its result. */
export interface ToolCallRecord {
  name: string;
  arguments: Record<string, unknown>; // as the model wrote them
  ok: boolean;
  result: unknown; // the tool's JSON result, or the error message
  duration_ms: number;
}
/** One question and answer inside a conversation. */
export interface ChatTurn extends AskResponse { created_at: string }
/** An "Ask your book" chat with all its turns, oldest first. */
export interface Conversation { id: string; title: string; created_at: string; updated_at: string; turns: ChatTurn[] }
/** A conversation without its turns, for the list of past chats. */
export interface ConversationInfo { id: string; title: string; created_at: string; updated_at: string; turn_count: number }

/** Where a discussion was found (the social platforms match Platform; reddit, forum and other have no fixed rules). */
export type DiscussionPlatform = Platform | "reddit" | "substack" | "forum" | "other";
/** What the Discussion Relevance Agent recommends: write a reply, add more of the discussion, or leave it. */
export type Recommendation = "contribute" | "more_context" | "skip";
/** Body of POST /projects/{id}/discussions: a pasted discussion to analyse for one book. */
export interface DiscussionRequest {
  source_id: string;
  discussion: string; // the post and, if useful, some replies (max 8000 characters)
  url?: string; // http(s) link to the discussion, so the author can go back and post
  platform?: DiscussionPlatform;
  angle?: string; // optional: what the author would like to bring in
  humanize?: number; // how human the reply should sound, 0-100 (server default 80); AI clichés are rewritten from 60
  tone?: Tone; // the reply's tone (default neutral)
  facebook_comment_id?: string; // a comment on the author's own Facebook Page: answered as the author ("own Page")
  youtube_comment_id?: string; // a comment on the author's own YouTube channel: answered as the author ("own channel")
}
/** How far back a Reddit scan looks. */
export type ScanTime = "day" | "week" | "month" | "year";
/** How well the book fits a thread found by the scan. */
export type Fit = "high" | "medium" | "low";
/** Body of POST /projects/{id}/discussions/scan: search Reddit for threads on a topic, ranked for one book. */
export interface ScanRequest {
  source_id: string;
  topic: string; // max 300 characters
  site?: ScanSite; // default "reddit"
  subreddits?: string[]; // Reddit: at most 5, e.g. ["Futurology", "r/singularity"]; empty = all of Reddit
  publications?: string[]; // Substack: at most 5, e.g. ["importai"]; empty = all of Substack
  time_range?: ScanTime; // default "month"
  max_results?: number; // threads per search, 5-20 (default 10)
}
/** Where a scan searches. */
export type ScanSite = "reddit" | "substack";
/** A post of the author's own Substack publication (from its RSS feed). */
export interface SubstackPost { title: string; url: string; published_at: string | null; subtitle: string; excerpt: string }
/** GET /projects/{id}/substack: the author's own publication ("" = none set) and its latest posts. */
export interface SubstackFeed { publication: string; url: string; posts: SubstackPost[] }
/** A Reddit thread or a Substack post or Note found by the scan. full_text is "" when the search had only a
 * snippet: open it. */
export interface ScannedThread {
  url: string;
  site?: ScanSite; // missing from older servers: Reddit
  community?: string; // the subreddit (without "r/"), the Substack publication, or "@author" for a Note
  subreddit: string; // Reddit only
  title: string;
  snippet: string;
  full_text: string;
  score: number; // the search engine's relevance to the topic (0-1)
  fit: Fit;
  why: string;
  injection_risk: InjectionRisk; // prompt-injection scan of title and text
  injection_findings: string[];
}
/** Result of a scan (not saved): the threads, best fit first. */
export interface ScanResult {
  source_id: string;
  topic: string;
  site?: ScanSite;
  subreddits: string[];
  publications?: string[];
  time_range: ScanTime;
  threads: ScannedThread[];
  found: number;
  tokens: number;
}
/** The agent's advice on naming the book in the reply; the author decides. */
export interface BookMention { suggest: boolean; reason: string }
/** A saved result of the Discussion Relevance Agent. */
export interface DiscussionAnalysis {
  id: string;
  project_id: string;
  source_id: string; // the book analysed against
  discussion: string;
  url: string;
  platform: DiscussionPlatform;
  angle: string;
  recommendation: Recommendation;
  reason: string; // with [n] markers matching `citations`
  missing_context: string; // for more_context: what to add
  suggested_reply: string; // the agent's draft with [n] markers; "" unless contribute
  reply: string; // the author's version (starts as suggested_reply)
  edited: boolean;
  book_mention: BookMention | null;
  citations: Citation[]; // shared by the reason and the reply
  search_queries: string[]; // what the agent searched, in order
  tool_calls: ToolCallRecord[]; // the agent's trace
  platform_issues: string[]; // problems of the draft for the platform (length, AI clichés left after the rewrite)
  injection_risk: InjectionRisk; // prompt-injection scan of the discussion: flagged, not blocked
  injection_findings: string[]; // "rule: excerpt" lines
  output_issues: string[]; // output guard of the reply: an injection that got through, links not from the book
  humanize: number; // the "how human" setting the reply was written with
  tone: Tone;
  facebook_comment_id?: string; // the comment on the author's Facebook Page it answers; "" = a discussion elsewhere
  youtube_comment_id?: string; // the comment on the author's YouTube channel it answers; "" = none
  replied_id?: string; // the reply posted as the Page from the app; "" = not posted
  replied_url?: string;
  replied_at?: string | null;
  model: string | null;
  prompt_version: string | null;
  tokens: number;
  created_at: string;
  updated_at: string;
}

/** One tool of an MCP server (GET /mcp-servers). */
export interface McpTool {
  name: string;
  title: string | null;
  description: string;
  input_schema: JsonSchema; // arguments; the console builds its form from it
  read_only: boolean | null;
}
/** The parts of a JSON Schema the console understands. */
export interface JsonSchema {
  type?: string;
  title?: string;
  description?: string;
  default?: unknown;
  enum?: string[];
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  minimum?: number;
  maximum?: number;
}
/** An MCP server with its live status and tools (GET /mcp-servers). */
export interface McpServer {
  name: string;
  title: string | null;
  description: string | null;
  url: string;
  audience: "external" | "internal"; // external: for outside clients only; internal: the app uses it too
  status: "active" | "offline";
  error: string | null;
  latency_ms: number | null;
  instructions: string | null;
  tools: McpTool[];
}
/** One tool call from the console, with its result (POST /mcp-servers/{name}/call, GET /mcp-calls). */
export interface McpCall {
  id: string;
  server: string;
  tool: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  structured: unknown; // the tool's structured (JSON) result, if any
  text: string; // text content or error message
  duration_ms: number;
  called_at: string;
}

/** What deleting a book removes besides its file, chunks and summary (GET /sources/{id}/deletion, DELETE /sources/{id}). */
export interface SourceDeletion {
  source_id: string;
  name: string; // readable book name
  assets: number; // generated assets made only from this book (incl. its campaign kits)
  conversations: number; // chats whose passages all come from this book
  discussions: number; // discussion analyses made for this book (Community)
}

/** One logged model call with its tokens and costs in USD (server/app/core/usage.py). */
export interface UsageRecord {
  timestamp: string; // ISO 8601 (UTC)
  operation: string; // e.g. "ask/answer", "generate_blurb/generate", "embed_chunks"
  kind: "chat" | "embedding";
  model: string;
  input_tokens: number; // sent to the model
  output_tokens: number; // received from the model
  input_cost: number;
  output_cost: number;
  cost: number;
  cost_source: "provider" | "estimate"; // provider = exact cost reported by OpenRouter
  project_id: string | null;
  source_id: string | null;
  request_id?: string | null; // the HTTP request that caused the call; missing in older records
  user_id?: string | null; // the signed-in user who caused it; missing in older records
}
/** Sums over a set of model calls (costs in USD). */
export interface UsageTotals { calls: number; input_tokens: number; output_tokens: number; input_cost: number; output_cost: number; cost: number }
/** The signed-in user's cost budget (server/limits.toml) and how much of it is used, in USD (UTC day and month). */
export interface UsageBudget { spent_today: number; limit_today: number; spent_month: number; limit_month: number }
/** Response of GET /usage: totals so far, per operation (highest cost first), the latest calls (newest first) and the
 * user's budget. */
export interface UsageReport { totals: UsageTotals; by_operation: Record<string, UsageTotals>; recent: UsageRecord[]; budget: UsageBudget }

/** Short summary of one chapter of a book. */
export interface ChapterSummary { chapter: string | null; first_page: number | null; last_page: number | null; summary: string }
/** Summary of a whole book (map-reduce over its chapters): overview, key themes and chapter summaries. */
export interface BookSummary {
  source_id: string;
  summary: string; // what the book is about, about two paragraphs
  themes: string[];
  chapters: ChapterSummary[]; // content chapters in reading order
  model: string; // chat model that wrote it
  prompt_version?: string | null; // prompts that wrote it, e.g. "summary@f7b6882e"; missing = made before versioning
  tokens: number; // LLM tokens used to create it
  created_at: string; // ISO 8601 timestamp (UTC)
}

/** Error from a non-2xx API response; `status` lets callers handle e.g. 404 specially. */
export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Groups of the asset type list (an <optgroup> each), in this order: what the format is used for. */
export const ASSET_GROUPS = ["Sell", "Social media", "Email", "Plan"] as const;
export type AssetGroup = (typeof ASSET_GROUPS)[number];

/** Asset types with their display labels and groups, in the order shown in select boxes. */
export const ASSET_TYPES: { value: AssetType; label: string; group: AssetGroup }[] = [
  { value: "blurb", label: "Blurb / product description", group: "Sell" },
  { value: "ad_copy", label: "Ad copy", group: "Sell" },
  { value: "social_post", label: "Social post", group: "Social media" },
  { value: "social_reply", label: "Reply to a post", group: "Social media" },
  { value: "reader_question", label: "Question for my readers", group: "Social media" },
  { value: "video_script", label: "Short video script (Reels · TikTok · Shorts)", group: "Social media" },
  { value: "video_prompt", label: "Video prompts for AI video (OpenArt · Veo · Kling)", group: "Social media" },
  { value: "youtube_video", label: "YouTube video page (titles · description · tags)", group: "Social media" },
  { value: "newsletter", label: "Newsletter", group: "Email" },
  { value: "lead_magnet", label: "Lead magnet", group: "Email" },
  { value: "persona", label: "Audience persona", group: "Plan" },
];
/** Planned formats, shown disabled in their group ("coming soon"); the server cannot generate them yet. */
export const PLANNED_ASSET_TYPES: { value: string; label: string; group: AssetGroup; disabled: true }[] = [
  { value: "carousel", label: "Carousel post – swipeable slides (coming soon)", group: "Social media", disabled: true },
  { value: "carousel_ad", label: "Carousel ad – paid, cards with links (coming soon)", group: "Sell", disabled: true },
  { value: "slides_gif", label: "GIF from slides (coming soon)", group: "Social media", disabled: true },
  { value: "slides_video", label: "Short video from slides – MP4 (coming soon)", group: "Social media", disabled: true },
];

/** The asset types (planned ones last, disabled) grouped by ASSET_GROUPS, for a select with option groups. */
export const ASSET_TYPE_GROUPS = ASSET_GROUPS.map((group) => ({
  label: group,
  options: [...ASSET_TYPES, ...PLANNED_ASSET_TYPES].filter((t) => t.group === group),
}));

/**
 * What each asset type is good for, shown under the asset type box of the generator: `short` always,
 * `detail` (when to use it, where it goes, a tip for the brief) behind the ⓘ.
 */
export const ASSET_TYPE_INFO: Record<AssetType, { short: string; detail: string }> = {
  blurb: {
    short: "Back-cover or shop text that makes people want to read the book.",
    detail: "Use it on Amazon and other shops, your website, the back cover and press material. Write it once, "
      + "then reuse it everywhere. Brief tip: name the one idea that makes the book worth reading today.",
  },
  ad_copy: {
    short: "Three ad variants (headline + text) for paid ads.",
    detail: "For Facebook/Instagram ads, Amazon ads or Google ads, where you pay to reach people who do not know you yet. "
      + "Run all three with a small budget and keep the one that gets the most clicks. Brief tip: say who the ad is for "
      + "and what they gain (\"for people who find economics boring: …\"), not just the topic.",
  },
  social_post: {
    short: "A post for one platform, in that platform's style and length.",
    detail: "Reaches the people who already follow you. The platform you pick decides the length, hashtags and emojis "
      + "(X stays under 280 characters). Brief tip: one idea or quote per post is enough.",
  },
  social_reply: {
    short: "Your answer to someone else's post that adds the book's view.",
    detail: "Reaches new people in discussions that already exist. Paste their post; the reply answers their point "
      + "first and mentions the book at most once, so it does not read like an ad.",
  },
  reader_question: {
    short: "A short post that asks your readers one question from the book.",
    detail: "For any platform: written as the author in the first person, ending with an open question; the platform "
      + "you pick decides the length. Its job is comments and conversation, which the platforms reward with more "
      + "reach. Brief tip: pick a question people can answer without having read the book.",
  },
  video_script: {
    short: "Script for a 30-60 second vertical video: hook, scenes, voice-over, caption.",
    detail: "For Instagram Reels, TikTok and YouTube Shorts. You film or assemble it yourself from the scenes "
      + "(visual, voice-over, on-screen text). Brief tip: the first 3 seconds decide everything, so give it a surprising angle.",
  },
  video_prompt: {
    short: "Ready-to-paste prompts for an AI video tool: 1-3 clips with picture, spoken line and sound.",
    detail: "For OpenArt, Veo, Kling, Seedance or Wan. Each clip is one generation of 5-8 seconds in 9:16: copy it "
      + "with its Copy button and paste it into the video tool; put the clips together there or in a video editor and "
      + "post the video with the caption. Clips = how many. Brief tip: name one idea or scene from the book, not the "
      + "whole book.",
  },
  youtube_video: {
    short: "Title options, description, chapters and tags for a longer YouTube video.",
    detail: "Not the video itself, but everything around it that helps people find it: titles, the description, "
      + "timestamps and tags. Brief tip: say what the video explains and for whom.",
  },
  newsletter: {
    short: "An email section for your subscribers, with subject line and call to action.",
    detail: "For your mailing list (e.g. Mailchimp, Brevo, Substack). Email reaches everyone on the list, unlike "
      + "social media. Brief tip: one topic per email and one clear call to action.",
  },
  lead_magnet: {
    short: "Outline of a free guide people get for their email address.",
    detail: "Builds your mailing list: a social post or ad links to a sign-up page, the reader gets the guide, then "
      + "your newsletter. You get the outline (title, promise, points with sources) and write the guide (3-10 pages) from it.",
  },
  persona: {
    short: "A profile of your ideal reader: who they are, what they want, where to find them.",
    detail: "Not for publishing: it helps you aim everything else. Put what you learn into \"Target audience\" of the "
      + "other formats.",
  },
};

/**
 * Human-readable label of an asset type, e.g. "social_post" → "Social post".
 * @param type The asset type value.
 * @returns Its label from ASSET_TYPES, or the raw value if it is unknown.
 */
/** Tone options with display labels. */
export const TONES: { value: Tone; label: string }[] = [
  { value: "neutral", label: "Neutral" },
  { value: "inspiring", label: "Inspiring" },
  { value: "friendly", label: "Friendly" },
  { value: "professional", label: "Professional" },
  { value: "punchy", label: "Punchy" },
  { value: "literary", label: "Literary" },
];
/** Length options with display labels (sizes depend on the asset type, see server/generation.py). */
export const LENGTHS: { value: Length; label: string }[] = [
  { value: "short", label: "Short" },
  { value: "standard", label: "Standard" },
  { value: "long", label: "Long" },
];
/** Social platforms with display labels and character limits of posts and replies. */
export const PLATFORMS: { value: Platform; label: string; postLimit: number; replyLimit: number }[] = [
  { value: "x", label: "X (Twitter)", postLimit: 280, replyLimit: 280 },
  { value: "linkedin", label: "LinkedIn", postLimit: 3000, replyLimit: 1250 },
  { value: "instagram", label: "Instagram", postLimit: 2200, replyLimit: 2200 },
  { value: "facebook", label: "Facebook", postLimit: 63206, replyLimit: 8000 },
  { value: "tiktok", label: "TikTok", postLimit: 4000, replyLimit: 150 },
  { value: "youtube", label: "YouTube", postLimit: 5000, replyLimit: 10000 },
];

/** Where a discussion can come from, with the reply limit where the platform has one (Reddit: 10,000). */
export const DISCUSSION_PLATFORMS: { value: DiscussionPlatform; label: string; replyLimit?: number }[] = [
  { value: "reddit", label: "Reddit", replyLimit: 10000 },
  { value: "substack", label: "Substack" },
  ...PLATFORMS.map((p) => ({ value: p.value, label: p.label, replyLimit: p.replyLimit })),
  { value: "forum", label: "Forum / community" },
  { value: "other", label: "Other" },
];

/**
 * Guess the platform from a discussion's link, e.g. "https://www.reddit.com/r/…" → "reddit".
 * @param url The pasted link.
 * @returns The platform, or null when the host is not a known one.
 */
export function platformFromUrl(url: string): DiscussionPlatform | null {
  let host: string;
  try {
    host = new URL(url.trim()).hostname.replace(/^(www|m|old|mobile)\./, "");
  } catch {
    return null;
  }
  const hosts: [DiscussionPlatform, string[]][] = [
    ["reddit", ["reddit.com", "redd.it"]], ["substack", ["substack.com"]], ["linkedin", ["linkedin.com"]], ["youtube", ["youtube.com", "youtu.be"]],
    ["x", ["x.com", "twitter.com"]], ["facebook", ["facebook.com", "fb.com"]], ["instagram", ["instagram.com"]],
    ["tiktok", ["tiktok.com"]],
  ];
  return hosts.find(([, names]) => names.some((n) => host === n || host.endsWith(`.${n}`)))?.[0] ?? null;
}

/** True for asset types made for a platform (a platform is chosen instead of a length): posts, replies,
 * reader questions, video scripts, video prompts (the platform of their caption). */
export function usesPlatform(type: AssetType) {
  return type === "social_post" || type === "social_reply" || type === "reader_question" || type === "video_script"
    || type === "video_prompt";
}

/** The length choice of video prompts: the number of clips (server/generation.py SIZES). */
export const CLIP_COUNTS: { value: Length; label: string }[] = [
  { value: "short", label: "1 clip" },
  { value: "standard", label: "2 clips" },
  { value: "long", label: "3 clips" },
];

/** One clip of a video prompt asset: its heading ("CLIP 1") and its lines (Duration, Prompt, Spoken line, ...). */
export interface VideoClip { title: string; body: string }

/**
 * Split a video prompt asset into its clips and its caption, so each clip can be copied on its own into the video
 * tool. A clip starts at a line "CLIP n" (also with stray Markdown such as **CLIP 1** or ## CLIP 1); the caption
 * starts at "CAPTION:". Citation markers stay (the card shows them; copying removes them).
 * @param text The asset text.
 * @returns The clips in order and the caption text ("" when there is none); no clips when the text has no
 *   "CLIP n" line (an edited text, for example: the card then shows the plain text).
 */
export function videoPromptParts(text: string): { clips: VideoClip[]; caption: string } {
  const clips: VideoClip[] = [];
  let caption: string[] | null = null;
  let current: { title: string; lines: string[] } | null = null;
  const close = () => { if (current) clips.push({ title: current.title, body: current.lines.join("\n").trim() }); };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^[\s*#]+/, "").replace(/\*\*/g, "").trimEnd();
    const clip = /^CLIP\s+(\d+)\b/i.exec(line);
    const cap = /^CAPTION\s*:\s*(.*)$/i.exec(line);
    if (clip) {
      close();
      current = { title: `Clip ${clip[1]}`, lines: [] };
      caption = null;
    } else if (cap) {
      close();
      current = null;
      caption = cap[1] ? [cap[1]] : [];
    } else if (caption) {
      caption.push(raw.trim());
    } else if (current) {
      current.lines.push(raw.trim());
    }
  }
  close();
  return { clips, caption: (caption ?? []).join("\n").trim() };
}

/** True for asset types whose text is checked against the platform's character limit (posts, reader questions,
 * replies). */
export function hasCharLimit(type: AssetType) {
  return type === "social_post" || type === "social_reply" || type === "reader_question";
}

/**
 * Publishable version of a generated text: the [n] citation markers removed, with no stray space left
 * before punctuation. Used for copying and for character counts.
 * @param text Generated text with markers.
 */
export function cleanText(text: string) {
  // Also grouped markers such as [2, 3, 4] or [2-4].
  return text.replace(/[ \t]*\[\d+(?:\s*[,;–-]\s*\d+)*\]/g, "").replace(/[ \t]+([.,;:!?])/g, "$1").trim();
}

/**
 * Name of a "humanize" level (0-100), matching the style levels in server/generation.py.
 * @param value Humanize setting.
 */
export function humanizeLabel(value: number) {
  if (value < 25) return "Polished marketing";
  if (value < 50) return "Balanced";
  if (value < 75) return "Natural, human";
  return "Very human, casual";
}

/** True for assets that can be published on the author's Facebook Page: reader questions, Facebook posts. */
export function isFacebookPost(asset: Pick<Asset, "asset_type" | "platform">) {
  return asset.platform === "facebook" && (asset.asset_type === "reader_question" || asset.asset_type === "social_post");
}

/** Display label of an asset type, e.g. "social_post" → "Social post" (the type itself if unknown). */
export function assetTypeLabel(type: AssetType) {
  return ASSET_TYPES.find((t) => t.value === type)?.label ?? type;
}

/**
 * Short display text for a chunk location.
 * Media locations (start_time set) win; otherwise chapter and page are joined, skipping missing parts.
 * @param loc The chunk location.
 * @returns "ch_04 · p.112" for documents, "00:12:34–00:13:20" for media.
 */
/**
 * API path of a book's cover image (PNG, extracted from the PDF by the server on first request); load it with
 * fileBlobUrl, since it needs the access token.
 * @param sourceId The book (source).
 */
export function coverPath(sourceId: string) {
  return `/sources/${sourceId}/cover`;
}

/**
 * API path of an ad picture (PNG); load it with fileBlobUrl, since it needs the access token.
 * @param imageId The picture.
 */
export function adImagePath(imageId: string) {
  return `/ad-images/${imageId}`;
}

/**
 * The headlines of an ad copy's variants ("Headline: …" lines, also numbered or in bold), without citation markers
 * and quotes, for one-click use as the picture's headline. Empty if the text has none (e.g. older ad copies).
 * @param text The ad copy.
 */
export function adHeadlines(text: string) {
  const found: string[] = [];
  for (const line of text.split("\n")) {
    const m = /^[\s>*#\-\d.)]*(?:\*\*)?\s*(?:variant\s*\d+\s*[:.\-–]\s*)?headline\s*(?:\d+)?\s*(?:\*\*)?\s*[:\-–]\s*(?:\*\*)?(.+?)(?:\*\*)?\s*$/i.exec(line);
    const headline = m && cleanText(m[1]).replace(/^["'“”]+|["'“”]+$/g, "").trim();
    if (headline && !found.includes(headline)) found.push(headline);
  }
  return found;
}

/**
 * API path of a source's uploaded file (the PDF); load it with fileBlobUrl, since it needs the access token.
 * @param sourceId The source.
 */
export function filePath(sourceId: string) {
  return `/sources/${sourceId}/file`;
}

/**
 * Readable book title from a file name, like the server's source_name:
 * "Garden-Cities-of-To-Morrow_Ebenezer-Howard.pdf" → "Garden Cities of To Morrow — Ebenezer Howard".
 * @param filename Stored file name of the source.
 */
export function bookTitle(filename: string) {
  return filename.replace(/\.[^.]+$/, "").replace(/_/g, " — ").replace(/-/g, " ").replace(/\s+/g, " ").trim();
}

/** Where a chunk is, for display: "CHAPTER IV. … · p.9" for books, "00:01:20–00:02:05" for media. */
export function locationLabel(loc: ChunkLocation) {
  if (loc.start_time) return loc.end_time ? `${loc.start_time}–${loc.end_time}` : loc.start_time;
  return [loc.chapter, loc.page != null && `p.${loc.page}`].filter(Boolean).join(" · ");
}

/* ---------- Requests ---------- */
/**
 * Send a request to the API and parse the JSON response.
 * Network failures become "Could not reach the API"; non-2xx responses throw the server's
 * `detail` message (FastAPI's error format) or "API error <status>". 204 responses resolve to undefined.
 * @param path API path starting with "/", appended to API_URL.
 * @param init Optional fetch options (method, headers, body).
 * @returns The parsed response body typed as T.
 * @throws ApiError (non-2xx response, with its status) or Error (server unreachable), with a user-presentable message.
 */
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await send(path, init);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/**
 * Send a request to the API with the user's access token; the error handling of request() without parsing the body.
 * @param path API path starting with "/", appended to API_URL.
 * @param init Optional fetch options (method, headers, body).
 * @returns The successful (2xx) response.
 * @throws ApiError (non-2xx response, with its status) or Error (server unreachable).
 */
async function send(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers);
  const token = await accessToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch {
    throw new Error(`Could not reach the API at ${API_URL}`);
  }
  if (res.status === 401 && token) await signOut(); // the server no longer accepts the session
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(typeof body?.detail === "string" ? body.detail : `API error ${res.status}`, res.status);
  }
  return res;
}

/**
 * Download a file from the API (with the access token, which a plain <img src> or link cannot send) and return a
 * blob: URL for it, valid in this tab until URL.revokeObjectURL.
 * @param path API path of the file, e.g. "/sources/src_1/cover".
 */
export async function fileBlobUrl(path: string) {
  const res = await send(path);
  return URL.createObjectURL(await res.blob());
}

/** File formats of the asset export: CSV with commas, CSV with semicolons (Excel, German locale), Markdown. */
export type ExportFormat = "csv" | "csv_semicolon" | "md";

/**
 * Download the project's assets as a file (GET /assets/export) and save it under the name the server gives
 * (e.g. "assets-social-post-2026-11-16.csv").
 * @param format File format.
 * @param filters Only this asset type and/or book (both optional).
 */
export async function downloadAssets(format: ExportFormat, filters: { asset_type?: AssetType; source_id?: string } = {}) {
  const query = new URLSearchParams({ format });
  if (filters.asset_type) query.set("asset_type", filters.asset_type);
  if (filters.source_id) query.set("source_id", filters.source_id);
  return downloadFile(`/projects/${await projectId()}/assets/export?${query}`, `assets.${format === "md" ? "md" : "csv"}`);
}

/** Periods of the usage export: UTC calendar months, or everything. */
export type UsagePeriod = "this_month" | "last_month" | "all";

/**
 * Download the LLM usage of one period as an Excel workbook (GET /usage/export; sheets Calls, By day, By operation).
 * @param period Which calls.
 * @param scope "me": the user's own calls; "app": all users' (the admin only).
 */
export function downloadUsage(period: UsagePeriod, scope: "me" | "app" = "me") {
  return downloadFile(`/usage/export?period=${period}&scope=${scope}`, "llm-usage.xlsx");
}

/**
 * Download a file from the API and save it under the name the server gives (Content-Disposition), else `fallback`.
 * @returns The file name it was saved as.
 */
async function downloadFile(path: string, fallback: string) {
  const res = await send(path);
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallback;
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

/**
 * Build fetch options for a JSON POST request.
 * @param body Value to serialize as the JSON request body.
 */
function postJson(body: unknown): RequestInit {
  return { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/** GET /me, loaded once per page load (a sign-out reloads the page); forgotten again if it fails. */
let meRequest: Promise<Me> | null = null;
function loadMe() {
  meRequest ??= request<Me>("/me").catch((e: unknown) => {
    meRequest = null;
    throw e;
  });
  return meRequest;
}

/** Id of the signed-in user's own project (client), which every project-scoped call uses. */
async function projectId() {
  return (await loadMe()).project.id;
}

/** One typed function per API endpoint. Project-scoped calls use the user's own project (projectId). All reject with
 * an Error on failure. */
export const api = {
  /** GET /health: status of the API and its services. */
  health: () => request<Health>("/health"),
  /**
   * GET /usage: tokens and costs of model calls so far, with the user's budget.
   * @param limit Number of latest calls to include (default 50).
   * @param scope "me" (default): the user's own calls; "app": all users' calls (the admin only; 403 for others).
   */
  usage: (limit = 50, scope: "me" | "app" = "me") => request<UsageReport>(`/usage?limit=${limit}&scope=${scope}`),
  /** GET /me: the signed-in user, their project and whether they are the admin (cached for the page load). */
  me: () => loadMe(),
  /** GET /projects/{id}: the current project with its counts. */
  getProject: async () => request<Project>(`/projects/${await projectId()}`),

  /** GET /projects/{id}/sources: all sources of the current project. */
  listSources: async () => request<Source[]>(`/projects/${await projectId()}/sources`),
  /** GET /sources/{sourceId}: one source, used to poll ingestion status. */
  getSource: (sourceId: string) => request<Source>(`/sources/${sourceId}`),
  /**
   * POST /projects/{id}/sources: upload a file as a new source; the server then processes it into chunks.
   * Multipart upload via XMLHttpRequest, because fetch() cannot report upload progress.
   * @param file The file to upload (sent as form field "file").
   * @param onProgress Optional callback receiving the sent percentage (0-100).
   * @param store Where the server keeps the file: "supabase" (default) or "server" (its own disk, for large books).
   * @returns The created Source (status "queued"); rejects with the server's error detail on failure.
   */
  uploadSource: async (file: File, onProgress?: (percent: number) => void, store: UploadStore = "supabase") => {
    const [token, project] = await Promise.all([accessToken(), projectId()]);
    return new Promise<Source>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API_URL}/projects/${project}/sources?store=${store}`);
      if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.responseType = "json";
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress?.(Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.response as Source);
        else {
          const detail = xhr.response?.detail;
          reject(new Error(typeof detail === "string" ? detail : `Upload failed (HTTP ${xhr.status})`));
        }
      };
      xhr.onerror = () => reject(new Error(`Could not reach the API at ${API_URL}`));
      const form = new FormData();
      form.append("file", file);
      xhr.send(form);
    });
  },
  /**
   * POST /sources/{sourceId}/ingest: (re)build a source's chunks in the background (Process / Re-index / Retry).
   * @returns The source with status "queued"; poll it to follow the progress.
   */
  ingestSource: (sourceId: string) => request<Source>(`/sources/${sourceId}/ingest`, { method: "POST" }),
  /**
   * GET /sources/{sourceId}/summary: the saved book summary.
   * @returns The summary, or null if none has been created yet (404).
   */
  getSummary: async (sourceId: string): Promise<BookSummary | null> => {
    try {
      return await request<BookSummary>(`/sources/${sourceId}/summary`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  },
  /** POST /sources/{sourceId}/summary: create (or recreate) the book summary; takes some seconds. */
  createSummary: (sourceId: string) => request<BookSummary>(`/sources/${sourceId}/summary`, { method: "POST" }),
  /** GET /sources/{sourceId}/deletion: what deleting the book would also remove (for the confirmation); deletes nothing. */
  previewDeletion: (sourceId: string) => request<SourceDeletion>(`/sources/${sourceId}/deletion`),
  /**
   * DELETE /sources/{sourceId}: remove a book with everything that belongs only to it (file, chunks, summary, the
   * assets made only from it and the chats that only used its passages).
   * @returns What was removed besides the book itself.
   */
  deleteSource: (sourceId: string) => request<SourceDeletion>(`/sources/${sourceId}`, { method: "DELETE" }),

  /**
   * GET /sources/{sourceId}/chunks: one page of a source's chunks.
   * @param sourceId Source whose chunks to list.
   * @param offset Index of the first chunk (default 0).
   * @param limit Page size, 1-100 (default 20).
   */
  listChunks: (sourceId: string, offset = 0, limit = 20) =>
    request<ChunkPage>(`/sources/${sourceId}/chunks?offset=${offset}&limit=${limit}`),
  /**
   * POST /projects/{id}/search: find the chunks that best match a query.
   * @param query Natural-language search text.
   * @param k Number of hits to return (default 5).
   */
  search: async (query: string, k = 5) => request<SearchResponse>(`/projects/${await projectId()}/search`, postJson({ query, k })),
  /**
   * POST /projects/{id}/ask: answer a question from the books (NotebookLM-style), with citations, as a turn of a chat.
   * @param question Natural-language question (follow-ups like "and in chapter 3?" are fine inside a chat).
   * @param k Number of passages to retrieve as context (default 6).
   * @param sourceIds Optional: only use these books (omitted = all books).
   * @param conversationId Optional: continue this chat (omitted = start a new one; the response has its id).
   */
  ask: async (question: string, k = 6, sourceIds?: string[], conversationId?: string) =>
    request<AskResponse>(`/projects/${await projectId()}/ask`,
      postJson({ question, k, source_ids: sourceIds, conversation_id: conversationId })),
  /**
   * POST /help/ask: "Ask the app", a question about using the app, answered from the manual.
   * @param page The view the user has open (AppShell's view id).
   * @param history The chat so far (kept in the browser only); the server uses the last turns.
   */
  askApp: (question: string, page: string, history: HelpTurn[]) =>
    request<HelpResponse>("/help/ask", postJson({ question, page, history: history.slice(-6) })),
  /** GET /projects/{id}/conversations: past "Ask your book" chats without their turns, most recent first. */
  listConversations: async () => request<ConversationInfo[]>(`/projects/${await projectId()}/conversations`),
  /** GET /conversations/{id}: one chat with all its turns. */
  getConversation: (conversationId: string) => request<Conversation>(`/conversations/${conversationId}`),
  /** DELETE /conversations/{id}: delete a chat. */
  deleteConversation: (conversationId: string) => request<void>(`/conversations/${conversationId}`, { method: "DELETE" }),

  /** POST /projects/{id}/generate: generate and store a new asset from a brief. */
  generate: async (body: GenerateRequest) => request<Asset>(`/projects/${await projectId()}/generate`, postJson(body)),
  /** POST /projects/{id}/campaigns: generate a zero-shot campaign kit (3 personas, 5 posts, 1 blurb); takes some seconds. */
  createCampaign: async (body: CampaignRequest) => request<CampaignResponse>(`/projects/${await projectId()}/campaigns`, postJson(body)),
  /** DELETE /projects/{id}/campaigns/{campaignId}: delete a whole campaign kit (all of its assets). */
  deleteCampaign: async (campaignId: string) =>
    request<void>(`/projects/${await projectId()}/campaigns/${campaignId}`, { method: "DELETE" }),
  /** GET /projects/{id}/campaigns: one page of campaign kits (summaries only), newest first. */
  listCampaigns: async (limit: number, offset = 0) =>
    request<CampaignPage>(`/projects/${await projectId()}/campaigns?limit=${limit}&offset=${offset}`),
  /** GET /projects/{id}/campaigns/{campaignId}: the assets of one kit, in the order they were made. */
  getCampaign: async (campaignId: string) => request<Asset[]>(`/projects/${await projectId()}/campaigns/${campaignId}`),
  /** GET /projects/{id}/assets: the generated assets of the current project, oldest first; all, or only those
   * matching the filters. */
  listAssets: async (filters: AssetFilters = {}) => {
    const query = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
    return request<Asset[]>(`/projects/${await projectId()}/assets${query.size ? `?${query}` : ""}`);
  },
  /** PATCH /assets/{assetId}: replace an asset's text with the user's edited version. */
  updateAsset: (assetId: string, text: string) =>
    request<Asset>(`/assets/${assetId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }),
  /** GET /facebook/status: whether the user has a Facebook Page to work on, with its name. */
  facebookStatus: () => request<FacebookStatus>("/facebook/status"),
  /** POST /facebook/connect: the Facebook Login URL; Facebook sends the browser back to `returnTo` (this app's origin). */
  facebookConnect: (returnTo: string) => request<{ url: string }>("/facebook/connect", postJson({ return_to: returnTo })),
  /** GET /facebook/connect/pages: the Pages to choose from after a login that found several. */
  facebookPagesToChoose: () => request<FacebookPageChoice[]>("/facebook/connect/pages"),
  /** POST /facebook/connect/pages/{pageId}: connect one of them. */
  facebookChoosePage: (pageId: string) =>
    request<FacebookStatus>(`/facebook/connect/pages/${encodeURIComponent(pageId)}`, { method: "POST" }),
  /** DELETE /facebook/connection: forget the user's Page. */
  facebookDisconnect: () => request<void>("/facebook/connection", { method: "DELETE" }),
  /** GET /automation: the user's schedule for the marketing agent, its next and last run. */
  automationStatus: () => request<AutomationStatus>("/automation"),
  /** PUT /automation: save the user's schedule (the next run counts from now). */
  automationSave: (schedule: AutomationSchedule) =>
    request<AutomationStatus>("/automation", { ...postJson(schedule), method: "PUT" }),
  /** PUT /automation/paused: pause the schedule or resume it. */
  automationPause: (paused: boolean) =>
    request<AutomationStatus>("/automation/paused", { ...postJson({ paused }), method: "PUT" }),
  /** GET /automation/cycles: the latest cycles, newest first. */
  automationCycles: (limit = 20) => request<AutomationCycle[]>(`/automation/cycles?limit=${limit}`),
  /** POST /automation/run: ask the agent for a run now (the proposal arrives in Telegram). */
  automationRun: () => request<{ status: string }>("/automation/run", { method: "POST" }),
  /** GET /youtube/status: whether the user has connected a YouTube channel, with its name. */
  youtubeStatus: () => request<YouTubeStatus>("/youtube/status"),
  /** POST /youtube/connect: Google's sign-in URL; Google sends the browser back to `returnTo` (this app's origin). */
  youtubeConnect: (returnTo: string) => request<{ url: string }>("/youtube/connect", postJson({ return_to: returnTo })),
  /** DELETE /youtube/connection: forget the user's channel. */
  youtubeDisconnect: () => request<void>("/youtube/connection", { method: "DELETE" }),
  /** GET /youtube/comments: the latest comments on the channel's videos, grouped by video. */
  youtubeComments: (comments = 50) => request<YouTubeThread[]>(`/youtube/comments?comments=${comments}`),
  /** POST /assets/{assetId}/publish/facebook: publish the asset on the user's Facebook Page, once. */
  publishToFacebook: (assetId: string) =>
    request<Asset>(`/assets/${assetId}/publish/facebook`, { method: "POST" }),
  /** GET /assets/{assetId}/images: the ad pictures of an asset, oldest first. */
  listAdImages: (assetId: string) => request<AdImage[]>(`/assets/${assetId}/images`),
  /** POST /assets/{assetId}/images: make an ad picture with the image model (about 15 s, about $0.07). */
  createAdImage: (assetId: string, body: AdImageRequest) => request<AdImage>(`/assets/${assetId}/images`, postJson(body)),
  /** POST /ad-images/{imageId}/publish/facebook: post the picture with `message` as caption on the user's Page, once. */
  publishAdImage: (imageId: string, message: string) =>
    request<AdImage>(`/ad-images/${imageId}/publish/facebook`, postJson({ message })),
  /** DELETE /ad-images/{imageId}: delete an ad picture. */
  deleteAdImage: (imageId: string) => request<void>(`/ad-images/${imageId}`, { method: "DELETE" }),
  /**
   * PUT /sources/{sourceId}/cover: replace a book's cover with the author's own picture (PNG or JPEG, max 10 MB).
   * @param file The picture (sent as form field "file").
   */
  uploadCover: async (sourceId: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    await send(`/sources/${sourceId}/cover`, { method: "PUT", body: form });
  },
  /** DELETE /assets/{assetId}: delete a generated asset. */
  deleteAsset: (assetId: string) => request<void>(`/assets/${assetId}`, { method: "DELETE" }),

  /** GET /api-keys: the user's personal API keys for the MCP servers (without the keys themselves). */
  listApiKeys: () => request<ApiKeyInfo[]>("/api-keys"),
  /** POST /api-keys: create a key; the response holds the key itself, which cannot be shown again. */
  createApiKey: (name: string) => request<ApiKeyCreated>("/api-keys", postJson({ name })),
  /** DELETE /api-keys/{id}: revoke a key; it stops working at once. */
  revokeApiKey: (keyId: string) => request<void>(`/api-keys/${keyId}`, { method: "DELETE" }),

  /** GET /mcp-servers: our MCP servers with their live status and tools. */
  listMcpServers: () => request<McpServer[]>("/mcp-servers"),
  /**
   * POST /mcp-servers/{name}/call: run a tool over MCP; failures come back with ok=false, not as an error.
   * @param server Server name, e.g. "mcp-guardrails".
   * @param tool Tool name.
   * @param args The tool's arguments.
   */
  callMcpTool: (server: string, tool: string, args: Record<string, unknown>) =>
    request<McpCall>(`/mcp-servers/${server}/call`, postJson({ tool, arguments: args })),
  /** GET /mcp-calls: the most recent console calls, newest first. */
  listMcpCalls: () => request<McpCall[]>("/mcp-calls"),

  /** POST /projects/{id}/discussions: run the Discussion Relevance Agent on a pasted discussion (takes up to a minute). */
  analyzeDiscussion: async (body: DiscussionRequest) =>
    request<DiscussionAnalysis>(`/projects/${await projectId()}/discussions`, postJson(body)),
  /** POST /projects/{id}/discussions/scan: search Reddit for threads on a topic, ranked for one book (not saved). */
  scanDiscussions: async (body: ScanRequest) =>
    request<ScanResult>(`/projects/${await projectId()}/discussions/scan`, postJson(body)),
  /** GET /projects/{id}/substack: the author's own Substack publication and its latest posts. */
  substackFeed: async () => request<SubstackFeed>(`/projects/${await projectId()}/substack`),
  /** PUT /projects/{id}/substack: save the publication (its address, a post link or the profile link). */
  setSubstack: async (address: string) =>
    request<SubstackFeed>(`/projects/${await projectId()}/substack`, {
      method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address }) }),
  /** DELETE /projects/{id}/substack: forget the publication. */
  clearSubstack: async () => request<void>(`/projects/${await projectId()}/substack`, { method: "DELETE" }),
  /** GET /projects/{id}/discussions: the saved analyses, newest first. */
  listDiscussions: async () => request<DiscussionAnalysis[]>(`/projects/${await projectId()}/discussions`),
  /** PATCH /discussions/{id}: save the author's edited reply (the agent's suggestion is kept). */
  updateDiscussion: (discussionId: string, reply: string) =>
    request<DiscussionAnalysis>(`/discussions/${discussionId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reply }) }),
  /** GET /facebook/comments (admin only): the latest Page posts that have comments, with them. */
  facebookComments: (posts = 10) => request<FacebookThread[]>(`/facebook/comments?posts=${posts}`),
  /** POST /discussions/{id}/reply/youtube: post the analysis's reply as the user's YouTube channel, once. */
  replyOnYouTube: (discussionId: string) =>
    request<DiscussionAnalysis>(`/discussions/${discussionId}/reply/youtube`, { method: "POST" }),
  /** POST /discussions/{id}/reply/facebook (admin only): post the analysis's reply as the Page, once. */
  replyOnFacebook: (discussionId: string) =>
    request<DiscussionAnalysis>(`/discussions/${discussionId}/reply/facebook`, { method: "POST" }),
  /** DELETE /discussions/{id}: delete a saved analysis. */
  deleteDiscussion: (discussionId: string) => request<void>(`/discussions/${discussionId}`, { method: "DELETE" }),

  /** POST /projects/{id}/verify: check each claim of `text` against the project's sources. */
  verify: async (text: string) => request<VerifyResponse>(`/projects/${await projectId()}/verify`, postJson({ text })),
};

/**
 * Turn any caught value into a message string for display.
 * @param e The value thrown (usually an Error).
 * @returns The error's message, or the value converted to a string.
 */
export function errorMessage(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
