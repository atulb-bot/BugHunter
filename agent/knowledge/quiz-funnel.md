---
feature: Flexi Quiz Funnel
keywords: quiz|personality test|lead capture question|scoring|graded test|quiz funnel|/q/[A-Za-z0-9]
---
<!--
FEATURE GUIDE - read by BugHunter (agent/lib/guides.mts). Source: exploration of the live app on the Test account
(2026-12-02) + the automated test tests/quiz-funnel.spec.ts (pages/QuizFunnelPage.ts), which passed end to end.
No personal data in here.
-->

## Quiz funnel rules (short)
- App: Apps -> Flexi Quiz Funnel = APP_URL/quiz-funnel (inside the main app, same login). List shows every quiz with
  status (Live / Draft / Paused), Manual or AI created, version, views / started / completed / leads / lead rate, and
  Edit / Analytics / Responses / More actions. Counters on top: Views, Started, Completed, Leads.
- "New quiz" -> name -> "Create quiz" builds a STARTER quiz: 4 questions (goal, budget, yes/no, lead capture) and 3
  results (Pro / Growth / Starter). Builder steps: 1 Questions · 2 Results · 3 Settings · 4 Leads · 5 Share; top bar:
  Builder / Analytics / Responses, Improve with AI (needs AI credits), Save draft, Publish (then "Publish changes").
- Share works only after Publish: quiz link https://<app>/q/<id>, an iframe embed (data-ff-quiz) and a popup /
  slide-in / exit-intent script (quiz-embed.js, trigger after N seconds / on scroll / exit intent).
- Visitor path: start screen (headline / text / button) -> one question per screen (single choice moves on by itself)
  -> lead form "Your name" + "Your email" -> "See my result" -> result title + description with the score.
- Ready-made test: npm run quiz:full (dashboard card "Flexi Quiz Funnel: full test"); quiz:personality = categories
  scoring + result 1 sends to a URL. Use them instead of writing a new script.

## Builder screens and locators
- Questions: rows in "The visitor's path" ("<question> Single choice 1 logic rule"); editor: textbox "Question",
  "Help text", "Key", checkbox "Required", answers textbox "Answer N" + "Key" + "Autoresponder tags", button
  "Add answer", "Add question", types: Single choice, Multiple choice, Image choice, Yes / No, Dropdown, Text answer,
  Email, Lead capture. Logic: "Add rule" -> combobox Question / What to check / Comparison / Answer / Action / Target.
- Results: per result textbox "Title", "Key", "Description" (merge tags {{lead.name}} {{quiz.score}} {{quiz.pct}}
  {{quiz.result}} {{answers.<key>}}), "Choose image", combobox "After the result" (Just show the result / Recommend
  one of my products (checkout) / Send to one of my funnel pages / Send to a URL), textbox "Tags".
- Settings: Design presets (FlexiFunnels Green, Forest Night, Clean Minimal, Ocean Breeze, Warm Studio, Bold Violet,
  Luxe Midnight, Soft Rose), colours, combobox "Font", Corners / Spacing / Card style / Answers groups; Scoring
  combobox "How results are picked" (Points / Categories (personality) / No scoring), checkboxes "Show the score",
  "Graded test", "Require email before showing the result"; combobox "Progress"; Back button; auto-advance; "Result
  button label"; Start screen "Headline" / "Text" / "Button" (TWO textboxes are named "Text" and "Button" on this
  step - the start screen ones are the LAST); share buttons; privacy link; skip email with ?email= / ?name= /
  ?phone=; WhatsApp button; Project.
- Leads: Autoresponder + "Tags for every lead", "Webhook URL" (POSTs lead, result, score, answers, ad source as
  JSON), follow-up for unfinished quizzes (once, within 7 days), hot-lead email alerts, Facebook CAPI (pick a project).

## Test-case catalogue
- Create / rename / edit questions + answers, add every question type, required vs optional, logic rule skips.
- Results: merge tags filled in, each "After the result" action (checkout, funnel page, URL), tags to autoresponder.
- Scoring: points (score %), categories (personality), none (answer-based), graded test shows right / wrong count.
- Email gate on / off; lead form validation (bad email); ?email= skip; share buttons; WhatsApp button.
- Publish -> link, embed, popup; Pause quiz -> link stops; Publish changes -> new version live.
- Visitors on desktop + mobile with different answers -> different results; Responses list each lead; Analytics
  and the card counters match; webhook JSON arrives (your sheet / Zapier); follow-up after leaving at the email step.

## Bugs / observations
- 2026-12-02: after 2 visitors the card showed "1 views 2 started" - views counted lower than starts (re-test).

## Automation notes
- pages/QuizFunnelPage.ts: open(), create(name), editQuestion(i, text, answers), addQuestion(type, text, answers),
  editResult(i, {title, description, after, url, tags}), settings({...}), leads({webhook, tags}), saveDraft(),
  publish(), share() -> {link, embed, popup}, static take(visitorPage, link, {name, email}, {pick}) -> result,
  tab('Analytics' | 'Responses'), cardText(name).
- Every visitor = a brand-new browser context. The quiz webhook writes name + email into the sheet set in
  Settings -> Product setup (Subscription events URL) when that URL is used.
