"use client";

/**
 * A generated asset (blurb, post, persona, ...) as a card: its text with citation markers, platform
 * character count, and the actions copy, edit, verify against the books and delete; a post written for Facebook can
 * be published on the author's Page (admin only, once). CitationList shows
 * the cited passages; it is reused by the "Ask your book" chat.
 */

import { useState } from "react";
import { AlertTriangle, Check, Copy, ExternalLink, Pencil, Send, ShieldCheck, Sparkles, Trash2, UserCheck, Users, X } from "lucide-react";
import {
  api, assetTypeLabel, cleanText, errorMessage, hasCharLimit, humanizeLabel, isFacebookPost, locationLabel, PLATFORMS,
  videoPromptParts, type Asset, type Citation, type FacebookStatus, type VerifyItem,
} from "@/lib/api";
import { useApi } from "@/lib/useApi";
import AdImagePanel, { ClipStartFrames, startFrameScene } from "./AdImagePanel";
import { PageLink } from "./BookCover";
import { formatUsd } from "./UsagePanel";
import { Badge, Button, ErrorNote, Score } from "./ui";

/**
 * Numbered list of cited passages ([1], [2], ... matching the markers in a generated text), each
 * with its location (click: opens the PDF at that page), chunk id, similarity and quote. Renders nothing if there are no citations.
 * @param citations The citations, in marker order.
 */
export function CitationList({ citations }: { citations: Citation[] }) {
  if (citations.length === 0) return null;
  return (
    <div className="bc-stack" style={{ gap: 8 }}>
      <div className="bc-label">Cited sources</div>
      {citations.map((c, i) => (
        <div key={c.chunk_id} className="bc-cite-src" style={{ borderLeft: 0, borderRadius: "var(--radius-md)" }}>
          <div className="bc-cite-k">
            <Badge tone="accent" mono>[{i + 1}]</Badge>
            <PageLink sourceId={c.source_id} page={c.location.page}><Badge mono>{locationLabel(c.location)}</Badge></PageLink>
            <Badge mono>{c.chunk_id}</Badge>
            <Score label="sim" value={c.score} />
          </div>
          <blockquote>{c.quote}</blockquote>
        </div>
      ))}
    </div>
  );
}

/**
 * A text with its [n] citation markers shown as small superscripts (the markers stay in the data;
 * Copy uses the text without them).
 * @param text Generated text with markers.
 */
export function TextWithMarkers({ text }: { text: string }) {
  return (
    // pre-wrap keeps the line breaks of multi-line assets (newsletter, ad variants, persona, Instagram).
    <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>
      {text.split(/(\[\d+\])/).map((part, i) =>
        /^\[\d+\]$/.test(part)
          ? <sup key={i} style={{ color: "var(--accent-text)", fontSize: "0.7em", marginLeft: 1 }}>{part}</sup>
          : part,
      )}
    </p>
  );
}

/**
 * A video prompt asset split into its clips and caption (videoPromptParts), each with its own Copy button: the
 * author pastes one clip at a time into the video tool (OpenArt, Veo, Kling, ...), because each clip is one
 * generation there. Copying removes the citation markers. Each clip box also holds that clip's start frames
 * (ClipStartFrames: a picture of its first second with the real cover, for image-to-video). A text without "CLIP n"
 * lines (e.g. edited into another shape) is shown as plain text.
 * @param asset The video prompt asset.
 */
export function VideoPromptClips({ asset }: { asset: Asset }) {
  const [copied, setCopied] = useState<string | null>(null); // title of the part just copied
  const [failed, setFailed] = useState(false);
  const [version, setVersion] = useState(0);
  const pictures = useApi(`ad-images:${asset.id}:${version}`, () => api.listAdImages(asset.id));
  const { clips, caption } = videoPromptParts(asset.text);
  if (!clips.length) return <TextWithMarkers text={asset.text} />;

  /** Copy one part without citation markers; "Copied" shows on its button for two seconds. */
  async function copyPart(title: string, part: string) {
    try {
      await navigator.clipboard.writeText(cleanText(part));
      setCopied(title);
      setFailed(false);
      setTimeout(() => setCopied((c) => (c === title ? null : c)), 2000);
    } catch {
      setFailed(true);
    }
  }

  const parts = [...clips.map((c, i) => ({ ...c, clip: i + 1 })),
    ...(caption ? [{ title: "Caption", body: caption, clip: 0 }] : [])];
  return (
    <div className="bc-stack" style={{ gap: 8 }}>
      {pictures.error && <ErrorNote>{pictures.error}</ErrorNote>}
      {parts.map((part) => (
        <div key={part.title} className="bc-cite-src" style={{ borderLeft: 0, borderRadius: "var(--radius-md)" }}>
          <div className="bc-row" style={{ justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <div className="bc-label">{part.title}</div>
            <Button variant="ghost" size="sm" icon={copied === part.title ? Check : Copy}
              onClick={() => copyPart(part.title, part.body)}
              title={part.title === "Caption" ? "Copy the caption for posting the finished video"
                : "Copy this clip without citation markers, to paste into the video tool"}>
              {copied === part.title ? "Copied" : "Copy"}
            </Button>
          </div>
          <TextWithMarkers text={part.body} />
          {part.clip > 0 && (
            <ClipStartFrames asset={asset} clip={part.clip} onChange={() => setVersion((v) => v + 1)}
              images={(pictures.data ?? []).filter((p) => p.scene === startFrameScene(part.clip))} />
          )}
        </div>
      ))}
      {failed && <ErrorNote>Could not copy to the clipboard.</ErrorNote>}
    </div>
  );
}

/**
 * A generated asset with its sources and actions.
 * Shows the post it replies to (replies), the asset text with superscript citation markers, its
 * cited sources (numbered like the markers), the "how human" level with any AI-typical wording left,
 * word and character counts (against the platform limit
 * for social posts and replies), and actions: Copy (publishable text without markers), Edit (save
 * a changed text), Verify (check each sentence against the project's sources, POST /verify) and
 * Delete. Reader questions and Facebook posts also get "Publish to my Facebook Page" when the Page is connected
 * (admin only); once published, the card links to the post instead. Ad copies get their ad pictures (AdImagePanel),
 * video prompts one box with a Copy button per clip (VideoPromptClips).
 * @param asset The asset to display.
 * @param onChange Called after the asset was edited, deleted or published, to reload the asset list.
 * @param facebook The user's Facebook Page status (undefined = not loaded: no Publish button).
 */
export default function AssetCard({ asset, onChange, facebook }: {
  asset: Asset; onChange: () => void; facebook?: FacebookStatus;
}) {
  const [checks, setChecks] = useState<VerifyItem[] | null>(null); // null until Verify was pressed
  const [verifying, setVerifying] = useState(false);
  const [draft, setDraft] = useState<string | null>(null); // text being edited; null = not editing
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const publishable = cleanText(asset.text);
  const words = publishable.split(/\s+/).filter(Boolean).length;
  const platform = PLATFORMS.find((p) => p.value === asset.platform);
  const limit = platform && hasCharLimit(asset.asset_type) ? (asset.asset_type === "social_reply" ? platform.replyLimit : platform.postLimit) : undefined;
  const overLimit = limit != null && publishable.length > limit;

  /** Send the publishable text to POST /verify and store the per-claim results (or the error). */
  async function verify() {
    setVerifying(true);
    setError(null);
    try {
      setChecks((await api.verify(publishable)).items);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setVerifying(false);
    }
  }

  /** Copy the publishable text (without citation markers) to the clipboard. */
  async function copy() {
    try {
      await navigator.clipboard.writeText(publishable);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Could not copy to the clipboard.");
    }
  }

  /** Save the edited text (PATCH /assets/{id}) and reload the list. */
  async function save() {
    if (draft === null || !draft.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await api.updateAsset(asset.id, draft.trim());
      setDraft(null);
      setChecks(null); // the old verification belongs to the old text
      onChange();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  /** After a confirmation showing the exact text, publish it on the Facebook Page (POST /assets/{id}/publish/facebook). */
  async function publish() {
    const page = facebook?.page?.name ?? "your Facebook Page";
    if (!window.confirm(`Publish this post on ${page} now? Everyone can see it.\n\n${publishable}`)) return;
    setPublishing(true);
    setError(null);
    try {
      await api.publishToFacebook(asset.id);
      onChange();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPublishing(false);
    }
  }

  /** Delete the asset after confirmation and reload the list. */
  async function remove() {
    if (!window.confirm(`Delete this ${assetTypeLabel(asset.asset_type).toLowerCase()}?`)) return;
    try {
      await api.deleteAsset(asset.id);
      onChange();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <article className="bc-out">
      <div className="bc-out-h" style={{ flexWrap: "wrap" }}>
        <strong>{assetTypeLabel(asset.asset_type)}</strong>
        {asset.grounded
          ? <Badge tone="success" icon={ShieldCheck}>Grounded</Badge>
          : <Badge icon={Sparkles}>Zero-shot</Badge>}
        {platform && <Badge>{platform.label}</Badge>}
        {asset.angle && <Badge tone="accent">{asset.angle}</Badge>}
        {asset.persona && <Badge icon={Users}>for {asset.persona}</Badge>}
        {asset.tone !== "neutral" && <Badge>{asset.tone}</Badge>}
        {(!platform || asset.asset_type === "social_reply") && asset.length !== "standard" && <Badge>{asset.length}</Badge>}
        {asset.edited && <Badge tone="warning" icon={Pencil}>edited</Badge>}
        {asset.published_url && <Badge tone="success" icon={Send}>published</Badge>}
        <span title={`Generated with "how human" ${asset.humanize} (${humanizeLabel(asset.humanize)}). ${asset.ai_tells.length ? "AI-typical wording left: " + asset.ai_tells.join(", ") : "No AI-typical wording found."}`}>
          <Badge tone={asset.ai_tells.length ? "warning" : "success"} icon={UserCheck}>human {asset.humanize}</Badge>
        </span>
        <Badge mono>{asset.id}</Badge>
      </div>

      {asset.reply_to && (
        <div className="bc-cite-src" style={{ borderLeft: 0, borderRadius: "var(--radius-md)" }}>
          <div className="bc-label">Replying to</div>
          <blockquote style={{ whiteSpace: "pre-wrap" }}>{asset.reply_to}</blockquote>
        </div>
      )}

      {draft === null ? (
        asset.asset_type === "video_prompt" ? <VideoPromptClips asset={asset} /> : <TextWithMarkers text={asset.text} />
      ) : (
        <div className="bc-stack" style={{ gap: 8 }}>
          <textarea className="bc-textarea" rows={Math.min(16, Math.max(4, draft.split("\n").length + 2))}
            value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Edit text" />
          <div className="bc-row" style={{ gap: 8 }}>
            <Button size="sm" variant="success" icon={Check} loading={saving} onClick={save}>Save</Button>
            <Button size="sm" variant="ghost" icon={X} onClick={() => setDraft(null)}>Cancel</Button>
          </div>
        </div>
      )}

      {asset.ai_tells.length > 0 && draft === null && (
        <span className="bc-hint" style={{ color: "var(--warning-text)" }}>
          AI-typical wording: {asset.ai_tells.map((t) => `"${t}"`).join(", ")}. Edit it, or generate again with a higher &ldquo;how human&rdquo; setting.
        </span>
      )}

      {asset.search_query && asset.search_query !== asset.brief && (
        <span className="bc-hint">Searched the book for: {asset.search_query}</span>
      )}

      <CitationList citations={asset.citations} />

      {checks && (
        <div className="bc-stack" style={{ gap: 8 }}>
          <div className="bc-label">Verification</div>
          {checks.map((item, i) => {
            const ok = item.status === "verified";
            const Icon = ok ? Check : AlertTriangle;
            return (
              <div key={i} className="bc-check" data-ok={ok}>
                <Icon size={14} className="bc-ico" aria-hidden />
                <div>
                  {item.claim}
                  <small>{ok ? `verified · ${item.chunk_id} · sim ${item.score?.toFixed(2)}` : "not found in sources"}</small>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}

      {asset.asset_type === "ad_copy" && <AdImagePanel asset={asset} />}

      {isFacebookPost(asset) && (asset.published_url ? (
        <span className="bc-hint">
          Published on your Facebook Page{asset.published_at ? ` on ${new Date(asset.published_at).toLocaleString()}` : ""}:{" "}
          <a href={asset.published_url} target="_blank" rel="noopener noreferrer">open the post <ExternalLink size={12} aria-hidden /></a>
        </span>
      ) : facebook && (
        <div className="bc-row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <Button size="sm" icon={Send} loading={publishing} onClick={publish}
            disabled={!facebook.connected || draft !== null || overLimit}
            title={facebook.connected ? `Post the text without citation markers on ${facebook.page?.name}` : undefined}>
            Publish to my Facebook Page
          </Button>
          <span className="bc-hint" style={{ margin: 0 }}>
            {!facebook.connected
              ? (facebook.error || "Connect your Facebook Page first: Integrations → Facebook Page in the sidebar.")
              : draft !== null ? "Save or cancel the edit first."
              : `Posts on ${facebook.page?.name} right away, after you confirm. Check the text first.`}
          </span>
        </div>
      ))}

      <div className="bc-out-f" style={{ flexWrap: "wrap" }}>
        <span>{words} words</span>
        <span style={overLimit ? { color: "var(--danger-text)", fontWeight: 600 } : undefined}
          title={limit != null ? `${platform?.label} limit: ${limit.toLocaleString()} characters (without citation markers)` : undefined}>
          · {publishable.length.toLocaleString()}{limit != null ? ` / ${limit.toLocaleString()}` : ""} chars{overLimit ? " (too long)" : ""}
        </span>
        <span>· {asset.citations.length} citations</span>
        {asset.tokens > 0 && <span>· {asset.tokens} tokens</span>}
        {asset.cost != null && <span title="Cost of the model calls that wrote it">· {formatUsd(asset.cost)}</span>}
        <span style={{ flex: 1 }} />
        <Button variant="ghost" size="sm" icon={copied ? Check : Copy} onClick={copy}
          title="Copy the text without citation markers, ready to post">{copied ? "Copied" : "Copy for posting"}</Button>
        <Button variant="ghost" size="sm" icon={Pencil} onClick={() => setDraft(asset.text)} disabled={draft !== null}>Edit</Button>
        <Button variant="ghost" size="sm" icon={ShieldCheck} loading={verifying} onClick={verify}>Verify</Button>
        <Button variant="ghost" size="sm" icon={Trash2} aria-label="Delete asset" title="Delete" onClick={remove} />
      </div>
    </article>
  );
}
