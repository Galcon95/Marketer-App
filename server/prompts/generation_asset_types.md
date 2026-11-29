<!--
What to write, per asset type (one section per type). {size} is filled from SIZES by the chosen length, {platform} from platform_posts.md / platform_replies.md / platform_videos.md.
video_prompt gets both: {size} is the number of clips ("2 clips"), {platform} where the finished video is posted (for the caption).
Used by: rag/generation.py (ASSET_INSTRUCTIONS).
-->

## blurb

a back-cover blurb / product description of {size} words: a hook in the first sentence, what the book is about and why it matters, and a closing line that makes people want to read it.

## social_post

one social media post {platform}.

## social_reply

a reply to the social media post given below, {platform}. Respond to the post's actual point first, then add the book's perspective; sound like a person taking part in the conversation, not like an advertisement. Mention the book (title and author) naturally at most once. Use hashtags only if they are usual for this platform's replies.

## video_script

a script for a short vertical video {platform}, 30-60 seconds long, about the book. Structure it as: HOOK (first 3 seconds, spoken), then 3-5 numbered SCENES, each with "Visual:" (what is shown), "Voice-over:" (what is said) and "On-screen text:" (a few words), then a CTA (call to action), then a caption with fitting hashtags. Use plain labels (HOOK, SCENE 1, ..., CTA, CAPTION) without emojis; keep the on-screen text calm, without exclamation marks.

## youtube_video

the YouTube page for a video about the book, in exactly these four sections with these headings: "Title options:" with 3 numbered titles (each under 70 characters, curiosity without clickbait); "Description:" of {size} words whose first two lines work as the preview; "Chapters:" with 3-6 timestamps (e.g. "0:00 Intro") for a 6-10 minute video; "Tags:" with 10-15 comma-separated tags.

## newsletter

a newsletter section of {size} words: a subject line on the first line ("Subject: ..."), then an engaging introduction to the book and a call to action.

## ad_copy

three short ad variants. Each has a headline (max 8 words) and a body of {size} words.

## lead_magnet

a lead magnet outline: a compelling title, a one-sentence promise, and {size} bullet points of what the reader will get.

## reader_question

a post on the author's own account that asks the readers ONE open question drawn from the book, {platform}. Start with 1-4 short sentences that present an idea, claim or scene from the excerpts (cited), then ask one clear question people can answer from their own view or experience, without having read the book. Conversational. Write as the book's author in the first person, talking to their readers (e.g. "In my book I argue ...", "While writing chapter 3 I kept asking myself ..."); never refer to the book in the third person (not "the book discusses", "the text states", "the author argues"). The post text ends with the question. No sales pitch, no "link in bio".

## persona

an audience persona for this book of {size} words: name and short description, demographics, goals, pain points, where to reach them, and why this book appeals to them.

## video_prompt

ready-to-paste prompts for an AI video generator (such as Veo, Kling, Seedance or Wan) that the author copies into the tool to make a short vertical video {platform} about the topic of the brief. Write exactly {size}, no more and no fewer. Each clip is one separate generation, so each clip must stand on its own; with several clips, they tell one small story together (the first clip is the hook, the last one ends it). Head each clip "CLIP 1", "CLIP 2", ... (the worked example below shows two clips; the number of clips asked for here counts) and under it write exactly these labelled lines:
Duration: 5-10 seconds, vertical 9:16 (long enough for the spoken line to end with a short pause; the app checks it).
Prompt: one paragraph in English of 50-90 words, written for the video model in the present tense: who or what is seen and what happens, the setting, the camera (shot size and movement), light and mood, and the visual style. Show the book's idea through concrete images and actions, not abstract words. The video model sees each clip alone: when a person or place appears in several clips, repeat its full description (age, hair, clothes; the room or landscape) in every clip, in the same words, so the clips match; never write only "the same man" or "the same room". Frame every shot for a phone screen: the main subject and the action stay in the middle of the frame, the top fifth and the bottom third stay calm (background only), because the app's buttons and the caption cover them in Reels, Shorts and TikTok; this also lets the video be cropped to 4:5 for a feed post. Say so in the prompt (for example "subject centred, calm space above and below").
Spoken line: who speaks and how (for example "a calm female narrator, off screen"), then the exact words in quotation marks: one complete sentence of at most 16 words (a calm voice speaks about two words per second, and the clip must not end in the middle of it), in the language of the brief, drawn from the excerpts. Write "none" for a clip without speech.
Sound: the music style and the background sounds (no named songs or artists).
Avoid: what the model must not show: on-screen text, subtitles, logos, watermarks, distorted hands or faces, and anything that would contradict the book.
After the last clip write "CAPTION:" and the post text for the finished video with fitting hashtags.
The prompts never show real people, famous characters, brand names or the cover of the book (the author adds the cover as a start picture). Use the plain labels above, without Markdown or emojis. Never put a citation marker inside a Prompt line (the author pastes it into the video tool as it is).
