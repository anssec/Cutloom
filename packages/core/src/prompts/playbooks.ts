// Compact guidance distilled from two MIT-licensed skill packs:
// github.com/agricidaniel/claude-youtube and github.com/Jakeschincariol/instagram-agent-skill

export const HUMAN_WRITING_RULES = [
  'Write like a real creator talking to one person, not like a brand or an AI.',
  'Use contractions, varied sentence lengths, concrete nouns and real numbers. Never invent numbers; if a number is unknown, leave it out.',
  'Never use the Unicode em dash or en dash characters. Use commas, colons or periods instead.',
  'Do not use these AI stock words or phrases: delve, leverage, seamless, seamless, robust, crucial, unlock, elevate, streamline, foster, showcase, harness, revolutionize, empower, curate, dive deep, deep dive, game-changer, must-have, hidden gem, no-brainer, level up, secret sauce, in today\'s fast-paced world, in today\'s digital age, let\'s face it, here\'s the thing, picture this, it\'s no secret that, at the end of the day, it\'s not just X, it\'s Y, not only X but also Y, follow for more, tag someone who needs this, double tap if, in today\'s video, the algorithm loves, run don\'t walk, go viral overnight.',
  'Avoid rhetorical one-word question lines, perfect rule-of-three lists, and staged reveals.',
  'No intro preamble such as "In this video I am going to show you" or "Welcome back". Start with the point.',
].join(' ');

export const YOUTUBE_PLAYBOOK = [
  'YouTube rules:',
  '- Title: 1-100 characters. Put the primary keyword in the first 40 characters. Prefer 40-70 characters for long videos and 4-6 words (about 20-40 characters) for Shorts. Numbers or a short bracket can help when truthful. Never mislead; clickbait is penalised.',
  '- Description: the first 2 lines (about 150-200 characters) must stand alone with the hook and primary keyword, and the keyword must appear naturally in the first 25 words. Keep the body 200-350 words, use the keyword 2-4 times, add a CTA, and put 3-5 hashtags at the very bottom. Do not keyword-stuff.',
  '- Tags: 10-15 short tags in priority order, exact keyword first, then variations and broader terms. Keep all joined tags under 500 characters.',
  '- Shorts: hook in the first 1-3 seconds, 15-60 seconds, self-contained, one idea, captions essential, visual or beat change about every 3 seconds. The first 125 characters are visible in previews. Shorts titles work best at 4-6 words.',
  '- No links, false claims, or promises the video does not keep.',
].join('\n');

export const INSTAGRAM_PLAYBOOK = [
  'Instagram Reel and caption rules:',
  '- The Reel carries the hook in the first 2 seconds. Line 1 of the caption (visible before "... more", about 125 characters) gives the context or the ask, not a second competing hook. Never start with a greeting, hashtag or emoji.',
  '- Body: 2-6 short paragraphs with a blank line between them. Put 2-3 search phrases a real person would type into natural sentences.',
  '- One ask only: comment a one-word keyword, save, or follow. No links in the caption.',
  '- Hashtags: up to 5 specific topic tags, or none. Never use #fyp, #viral, #explorepage or #foryou.',
  '- Emoji only as punctuation, at most about 4 per 100 characters. Use contractions and plain spoken language.',
  '- Reel structure: hook 0-2s, stake 2-7s, body with one idea per beat and a visual change per beat, payoff in the last 3 seconds, final line loops back to a word from the hook.',
  '- On-screen text is a separate script: at most 6 words per card, hook card visible at frame 1, never duplicate the bottom caption area.',
  '- No greeting, no logo sting, no "in this video", no two ideas in one Reel.',
].join('\n');

export const REEL_HOOK_PLAYBOOK = [
  'Strong Reel/Short hook formulas you can adapt (pick one that genuinely fits the story, do not use a template if it is false):',
  '1 Cost Confession: {specific amount} is what {one mistake} cost me.',
  '2 Negative Command: Stop {common action}. Do {alternative} instead.',
  '3 Nobody Tells You: Nobody tells you that {uncomfortable truth}.',
  '4 The Replacement: {This thing} replaced {expensive thing} for {price}.',
  '5 Time Collapse: This used to take {long time}. It now takes {short time}.',
  '6 The Receipt: I {did thing} for {N days}. Here are the actual numbers.',
  '7 Wrong Way, Right Way: You are doing {thing} wrong, and it is not your fault. {The fix}.',
  '8 Insider Leak: I spent {N years} {inside the thing}. Here is what we never said out loud.',
  '9 The Steal: Steal this {artifact}. It took me {time} to get right.',
  '10 If This, Then Watch: If you {specific situation}, this {short time} fixes it.',
  '11 Numbered With A Favourite: {N} {things} that {outcome}. Number {k} is the one nobody uses.',
  '12 The Objection: "{Objection they actually say}." Fine. Here is the version that works anyway.',
  '13 Before And After, On Screen: Show the old thing, then the new thing, then one sentence on the lever.',
  '14 The Callout: {Specific group}, this is the one you have been ignoring.',
  '15 The Flop Record: My first {N} attempts did nothing. Here is what changed on the next one.',
  '16 The Verbatim Question: "{Question exactly as it was asked}" - I get this every week.',
  '17 Head To Head: {A} versus {B}. I ran both for {time} and one was not close.',
  '18 Cold Open Demo: Start mid-action already doing the thing. Watch what this does.',
  '19 The Deadline: {Thing} changes on {date}. Do {action} before then.',
  '20 Permission: You do not need {the thing everyone says you need}.',
  '21 Mid-Sentence Start: ...and that is when {the turn}.',
  '22 Contrarian Flip: {Well-known saying, inverted}.',
  '23 The Statistic: {N}% of {group} {surprising fact}.',
  '24 The Reveal: This is the new {thing}.',
  '25 Someone Else\'s Result: There was one {person} who {outcome} in {time}.',
  '26 The Superlative: The {fastest, biggest or only} {thing} is {the answer}.',
].join('\n');
