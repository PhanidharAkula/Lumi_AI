# Lumi AI

**Study what you're about to forget.**

Lumi turns your own course material into flashcards and practice tests, then keeps track of what you remember. Every card has a schedule, and each one comes back right before it would slip from memory. A few minutes a day is enough.

It is live at [studywithlumi.com](https://studywithlumi.com), with a demo on the home page that opens without an account. This branch is a ground-up redesign of the app, kept apart from the live version until it is ready.

![Today](.github/readme/today.png)

## What it does

**Cards from what you already have.** Notes, slides, a PDF, a Word file, code, a photo of the whiteboard or your interview prep. Lumi reads it, scans and handwriting included, and writes exactly as many cards as you ask for, or tells you plainly that the material doesn't hold that many.

**A daily review.** Today shows what is due and nothing else. You turn each card, say how it went, and Lumi decides when to bring it back.

**Memory you can see.** Every class name is highlighted in proportion to how much of it you still remember. The highlight fades as cards come due and fills back in as you review.

![A class](.github/readme/class.png)

**Practice tests.** Ten, twenty or thirty questions written from the files you pick: multiple choice, true or false, and written answers that are marked on meaning rather than wording, with a line of feedback on each. Anything you missed can become a card in one press.

**Ask.** A tutor that answers from your class material and says where the answer came from. It sizes the answer to the question, shows its working, writes maths and code properly, answers in the language you write in, and tells you when your notes don't cover something. It can search the web when you turn that on, and long conversations keep their thread.

![Ask](.github/readme/ask.png)

**Progress.** Your streak, what is in memory for each class, and what is coming due over the next week.

![Review](.github/readme/review.png)

It has a dark theme, works on a phone, and keeps out of the way: no tour, no badges, nothing to click through before you can study.

![Today, in the dark theme](.github/readme/today-dark.png)

## Plans

Free covers everything above, with a weekly allowance of AI use and 100 MB for files. Pro gives five times both, answers read aloud, a more careful mode for hard questions, and four more themes.

## How it is built

A React and TypeScript single-page app styled with Tailwind, on Supabase (Postgres with row-level security on every table, and private file storage) and serverless functions on Vercel. The AI is Anthropic's Claude.

A few decisions behind it:

- **Every AI call is a job the server owns.** The browser says what it wants (cards, a test, an answer, marking) and the server writes the prompt, picks the model and checks the result, so nothing about the AI can be steered from the page.
- **Use is counted in cost, not messages.** Each account has a weekly allowance measured in what its calls really cost, held while a call is running so many at once can't slip past it.
- **Long material is sampled, not cut off.** A 300-page reader is read from beginning to end in excerpts, so cards and tests cover the whole of it and not its first chapters.
- **Decisions are measured.** Prompts and models were chosen on evals against real course notes and stress tests (tutoring, marking, memory in long chats, other languages, pictures, hostile input), and the controls on every screen are covered by browser tests.

## About

Built by Phanidhar Akula. Questions and feedback: [support@studywithlumi.com](mailto:support@studywithlumi.com).
