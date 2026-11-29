"""Prompt-engineering choices: temperature per task, worked examples with a section check for the complex formats,
and the style guidance. Model calls are replaced by fakes."""

import pytest
from langchain_core.messages import AIMessage
from langchain_core.runnables import RunnableLambda

from app.core import style
from app.core.llm import TEMPERATURES
from app.core.schemas import GenerateRequest
from app.rag import generation, qa, summary


# ---------- temperature per task ----------
def test_factual_steps_are_deterministic_and_answers_nearly():
    for task in ("condense", "filters", "plan_query", "chapter_summary", "book_overview"):
        assert TEMPERATURES[task] == 0.0
    assert 0.0 < TEMPERATURES["answer"] <= 0.3


def test_summaries_are_written_at_their_task_temperature(monkeypatch):
    seen = []

    def fake_structured(prompt, values, schema, what, temperature=0.7):
        seen.append(temperature)
        return summary.ChapterDigest(is_content=True, summary="A summary."), 1

    monkeypatch.setattr(summary, "structured", fake_structured)
    summary._summarize_chapter({"index": 0, "book": "B", "chapter": "I.", "first_page": 1, "last_page": 2, "text": "t"})
    assert seen == [TEMPERATURES["chapter_summary"]]


def test_chat_answers_use_the_answer_temperature(monkeypatch):
    seen = []

    class Fake:
        def bind_tools(self, tools, tool_choice=None):
            return RunnableLambda(lambda _: AIMessage("", tool_calls=[
                {"name": "QAAnswer", "args": {"answer": "Yes [1].", "used_sources": [1]}, "id": "c1"}]))

    def fake_chat_model(temperature=0.7):
        seen.append(temperature)
        return Fake()

    monkeypatch.setattr(qa, "chat_model", fake_chat_model)
    qa._invoke_answer([], None)
    assert seen == [TEMPERATURES["answer"]]


# ---------- worked examples and the section check ----------
@pytest.mark.parametrize("asset_type", ["video_script", "youtube_video", "video_prompt"])
def test_the_examples_have_every_required_section(asset_type):
    assert generation.missing_sections(asset_type, generation.FORMAT_EXAMPLES[asset_type]) == []


def test_missing_headings_are_found_and_markdown_is_tolerated():
    script = generation.FORMAT_EXAMPLES["video_script"]
    without_cta = "\n".join(line for line in script.splitlines() if not line.startswith("CTA"))
    assert generation.missing_sections("video_script", without_cta) == ["CTA"]
    assert generation.missing_sections("video_script", script.replace("HOOK:", "**HOOK:**")) == []
    assert generation.missing_sections("blurb", "Any text.") == []


def test_examples_go_into_the_instructions_of_their_format_only():
    video = generation.build_instructions(GenerateRequest(asset_type="video_script", platform="tiktok", brief="A teaser."))
    assert "<example>" in video and "SCENE 1" in video
    assert "<example>" not in generation.build_instructions(GenerateRequest(asset_type="blurb", brief="A blurb."))


def test_reply_length_changes_the_platform_rule():
    def reply(length):
        return generation.build_instructions(
            GenerateRequest(asset_type="social_reply", platform="youtube", reply_to="A post.", length=length))
    assert "20-80 words" in reply("standard")  # the default: as before
    assert "150-300 words" in reply("long")
    assert "10-25 words" in reply("short")


def test_a_draft_without_its_headings_is_written_once_more():
    state = {"req": GenerateRequest(asset_type="youtube_video", humanize=0, brief="A review."), "draft": "Title options:\n1. A\n\nTags:\nx",
             "context": []}
    first = {**state, **generation._check_style(state)}
    assert first["missing_sections"] == ["Description:", "Chapters:"]
    assert generation._after_check(first) == "generate"
    second = {**first, **generation._check_style(first)}
    assert generation._after_check(second) == "finalize"  # at most one extra draft


def test_the_second_draft_is_told_what_was_missing(monkeypatch):
    seen = []

    def fake_model(prompt_value):
        seen.append(prompt_value.to_messages()[-1].content)
        return AIMessage("HOOK: ...")

    monkeypatch.setattr(generation, "chat_model", lambda temperature=0.7: RunnableLambda(fake_model))
    req = GenerateRequest(asset_type="video_script", grounded=False, brief="A short teaser.")
    generation._generate({"req": req, "missing_sections": ["CTA", "CAPTION"]})
    assert "lacked these required section headings: CTA, CAPTION" in seen[0]


# ---------- video prompts (for an AI video tool such as OpenArt) ----------
@pytest.mark.parametrize("length,clips", [("short", "1 clip"), ("standard", "2 clips"), ("long", "3 clips")])
def test_video_prompts_take_the_clip_count_from_the_length_and_the_platform_for_the_caption(length, clips):
    text = generation.build_instructions(
        GenerateRequest(asset_type="video_prompt", platform="youtube", length=length, brief="Trust and machines."))
    assert clips in text and "YouTube Shorts" in text
    assert "<example>" in text and "Spoken line:" in text


def test_video_prompts_keep_the_subject_out_of_the_areas_the_apps_cover():
    # Reels, Shorts and TikTok cover the top and bottom with buttons and the caption; centred shots also crop to 4:5.
    text = generation.build_instructions(GenerateRequest(asset_type="video_prompt", brief="Trust and machines."))
    assert "middle of the frame" in text and "cropped to 4:5" in text
    example_prompts = [line for line in generation.FORMAT_EXAMPLES["video_prompt"].splitlines()
                       if line.startswith("Prompt:")]
    assert example_prompts and all("centred" in line for line in example_prompts)


def test_extra_clips_are_cut_to_the_number_asked_for_and_the_caption_stays():
    example = generation.FORMAT_EXAMPLES["video_prompt"]  # two clips
    one = generation.keep_asked_clips(GenerateRequest(asset_type="video_prompt", length="short", brief="x"), example)
    assert "CLIP 1" in one and "CLIP 2" not in one
    assert one.endswith("#booktok") and "Spoken line:" in one
    two = GenerateRequest(asset_type="video_prompt", length="standard", brief="x")
    assert generation.keep_asked_clips(two, example) == example  # not more than asked: unchanged
    blurb = GenerateRequest(asset_type="blurb", length="short", brief="x")
    assert generation.keep_asked_clips(blurb, example) == example  # other formats untouched


@pytest.mark.parametrize("spoken,expected", [
    ('a calm narrator, off screen: "One window, one seed, and no idea what I was doing." [1]', (8, 6)),  # 11 words
    ('a narrator: "Trust grows slowly."', (5, 2)),
    ('a narrator: "City Management is about enabling agency and participation for all citizens."', (8, 6)),
    ('a narrator: „Vertrauen wächst in kleinen Momenten, nicht durch große Worte.“', (8, 5)),  # German quotes
    ("none", (5, 0)),
    ('a narrator: "' + "word " * 40 + '"', (15, 20)),  # too long for any clip: the longest, the author shortens it
])
def test_a_clip_is_long_enough_for_its_spoken_line_to_end(spoken, expected):
    assert generation.clip_seconds(spoken) == expected


def test_the_duration_lines_are_set_from_the_spoken_lines():
    text = ("CLIP 1\nDuration: 5 seconds, vertical 9:16.\nPrompt: A room.\n"
            'Spoken line: a narrator: "One window, one seed, and no idea what I was doing, really, at all." [1]\n\n'
            "CLIP 2\nDuration: 8 seconds, vertical 9:16.\nPrompt: A park.\nSpoken line: none\n\nCAPTION: x")
    fitted = generation.fit_clip_durations(GenerateRequest(asset_type="video_prompt", brief="x"), text)
    assert "Duration: 10 seconds, vertical 9:16 (about 7 s of speech)." in fitted  # 14 words: 7 s + pause > 8
    assert "Duration: 5 seconds, vertical 9:16." in fitted
    assert generation.fit_clip_durations(GenerateRequest(asset_type="blurb", brief="x"), text) == text
    example = generation.FORMAT_EXAMPLES["video_prompt"]  # the worked example already shows fitted durations
    assert generation.fit_clip_durations(GenerateRequest(asset_type="video_prompt", brief="x"), example) == example


def test_the_prompt_line_of_one_clip_is_read_without_markers():
    example = generation.FORMAT_EXAMPLES["video_prompt"]
    first, second = generation.clip_prompt(example, 1), generation.clip_prompt(example, 2)
    assert first.startswith("Close-up of a woman in her thirties") and first.endswith("shallow depth of field.")
    assert second.startswith("The same windowsill months later")
    assert generation.clip_prompt(example, 3) == "" and generation.clip_prompt("An edited text.", 1) == ""
    edited = "**CLIP 1**\nPrompt: A kitchen at dawn [1],\nslow push-in.\nSound: rain."
    assert generation.clip_prompt(edited, 1) == "A kitchen at dawn, slow push-in."  # joined, marker removed


def test_a_video_prompt_without_its_clip_lines_is_written_once_more():
    example = generation.FORMAT_EXAMPLES["video_prompt"]
    without_sound = "\n".join(line for line in example.splitlines() if not line.startswith("Sound:"))
    assert generation.missing_sections("video_prompt", without_sound) == ["Sound:"]


def test_video_prompts_are_never_rewritten_by_the_humanizer():
    # A video model reads them: a rewrite towards a casual voice would loosen the camera and style words.
    req = GenerateRequest(asset_type="video_prompt", humanize=100, brief="Trust and machines.")
    state = {"req": req, "draft": "Imagine a world... CLIP 1", "ai_tells": ["imagine a world"],
             "missing_sections": [], "attempts": 1}
    assert generation._after_check(state) == "finalize"
    blurb = {**state, "req": GenerateRequest(asset_type="blurb", humanize=100, brief="A blurb.")}
    assert generation._after_check(blurb) == "rewrite"  # the same draft as another format would be rewritten


def test_video_prompts_keep_their_platform_and_allow_emojis_in_the_caption():
    req = GenerateRequest(asset_type="video_prompt", platform="tiktok", brief="Trust and machines.")
    assert "video_prompt" in generation.PLATFORM_TYPES
    assert generation.emojis_are_normal(req)


# ---------- banned phrases: kept in the prompt, because measured to help ----------
def test_style_levels_describe_the_voice_without_quoting_patterns():
    for _, text in style.HUMAN_LEVELS:
        assert not [t for t in style.AI_TELLS if t in text.lower()]


def test_the_cliche_list_is_in_the_prompt_from_level_50_on():
    assert "dive into" not in style.style_guidance(25)
    assert "dive into" in style.style_guidance(50)


def test_ai_tells_are_still_found_after_generation():
    assert "dive into" in style.find_ai_tells("Let's dive into this book.")


@pytest.mark.parametrize("text", [
    "This isn't just about voting; it's about continuous dialogue.",
    "It is not only a book, it is a plan.",
    "It's not about winning, it's about listening.",
])
def test_ai_sentence_patterns_are_found(text):
    assert [t for t in style.find_ai_tells(text) if t in style.AI_PATTERNS]


def test_plain_text_has_no_ai_tells():
    assert style.find_ai_tells("People decide where the crews go. I would not trust a machine with that.") == []


def test_posts_are_always_humanized_other_formats_only_on_cliches():
    assert style.should_rewrite([], 60, is_post=True)
    assert not style.should_rewrite([], 59, is_post=True)
    assert not style.should_rewrite([], 80, is_post=False)
    assert style.should_rewrite(["dive into"], 80, is_post=False)
    post = {"req": GenerateRequest(asset_type="reader_question", humanize=60, brief="Ask."), "ai_tells": [],
            "missing_sections": []}
    assert generation._after_check(post) == "rewrite"
    assert generation._after_check({**post, "rewritten": True}) == "finalize"
    newsletter = {**post, "req": GenerateRequest(asset_type="newsletter", humanize=80, brief="News.")}
    assert generation._after_check(newsletter) == "finalize"
