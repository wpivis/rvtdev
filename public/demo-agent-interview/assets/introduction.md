# Agent Interview (Prototype)

This demo is a proof of concept for running a **semi-structured interview** in reVISit. You answer questions out loud. An AI interviewer listens and, each time you finish a thought, asks one follow-up question.

On the next page, click **Start interview** and allow microphone access. Headphones work best. When the interviewer has asked its follow-up questions, or when you click **Finish interview**, click **Next**.

> **Privacy note:** your audio is streamed to Deepgram for transcription, and the transcript is sent to Anthropic's Claude to write follow-up questions. Only the text transcript is saved with your answers.

## How it works

* Speech is streamed to [Deepgram Flux](https://deepgram.com/flux), which transcribes in real time and detects when you've finished a turn.
* At the end of each turn, the transcript, the interview topic and an optional interview guide go to Claude, which writes one open-ended follow-up.
* The question is read aloud with a [Deepgram Aura-2](https://developers.deepgram.com/docs/tts-models) voice (`voice` parameter; turn off with `speakQuestions: false`), and the microphone is muted while it speaks.
* The full transcript is saved as the `transcript` answer, a JSON list of `{ speaker, text, time }` turns.

## Setup for study designers

API keys never go to the browser. A small server function holds them:

1. Deploy `supabase/functions/agent-interview` to a Supabase project:
   `supabase functions deploy agent-interview`
2. Set its secrets:
   `supabase secrets set DEEPGRAM_API_KEY=... ANTHROPIC_API_KEY=... ALLOWED_ORIGINS=https://your-study-site`
   The Deepgram key needs the **Member** role or higher, because the function uses it to mint short-lived tokens for the browser.
3. In `.env.local`, set `VITE_AGENT_INTERVIEW_URL` to the function's URL, such as `https://<project-ref>.supabase.co/functions/v1/agent-interview`, and `VITE_AGENT_INTERVIEW_KEY` to the project's anon key (the function requires a Supabase JWT by default).

Instead of the env vars, you can set `functionUrl` and `functionKey` (the public anon key) in the component's `parameters`. This demo does that, so it runs on the hosted preview. Set `ALLOWED_ORIGINS` on the function so only your study site can use it.

Configure the interview in `config.json` with the component's `parameters`: `topic`, `openingQuestion`, `interviewGuide`, `interviewerInstructions`, `maxFollowUps`, `speakQuestions`, `eotThreshold`, `voice`, `model`, `functionUrl` and `functionKey`.
