'use strict';

/**
 * server.js — Sada Voice Support
 *
 * Endpoints:
 *   GET  /                    landing page
 *   GET  /health              health check
 *   POST /voice               TwiML that connects the call to Conversation Relay
 *   WS   /relay               Conversation Relay WebSocket (setup/prompt/dtmf/…)
 *   POST /voice-gather        fallback TwiML <Gather> speech flow (trial-friendly)
 *   POST /gather-result       continuation of the <Gather> flow
 *   GET  /admin/appointments  saved appointments + callbacks (ADMIN_TOKEN required)
 */

require('dotenv').config();

const http = require('http');
const path = require('path');
const express = require('express');
const { WebSocketServer } = require('ws');

const brain = require('./brain');
const { createStore } = require('./store');

const PORT = process.env.PORT || 3000;
const store = createStore();

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function publicBaseUrl(req) {
  if (process.env.PUBLIC_BASE_URL) return process.env.PUBLIC_BASE_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
  return `${proto}://${req.headers.host}`;
}

// ---------------------------------------------------------------------------
// Landing page + health
// ---------------------------------------------------------------------------

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'sada-voice-support', store: store.kind });
});

// ---------------------------------------------------------------------------
// Primary flow: Twilio Conversation Relay
// ---------------------------------------------------------------------------

app.post('/voice', (req, res) => {
  const wsUrl = publicBaseUrl(req).replace(/^http/, 'ws') + '/relay';
  const welcome = brain.greeting(brain.createSession());
  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <ConversationRelay url="${escapeXml(wsUrl)}" welcomeGreeting="${escapeXml(welcome)}" />
  </Connect>
</Response>`;
  res.type('text/xml').send(twiml);
});

function attachRelay(server) {
  const wss = new WebSocketServer({ server, path: '/relay' });

  wss.on('connection', (ws) => {
    const session = brain.createSession();
    let callSid = null;

    const speak = (text, endCall = false) => {
      if (ws.readyState !== ws.OPEN) return;
      ws.send(JSON.stringify({ type: 'text', token: text, last: true }));
      if (endCall) {
        // Give the relay a moment to speak before ending the session.
        setTimeout(() => {
          if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'end' }));
        }, 4000);
      }
    };

    ws.on('message', async (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      try {
        switch (msg.type) {
          case 'setup':
            callSid = msg.callSid || null;
            console.log(`[relay] call started sid=${callSid} from=${msg.from || 'unknown'}`);
            break;

          case 'prompt': {
            // msg.voicePrompt is the caller's transcribed speech.
            // Only act on final transcripts.
            if (msg.last === false) break;
            const { reply, endCall } = await brain.handleUtterance(
              session,
              msg.voicePrompt || '',
              store
            );
            speak(reply, endCall);
            break;
          }

          case 'dtmf': {
            // Keypad shortcuts: 1 = English, 2 = Dari, 0 = human callback.
            const shortcuts = { 1: 'English', 2: 'Dari', 0: 'callback' };
            const utterance = shortcuts[msg.digit];
            if (utterance) {
              const { reply, endCall } = await brain.handleUtterance(session, utterance, store);
              speak(reply, endCall);
            }
            break;
          }

          case 'interrupt':
            // Caller barged in while the agent was speaking; nothing to undo —
            // the next prompt message carries what they said.
            console.log(`[relay] interrupt sid=${callSid}`);
            break;

          case 'error':
            console.error('[relay] error from Twilio:', msg.description || msg);
            break;

          default:
            console.log('[relay] unhandled message type:', msg.type);
        }
      } catch (err) {
        console.error('[relay] failed to handle message:', err);
        speak('I am sorry, something went wrong on my side. Please try again in a moment.');
      }
    });

    ws.on('close', () => console.log(`[relay] call ended sid=${callSid}`));
    ws.on('error', (err) => console.error('[relay] socket error:', err.message));
  });
}

// ---------------------------------------------------------------------------
// Fallback flow: TwiML <Gather> speech recognition (works on trial numbers)
// ---------------------------------------------------------------------------

const gatherSessions = new Map(); // CallSid -> brain session

function gatherTwiml(sayText, endCall = false) {
  if (endCall) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(sayText)}</Say>
  <Hangup/>
</Response>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" action="/gather-result" method="POST" speechTimeout="auto" language="en-US">
    <Say>${escapeXml(sayText)}</Say>
  </Gather>
  <Say>I did not hear anything. Please call back when you are ready. Goodbye.</Say>
  <Hangup/>
</Response>`;
}

app.post('/voice-gather', (req, res) => {
  const callSid = req.body.CallSid || `anon-${Date.now()}`;
  const session = brain.createSession();
  gatherSessions.set(callSid, session);
  res.type('text/xml').send(gatherTwiml(brain.greeting(session)));
});

app.post('/gather-result', async (req, res) => {
  const callSid = req.body.CallSid || '';
  let session = gatherSessions.get(callSid);
  if (!session) {
    session = brain.createSession();
    gatherSessions.set(callSid, session);
  }
  const speech = req.body.SpeechResult || '';
  try {
    const { reply, endCall } = await brain.handleUtterance(session, speech, store);
    if (endCall) gatherSessions.delete(callSid);
    res.type('text/xml').send(gatherTwiml(reply, endCall));
  } catch (err) {
    console.error('[gather] failed:', err);
    res
      .type('text/xml')
      .send(gatherTwiml('I am sorry, something went wrong. Please try again.', true));
  }
});

// ---------------------------------------------------------------------------
// Admin: view saved appointments and callback requests
// ---------------------------------------------------------------------------

app.get('/admin/appointments', (req, res) => {
  const expected = process.env.ADMIN_TOKEN;
  if (!expected || req.headers['x-admin-token'] !== expected) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  res.json({
    appointments: store.listAppointments(),
    callbacks: store.listCallbacks(),
  });
});

// ---------------------------------------------------------------------------

const server = http.createServer(app);
attachRelay(server);

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Sada Voice Support listening on port ${PORT} (store: ${store.kind})`);
    console.log('Twilio voice webhook (Conversation Relay): POST /voice');
    console.log('Twilio voice webhook (Gather fallback):    POST /voice-gather');
  });
}

module.exports = { app, server };
