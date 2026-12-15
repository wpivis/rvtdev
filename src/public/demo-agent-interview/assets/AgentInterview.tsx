import {
  Alert, Badge, Box, Button, Group, Paper, ScrollArea, Stack, Text,
} from '@mantine/core';
import {
  useCallback, useEffect, useRef, useState,
} from 'react';
import { StimulusParams } from '../../../store/types';
import { AvatarState, InterviewerAvatar } from './InterviewerAvatar';

/**
 * Prototype: a semi-structured interview where an agent listens and asks follow-up questions.
 *
 * Audio is streamed to Deepgram Flux (real-time speech-to-text with end-of-turn detection).
 * Each time the participant finishes a turn, the transcript goes to Claude, which writes one follow-up question.
 * API keys stay on the server: see supabase/functions/agent-interview, whose URL goes in VITE_AGENT_INTERVIEW_URL.
 */

interface AgentInterviewParams {
  topic: string;
  openingQuestion: string;
  interviewGuide?: string[];
  /** Extra guidance for the interviewer, e.g. what to probe for or avoid. Added to the system prompt. */
  interviewerInstructions?: string;
  maxFollowUps?: number;
  /** Read questions aloud. */
  speakQuestions?: boolean;
  /** Deepgram Aura voice used to read questions, e.g. aura-2-thalia-en or aura-2-orion-en. Falls back to the browser's voice if it fails. */
  voice?: string;
  /** Flux end-of-turn confidence threshold (0.5-0.9). Higher waits longer before treating a pause as the end of a turn. */
  eotThreshold?: number;
  closingMessage?: string;
  model?: string;
  /** URL of the agent-interview function. Overrides VITE_AGENT_INTERVIEW_URL. */
  functionUrl?: string;
  /** Public Supabase anon key for that function's project. Overrides VITE_AGENT_INTERVIEW_KEY. */
  functionKey?: string;
  /**
   * How much of the interviewer's face to show.
   * "full" (default): next to each question, in the status badge, and large beside the transcript.
   * "small": next to each question and in the status badge only. "off": no face.
   */
  avatar?: 'full' | 'small' | 'off';
}

interface Turn {
  speaker: 'interviewer' | 'participant';
  text: string;
  /** ms since the interview started */
  time: number;
}

type Status = 'idle' | 'connecting' | 'listening' | 'thinking' | 'done' | 'error';

const ENV_FUNCTION_URL = import.meta.env.VITE_AGENT_INTERVIEW_URL as string | undefined;
const ENV_FUNCTION_KEY = import.meta.env.VITE_AGENT_INTERVIEW_KEY as string | undefined;

// AudioWorklet that converts float samples to 16-bit PCM and posts them to the main thread.
const WORKLET_SOURCE = `
class PcmCapture extends AudioWorkletProcessor {
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      const pcm = new Int16Array(channel.length);
      for (let i = 0; i < channel.length; i += 1) {
        const s = Math.max(-1, Math.min(1, channel[i]));
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.port.postMessage(pcm.buffer, [pcm.buffer]);
    }
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
`;

function functionHeaders(key?: string): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) {
    headers.Authorization = `Bearer ${key}`;
    headers.apikey = key;
  }
  return headers;
}

export default function AgentInterview({ parameters, setAnswer }: StimulusParams<AgentInterviewParams>) {
  const {
    topic,
    openingQuestion,
    interviewGuide = [],
    interviewerInstructions,
    maxFollowUps = 3,
    speakQuestions = true,
    voice = 'aura-2-thalia-en',
    eotThreshold = 0.8,
    closingMessage = 'Thank you, that is all of my questions. Please click Next to continue.',
    model,
    avatar = 'full',
  } = parameters;
  const FUNCTION_URL = (ENV_FUNCTION_URL || parameters.functionUrl)?.replace(/\/$/, '');
  const FUNCTION_KEY = ENV_FUNCTION_KEY || parameters.functionKey;

  const [status, setStatus] = useState<Status>('idle');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [partial, setPartial] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState(false);

  const turnsRef = useRef<Turn[]>([]);
  const followUpsRef = useRef(0);
  const inFlightRef = useRef(false);
  const finishedRef = useRef(false);
  const mutedRef = useRef(false);
  const startTimeRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  const saveAnswer = useCallback((done: boolean) => {
    setAnswer({
      status: done,
      answers: { transcript: JSON.stringify(turnsRef.current) },
    });
  }, [setAnswer]);

  const addTurn = useCallback((speaker: Turn['speaker'], text: string) => {
    const turn = { speaker, text, time: Math.round(performance.now() - startTimeRef.current) };
    turnsRef.current = [...turnsRef.current, turn];
    setTurns(turnsRef.current);
    saveAnswer(finishedRef.current);
  }, [saveAnswer]);

  const playerRef = useRef<AudioBufferSourceNode | null>(null);

  // Speak with the browser's built-in voice (fallback).
  const speakWithBrowser = useCallback((text: string) => new Promise<void>((resolve) => {
    if (!('speechSynthesis' in window)) {
      resolve();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  }), []);

  // Speak a question with a Deepgram Aura voice, falling back to the browser voice.
  // The mic stream is muted while speaking so the agent doesn't transcribe itself.
  const speak = useCallback(async (text: string) => {
    if (!speakQuestions) return;
    mutedRef.current = true;
    setSpeaking(true);
    try {
      const res = await fetch(`${FUNCTION_URL}/speak`, {
        method: 'POST',
        headers: functionHeaders(FUNCTION_KEY),
        body: JSON.stringify({ text, voice }),
      });
      if (!res.ok) throw new Error(`speak failed (${res.status})`);
      // Play through the AudioContext opened by the Start click. Browsers (Safari especially) block
      // <audio>.play() that isn't tied to a click, which made later questions fall back to the robotic voice.
      const ctx = audioCtxRef.current;
      if (!ctx) throw new Error('audio context not ready');
      if (ctx.state === 'suspended') await ctx.resume();
      const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
      await new Promise<void>((resolve) => {
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        playerRef.current = source;
        source.onended = () => resolve();
        source.start();
      });
      playerRef.current = null;
    } catch {
      if (!finishedRef.current || text === closingMessage) await speakWithBrowser(text);
    } finally {
      mutedRef.current = false;
      setSpeaking(false);
    }
  }, [FUNCTION_KEY, FUNCTION_URL, closingMessage, speakQuestions, speakWithBrowser, voice]);

  const stopAudio = useCallback(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'CloseStream' }));
      ws.close();
    }
    wsRef.current = null;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    try {
      playerRef.current?.stop();
    } catch {
      // already stopped
    }
    playerRef.current = null;
    audioCtxRef.current?.close();
    audioCtxRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const finish = useCallback(async (withClosing: boolean) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (withClosing) {
      addTurn('interviewer', closingMessage);
      await speak(closingMessage);
    }
    stopAudio();
    setPartial('');
    setStatus('done');
    saveAnswer(true);
  }, [addTurn, closingMessage, saveAnswer, speak, stopAudio]);

  const askFollowUp = useCallback(async () => {
    if (inFlightRef.current || finishedRef.current) return;
    if (followUpsRef.current >= maxFollowUps) {
      await finish(true);
      return;
    }
    inFlightRef.current = true;
    setStatus('thinking');
    try {
      const res = await fetch(`${FUNCTION_URL}/followup`, {
        method: 'POST',
        headers: functionHeaders(FUNCTION_KEY),
        body: JSON.stringify({
          topic,
          guide: interviewGuide,
          instructions: interviewerInstructions,
          turns: turnsRef.current.map(({ speaker, text }) => ({ speaker, text })),
          followUpsAsked: followUpsRef.current,
          maxFollowUps,
          model,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.question) throw new Error(data.error || 'No question returned');
      if (finishedRef.current) return;
      followUpsRef.current += 1;
      addTurn('interviewer', data.question);
      setStatus('listening');
      await speak(data.question);
    } catch (e) {
      setError(`Could not get a follow-up question: ${e instanceof Error ? e.message : String(e)}`);
      setStatus('listening');
    } finally {
      inFlightRef.current = false;
    }
  }, [FUNCTION_KEY, FUNCTION_URL, addTurn, finish, interviewGuide, interviewerInstructions, maxFollowUps, model, speak, topic]);

  // Keep the latest askFollowUp in a ref so the WebSocket handler (created once) always calls the current one.
  const askFollowUpRef = useRef(askFollowUp);
  useEffect(() => {
    askFollowUpRef.current = askFollowUp;
  }, [askFollowUp]);

  const start = useCallback(async () => {
    if (!FUNCTION_URL) {
      setError('VITE_AGENT_INTERVIEW_URL is not set. See the introduction page for setup steps.');
      setStatus('error');
      return;
    }
    // Create the AudioContext synchronously inside the click, before any await, so the browser
    // treats it as user-initiated and lets it play the interviewer's voice later on.
    const audioCtx = new AudioContext();
    audioCtxRef.current = audioCtx;
    audioCtx.resume();
    setError(null);
    setStatus('connecting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
      streamRef.current = stream;

      const tokenRes = await fetch(`${FUNCTION_URL}/token`, { method: 'POST', headers: functionHeaders(FUNCTION_KEY) });
      const tokenData = await tokenRes.json();
      if (!tokenRes.ok || !tokenData.accessToken) throw new Error(tokenData.error || 'No Deepgram token returned');

      const workletUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
      await audioCtx.audioWorklet.addModule(workletUrl);
      URL.revokeObjectURL(workletUrl);

      const query = new URLSearchParams({
        model: 'flux-general-en',
        encoding: 'linear16',
        sample_rate: String(audioCtx.sampleRate),
        eot_threshold: String(eotThreshold),
      });
      const ws = new WebSocket(`wss://api.deepgram.com/v2/listen?${query}`, ['bearer', tokenData.accessToken]);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        const msg = JSON.parse(event.data);
        if (msg.type === 'TurnInfo') {
          if (msg.event === 'EndOfTurn') {
            const text = (msg.transcript || '').trim();
            setPartial('');
            if (text && !finishedRef.current) {
              addTurn('participant', text);
              askFollowUpRef.current();
            }
          } else {
            setPartial(msg.transcript || '');
          }
        } else if (msg.type === 'Error') {
          setError(`Deepgram error: ${msg.description || JSON.stringify(msg)}`);
        }
      };
      ws.onerror = () => setError('The connection to Deepgram failed.');
      ws.onclose = (event) => {
        if (!finishedRef.current && event.code !== 1000) {
          setError(`The connection to Deepgram closed (${event.code} ${event.reason}).`);
          setStatus('error');
        }
      };

      await new Promise<void>((resolve, reject) => {
        ws.addEventListener('open', () => resolve(), { once: true });
        ws.addEventListener('error', () => reject(new Error('Could not open the Deepgram connection')), { once: true });
      });

      // Send ~80 ms chunks, which is what Flux recommends. While the agent speaks, send silence to keep the stream alive.
      const source = audioCtx.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(audioCtx, 'pcm-capture');
      const silentSink = audioCtx.createGain();
      silentSink.gain.value = 0;
      source.connect(worklet).connect(silentSink).connect(audioCtx.destination);

      const chunkSamples = Math.round(audioCtx.sampleRate * 0.08);
      let pending: Int16Array[] = [];
      let pendingLength = 0;
      worklet.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
        const samples = new Int16Array(e.data);
        pending.push(mutedRef.current ? new Int16Array(samples.length) : samples);
        pendingLength += samples.length;
        if (pendingLength >= chunkSamples && ws.readyState === WebSocket.OPEN) {
          const chunk = new Int16Array(pendingLength);
          let offset = 0;
          pending.forEach((p) => {
            chunk.set(p, offset);
            offset += p.length;
          });
          ws.send(chunk.buffer);
          pending = [];
          pendingLength = 0;
        }
      };

      startTimeRef.current = performance.now();
      setStatus('listening');
      addTurn('interviewer', openingQuestion);
      await speak(openingQuestion);
    } catch (e) {
      stopAudio();
      setError(e instanceof Error ? e.message : String(e));
      setStatus('error');
    }
  }, [FUNCTION_KEY, FUNCTION_URL, addTurn, eotThreshold, openingQuestion, speak, stopAudio]);

  // Release the microphone and socket if the participant leaves the page mid-interview.
  useEffect(() => () => stopAudio(), [stopAudio]);

  useEffect(() => {
    viewportRef.current?.scrollTo({ top: viewportRef.current.scrollHeight, behavior: 'smooth' });
  }, [turns, partial]);

  const statusLabel: Record<Status, { label: string; color: string }> = {
    idle: { label: 'Not started', color: 'gray' },
    connecting: { label: 'Connecting…', color: 'yellow' },
    listening: { label: 'Listening', color: 'green' },
    thinking: { label: 'Thinking of a follow-up…', color: 'blue' },
    done: { label: 'Interview complete', color: 'gray' },
    error: { label: 'Error', color: 'red' },
  };

  let avatarState: AvatarState = 'idle';
  if (speaking) avatarState = 'speaking';
  else if (status === 'thinking') avatarState = 'thinking';
  else if (status === 'listening') avatarState = 'listening';
  const showAvatar = avatar !== 'off';
  const lastInterviewerTurn = turns.map((t) => t.speaker).lastIndexOf('interviewer');

  return (
    <Group align="flex-start" justify="center" gap="xl" wrap="nowrap">
      <Stack maw={760} w="100%" gap="md">
        <Group justify="space-between" wrap="nowrap">
          <Text fw={600}>{`Topic: ${topic}`}</Text>
          <Badge
            color={statusLabel[status].color}
            variant="light"
            leftSection={showAvatar ? <InterviewerAvatar state={avatarState} size={18} decorative /> : undefined}
          >
            {statusLabel[status].label}
          </Badge>
        </Group>

        {error && <Alert color="red" title="Something went wrong" withCloseButton onClose={() => setError(null)}>{error}</Alert>}

        <Paper withBorder p="md" radius="md">
          <ScrollArea h={380} viewportRef={viewportRef}>
            <Stack gap="sm">
              {turns.length === 0 && (
              <Text c="dimmed">
                Click Start interview and allow microphone access. Answer each question out loud. When you pause, the interviewer may ask a follow-up.
              </Text>
              )}
              {turns.map((turn, i) => {
                const bubble = (
                  <Paper
                    key={i}
                    p="sm"
                    radius="md"
                    bg={turn.speaker === 'interviewer' ? 'blue.0' : 'gray.0'}
                    ml={turn.speaker === 'participant' ? 'xl' : 0}
                    mr={turn.speaker === 'interviewer' ? 'xl' : 0}
                    style={showAvatar ? { flex: 1 } : undefined}
                  >
                    <Text size="xs" c="dimmed">{turn.speaker === 'interviewer' ? 'Interviewer' : 'You'}</Text>
                    <Text>{turn.text}</Text>
                  </Paper>
                );
                if (!showAvatar) return bubble;
                // Only the latest question's face moves; earlier ones stay still.
                const faceState = i === lastInterviewerTurn ? avatarState : 'idle';
                return (
                  <Group key={i} align="flex-start" gap="sm" wrap="nowrap">
                    <Box w={36} pt={6} style={{ flex: 'none' }}>
                      {turn.speaker === 'interviewer' && <InterviewerAvatar state={faceState} size={36} decorative />}
                    </Box>
                    {bubble}
                  </Group>
                );
              })}
              {partial && (
              <Paper p="sm" radius="md" bg="gray.0" ml={showAvatar ? 'calc(var(--mantine-spacing-xl) + 48px)' : 'xl'} style={{ opacity: 0.6 }}>
                <Text size="xs" c="dimmed">You (speaking…)</Text>
                <Text>{partial}</Text>
              </Paper>
              )}
            </Stack>
          </ScrollArea>
        </Paper>

        <Group justify="center">
          {(status === 'idle' || status === 'error') && (
          <Button onClick={start}>{status === 'error' ? 'Try again' : 'Start interview'}</Button>
          )}
          {(status === 'listening' || status === 'thinking') && (
          <Button variant="outline" color="gray" onClick={() => finish(false)}>Finish interview</Button>
          )}
        </Group>
      </Stack>
      {avatar === 'full' && (
      <Stack visibleFrom="md" align="center" gap="xs" pt={48} w={200} style={{ flex: 'none' }}>
        <Paper bg="gray.0" radius="lg" p="md">
          <InterviewerAvatar state={avatarState} size={160} />
        </Paper>
      </Stack>
      )}
    </Group>
  );
}
