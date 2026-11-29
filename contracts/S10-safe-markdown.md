# S10: model-written Markdown → safe display

Input: any string a model wrote. Output: an HTML string.

- All text is escaped first (`&`, `<`, `>`, `"`, `'`), so nothing the model writes can become a tag, attribute, script or style.
- Then only these Markdown forms are turned into tags, with no attributes at all: headings `#`–`####` (shown as `h3`–`h6`), paragraphs `p`, `strong` (`**x**`), `em` (`*x*` or `_x_`), inline `code`, fenced code `pre><code`, `blockquote` (`>`), lists `ul`/`ol`/`li` (one level of nesting), `hr` (`---`), line breaks inside a paragraph `br`.
- Links are shown as their text followed by the address in brackets, not as clickable links. Images are shown as their alt text.
- Output contains no tag outside that list and no `=` inside any tag.
- Draft text (prose) is not run through this; drafts are shown as plain text with line breaks kept, so the highlight positions from S9 line up with the characters.
