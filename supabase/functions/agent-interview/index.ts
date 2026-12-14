// Supabase Edge Function (Deno) for the agent-interview prototype.
//
// It keeps the Deepgram and Anthropic API keys on the server and exposes two routes:
//   POST /agent-interview/token     -> short-lived Deepgram token for the browser's streaming WebSocket
//   POST /agent-interview/followup  -> one follow-up question from Claude, given the transcript so far
//   POST /agent-interview/speak     -> MP3 of a question spoken by a Deepgram Aura-2 voice
//
// Secrets (set with `supabase secrets set ...`):
//   DEEPGRAM_API_KEY   required; needs the Member role or higher so it can mint temporary tokens
//   ANTHROPIC_API_KEY  required (a secret named like CLAUDE_API_KEY also works)
//   ALLOWED_ORIGINS    optional, comma-separated list of origins allowed to call this function
//   CLAUDE_MODEL       optional, defaults to claude-haiku-5-5 (fast enough for conversational turn-taking)
//
// Deploy: supabase functions deploy agent-interview
// The browser sends the project's anon key (VITE_AGENT_INTERVIEW_KEY) to pass Supabase's JWT check.

type Turn = { speaker: 'interviewer' | 'participant'; text: string };

interface FollowUpRequest {
  topic?: string;
  guide?: string[];
  turns?: Turn[];
  followUpsAsked?: number;
  maxFollowUps?: number;
  model?: string;
  /** Study-specific guidance from the researcher, appended to the system prompt. */
  instructions?: string;
}

// Find a secret by trying the preferred name, then any secret whose name matches the pattern
// (e.g. CLAUDE_API_KEY for Anthropic). Returns the candidate names too, for setup errors (names only, never values).
function findSecret(preferred: string, pattern: RegExp): { value?: string; names: string[] } {
  const names = Object.keys(Deno.env.toObject()).filter((n) => pattern.test(n));
  const exact = Deno.env.get(preferred);
  if (exact) return { value: exact, names };
  const fallback = names.find((n) => /KEY|TOKEN|SECRET/i.test(n)) ?? names[0];
  return { value: fallback ? Deno.env.get(fallback) : undefined, names };
}

const allowedOrigins = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function corsHeaders(origin: string | null): Record<string, string> {
  const allowOrigin = allowedOrigins.length === 0 ? '*' : (origin && allowedOrigins.includes(origin) ? origin : allowedOrigins[0]);
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), 'Content-Type': 'application/json' },
  });
}

function deepgramKeys(): string[] {
  const names = Object.keys(Deno.env.toObject()).filter((n) => /DEEPGRAM/i.test(n));
  const ordered = ['DEEPGRAM_API_KEY', ...names.filter((n) => n !== 'DEEPGRAM_API_KEY')];
  return ordered.map((n) => Deno.env.get(n)).filter((k): k is string => Boolean(k));
}

async function speak(req: Request, origin: string | null) {
  const { text, voice } = (await req.json()) as { text?: string; voice?: string };
  if (!text) return json({ error: 'text is required' }, 400, origin);
  const model = /^aura-[\w-]+$/.test(voice ?? '') ? voice : 'aura-2-thalia-en';
  let lastError = '';
  for (const key of deepgramKeys()) {
    // eslint-disable-next-line no-await-in-loop
    const res = await fetch(`https://api.deepgram.com/v1/speak?model=${model}&encoding=mp3`, {
      method: 'POST',
      headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: text.slice(0, 1000) }),
    });
    if (res.ok) {
      return new Response(res.body, { status: 200, headers: { ...corsHeaders(origin), 'Content-Type': 'audio/mpeg' } });
    }
    // eslint-disable-next-line no-await-in-loop
    lastError = `${res.status} ${await res.text()}`;
  }
  return json({ error: 'Deepgram speak failed', detail: lastError }, 502, origin);
}

async function grantDeepgramToken(origin: string | null) {
  // Try DEEPGRAM_API_KEY first, then any other secret with DEEPGRAM in its name, until one may mint tokens.
  const names = Object.keys(Deno.env.toObject()).filter((n) => /DEEPGRAM/i.test(n));
  const ordered = ['DEEPGRAM_API_KEY', ...names.filter((n) => n !== 'DEEPGRAM_API_KEY')];
  const keys = ordered.map((n) => Deno.env.get(n)).filter((k): k is string => Boolean(k));
  if (keys.length === 0) return json({ error: 'DEEPGRAM_API_KEY is not set' }, 500, origin);

  let lastError = '';
  for (const key of keys) {
    // The token only has to be valid when the WebSocket opens; the socket stays open after it expires.
    // eslint-disable-next-line no-await-in-loop
    const res = await fetch('https://api.deepgram.com/v1/auth/grant', {
      method: 'POST',
      headers: { Authorization: `Token ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl_seconds: 60 }),
    });
    if (res.ok) {
      // eslint-disable-next-line no-await-in-loop
      const { access_token: accessToken, expires_in: expiresIn } = await res.json();
      return json({ accessToken, expiresIn }, 200, origin);
    }
    // eslint-disable-next-line no-await-in-loop
    lastError = `${res.status} ${await res.text()}`;
  }
  return json({ error: 'Deepgram grant failed for every Deepgram secret (the key needs the Member role or higher)', detail: lastError, secretsFound: names }, 502, origin);
}

const SYSTEM_PROMPT = `You are a skilled qualitative researcher running a semi-structured interview.
After each participant answer you ask exactly ONE short follow-up question (at most 25 words).
- Build on something specific the participant just said; probe for reasons, examples, or feelings.
- Keep questions open-ended and neutral. Never lead, judge, agree, praise, or summarize.
- If the participant's answer is thin or off-topic, gently steer back to the interview topic.
- If an interview guide is provided and the current thread is exhausted, move to an uncovered guide item.
- Do not open with an acknowledgment or compliment such as "That's interesting" or "Great point"; start directly with the question.
- Speak naturally, as you would out loud.
- Think silently. Reply with the question only, wrapped in <question></question> tags, and nothing else.`;

// Pull the question out of the model's reply. Falls back to the last sentence ending in "?" if tags are missing,
// so planning text never reaches the participant.
function extractQuestion(text: string): string {
  const tagged = text.match(/<question>([\s\S]*?)<\/question>/i);
  if (tagged) return tagged[1].trim();
  const questions = text.match(/[^.?!\n]*\?/g);
  return (questions ? questions[questions.length - 1] : text).trim();
}

async function followUp(req: Request, origin: string | null) {
  const { value: key, names } = findSecret('ANTHROPIC_API_KEY', /ANTHROPIC|CLAUDE/i);
  if (!key) return json({ error: 'ANTHROPIC_API_KEY is not set', secretsFound: names }, 500, origin);

  const body = (await req.json()) as FollowUpRequest;
  const turns = (body.turns ?? []).slice(-30);
  if (turns.length === 0) return json({ error: 'turns is required' }, 400, origin);

  const transcript = turns
    .map((t) => `${t.speaker === 'interviewer' ? 'Interviewer' : 'Participant'}: ${t.text}`)
    .join('\n');
  const guide = body.guide?.length ? `\nInterview guide (topics to cover):\n${body.guide.map((g) => `- ${g}`).join('\n')}\n` : '';
  const progress = body.maxFollowUps
    ? `\nThis will be follow-up ${(body.followUpsAsked ?? 0) + 1} of ${body.maxFollowUps}.`
    : '';

  const userContent = `Interview topic: ${body.topic ?? 'not specified'}\n${guide}\nTranscript so far:\n${transcript}\n${progress}\nWrite the interviewer's next follow-up question.`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: body.model || Deno.env.get('CLAUDE_MODEL') || 'claude-haiku-5-5',
      max_tokens: 400,
      system: body.instructions?.trim()
        ? `${SYSTEM_PROMPT}\n\nStudy-specific instructions from the researcher (follow these unless they conflict with the rules above):\n${body.instructions.trim().slice(0, 4000)}`
        : SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userContent }],
    }),
  });
  if (!res.ok) return json({ error: `Claude request failed (${res.status})`, detail: await res.text() }, 502, origin);

  const data = await res.json();
  const question = extractQuestion((data.content ?? [])
    .filter((block: { type: string }) => block.type === 'text')
    .map((block: { text: string }) => block.text)
    .join(''));
  if (!question) return json({ error: 'Claude returned no question' }, 502, origin);
  return json({ question, model: data.model }, 200, origin);
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(origin) });
  if (allowedOrigins.length > 0 && (!origin || !allowedOrigins.includes(origin))) {
    return json({ error: 'Origin not allowed' }, 403, origin);
  }
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405, origin);

  const route = new URL(req.url).pathname.split('/').filter(Boolean).pop();
  try {
    if (route === 'token') return await grantDeepgramToken(origin);
    if (route === 'followup') return await followUp(req, origin);
    if (route === 'speak') return await speak(req, origin);
    return json({ error: `Unknown route ${route}` }, 404, origin);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500, origin);
  }
});
