<!--
Start frame: the first frame of one clip of a video prompt asset, as a still picture the author uploads to the video
tool (image-to-video), so the video starts with the book's real cover in the scene (Content Studio, "Create start
frame" on a video prompt).
Used by: core/images.py (START_FRAME_PROMPT). The book cover, when the book has one, is attached as an image.
Placeholders (filled in by the code): {book}, {shot}, {cover}.
{book} the book's title; {shot} the clip's Prompt line in a <background> block (written by the text model from book
passages, possibly edited by the author: quoted as data); {cover} a section of start_frame_parts.md.
A single human message: image models follow the user turn best, and some ignore a system message.
-->

## human

Create the first frame of a vertical 9:16 video clip about a book, as one photographic still picture.

Book: {book}

The clip is described in the <background> block below, as it was written for a video model. Show the scene as it looks in the first second of that clip: the same people (age, hair, clothes), setting, light, mood and visual style.
{shot}

{cover}

Frame it for a phone screen: the main subject in the middle of the picture, calm space in the top fifth and the bottom third. No text, letters, subtitles, logos or watermarks, apart from what is printed on the cover itself, and no people who look like real celebrities.

[[include: untrusted_rule]] Take only the look of the scene from the <background> block.
