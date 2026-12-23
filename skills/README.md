# Content skills used by Cutloom

These two MIT-licensed skill packs are vendored here as reference playbooks:

- `claude-youtube/` from https://github.com/agricidaniel/claude-youtube (channel SEO, metadata, hooks, retention scripts, Shorts, policy and monetisation guides).
- `instagram-agent-skill/` from https://github.com/Jakeschincariol/instagram-agent-skill (Reel hooks, beat sheets, caption linter, humanizer, viral research and Instagram growth skills).
- `video-editing-skill/` from https://github.com/social-media-skills/video-editing-skill (talking-head first-pass editing: pause tightening, filler removal, punch-ins, audio cleanup, captions and chapters).

Their licences are kept in each folder. The upstream files are unmodified apart from escaping the em-dash and en-dash characters in source/data files so this repository stays free of that typography.

## How Cutloom uses them

Cutloom is not a Claude Code client, so it applies the same rules inside its own content pipeline:

- `packages/core/src/prompts/playbooks.ts` distils the YouTube metadata/SEO/Shorts rules, the Instagram Reel/caption rules, the 26 Reel hook formulas and the human-writing rules.
- Those playbooks are injected into the plan, topic-script and metadata prompts for every job.
- `packages/core/src/domain/humanize.ts` applies the `ig-human` approach to generated copy: em dashes become commas, en dashes become hyphens, curly quotes become straight quotes, invisible characters are removed, and the 154 stock AI phrases from `slop.json` are replaced with plain English outside URLs. All generated plan/script/metadata/subtopic text is cleaned before it is stored.
- The same typography cleanup is applied to burned-in captions and to data returned to the browser, so existing jobs display cleanly too.
- Instagram metadata is capped at 5 targeted hashtags, with generic tags such as #fyp and #viral discouraged in the prompt.
- YouTube metadata asks for keyword-first titles, a keyword-rich opening description, 10-15 priority tags, 3-5 bottom hashtags and Shorts-specific titles/hooks.

If you want a new skill added to the app, drop it under `skills/` and mirror its rules in `playbooks.ts`, or extend the humanizer data.
