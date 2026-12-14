# Sada Voice Support

**A multilingual (English + Dari) AI phone support line — voice-first help for
people the app economy leaves behind.**

Callers phone a Twilio number and simply talk. The agent greets them, switches
between English and Dari on request, answers common questions from a knowledge
base, books appointments through a guided conversation, and takes human
callback requests. No app, no smartphone, no website, no hold music.

Built for the **Twilio Voice AI Hackathon** (Track 1: Voice AI Agent).

> «صدا» (*Sada*) is Dari for “voice.”

---

## The problem

Community services and small businesses increasingly assume everyone has a
smartphone, an app, and fluent English. Immigrants and elders often have none
of those — but almost everyone can make a phone call. When booking help means
navigating a website in a language you are still learning, people go without
help entirely.

## The solution

One phone number. A natural conversation in the caller's language. Real
outcomes:

- **Answers** — hours, location, services, cost, documents to bring, from a
  JSON knowledge base (`knowledge.json`), in English or Dari.
- **Appointment booking** — multi-turn slot filling (name → phone → day/time →
  reason), saved to SQLite for staff.
- **Human callback** — say “callback” or press `0`; the request is saved and a
  team member calls back during open hours.
- **Language switching anytime** — say “Dari” or “English” mid-call, even in
  the middle of booking.

## Architecture

```
Caller ──phone──▶ Twilio number
                     │  POST /voice  (TwiML)
                     ▼
              Conversation Relay ──WebSocket /relay──▶ Node.js + Express
              (speech-to-text +                            │
               text-to-speech)                             ▼
                                              brain.js
                                       ┌───────────┴───────────┐
                                       │ rule-based brain      │
                                       │ (FAQ, booking, Dari)  │
                                       │ + optional LLM layer  │
                                       └───────────┬───────────┘
                                                   ▼
                                          SQLite (appointments,
                                          callback requests)
```

| File | Purpose |
|---|---|
| `server.js` | Express app: TwiML endpoints, Conversation Relay WebSocket, Gather fallback, admin endpoint |
| `brain.js` | Conversation engine: intents, English/Dari strings, slot-filling flows, optional OpenAI layer |
| `knowledge.json` | Organization facts + FAQ entries the agent answers from |
| `store.js` | Persistence: built-in `node:sqlite`, JSON-file fallback |
| `public/index.html` | Landing page explaining the project |
| `test/brain.test.js` | `node:test` suite for the conversation brain |

**Two voice paths, one brain:**

1. **Conversation Relay** (`POST /voice` → `WS /relay`) — Twilio streams
   transcribed speech to our WebSocket (`setup`, `prompt`, `dtmf`,
   `interrupt`, `error` messages) and speaks our text replies. Natural,
   interruptible conversation.
2. **Gather fallback** (`POST /voice-gather` → `POST /gather-result`) — classic
   TwiML `<Gather input="speech">`, so the exact same brain runs on a plain
   Twilio trial number without Conversation Relay.

**Two brain layers:**

1. **Rule-based (default, zero API keys)** — deterministic FAQ matching,
   language switching, and booking/callback slot filling. The demo works
   completely offline from any AI vendor.
2. **LLM (optional)** — set `OPENAI_API_KEY` and open-ended questions are
   answered by OpenAI chat completions (plain `fetch`, no SDK), grounded in
   the knowledge base and instructed to reply in short spoken sentences in the
   caller's language. Structured flows always stay deterministic.

## Setup

Requirements: Node.js ≥ 22.5 (for built-in `node:sqlite`; older Node falls
back to a JSON store automatically).

```bash
npm install
cp .env.example .env
npm start
```

Environment variables (see `.env.example`):

| Variable | Required | Purpose |
|---|---|---|
| `PORT` | no | Listen port (default `3000`) |
| `PUBLIC_BASE_URL` | no | Public base URL, used to build the relay WebSocket URL; derived from the request Host if unset |
| `OPENAI_API_KEY` | no | Enables the LLM layer; empty = rule-based brain |
| `OPENAI_MODEL` | no | Default `gpt-4o-mini` |
| `ADMIN_TOKEN` | yes, for admin | Protects `GET /admin/appointments` (send as `x-admin-token` header) |
| `DATABASE_PATH` | no | SQLite file path (default `./data.db`) |

### Connect a Twilio number

1. Deploy the server anywhere with a public HTTPS URL (or tunnel locally,
   e.g. `ngrok http 3000`).
2. In the [Twilio Console](https://console.twilio.com), open your phone
   number's configuration.
3. Under **Voice → A call comes in**, set the webhook to:
   - `https://your-host/voice` for Conversation Relay, **or**
   - `https://your-host/voice-gather` for the trial-friendly fallback.
4. Call the number and talk.

> Conversation Relay note: it is not available on trial accounts by default —
> request the hackathon promo/upgrade from Twilio, or use the Gather fallback,
> which needs nothing special.

### View bookings

```bash
curl -H "x-admin-token: YOUR_ADMIN_TOKEN" https://your-host/admin/appointments
```

Returns saved appointments and callback requests as JSON.

## Demo script

Call the number and say exactly this (works in both voice paths):

1. **“Dari.”** → The agent switches to Dari.
2. **“What are your hours?”** → Answered in Dari from the knowledge base.
3. **“English.”** → Switches back.
4. **“I want to book an appointment.”**
   - “My name is Ahmad Rahimi.”
   - “650 555 0142.”
   - “Tuesday at 10 in the morning.”
   - “Help with a form.”
   → Booking confirmed aloud and saved (visible via `/admin/appointments`).
5. **“Can a human call me back?”** → Callback flow (name, phone), saved.
6. **“Goodbye.”** → Polite sign-off, call ends.

Keypad shortcuts during a Conversation Relay call: `1` English, `2` Dari,
`0` human callback.

## Tests

```bash
npm test
```

Covers greeting, FAQ answers, English↔Dari switching, the full booking flow
(including phone-number validation), callback requests, cancellation, and
goodbye handling.

## How this maps to the judging criteria

- **Technological implementation** — Real-time voice agent on Twilio
  Conversation Relay (WebSocket protocol: setup/prompt/dtmf/interrupt/error),
  a deterministic slot-filling dialogue engine, optional grounded LLM layer,
  SQLite persistence, and a Gather fallback sharing the same brain.
- **Design** — Voice-first UX for callers with no smartphone: short spoken
  sentences, language switching at any moment, keypad shortcuts, graceful
  fallbacks instead of dead ends.
- **Potential impact** — Directly serves immigrants and elders who are locked
  out of app/website-only services; the same pattern fits any community
  organization or small-business front desk.
- **Innovation** — Dari (Afghan Persian) voice support is almost nonexistent in
  commercial phone systems; combining it with structured booking and human
  escalation in one line is the differentiator.
- **Presentation** — Landing page, this README, a word-for-word demo script,
  and a test suite that proves the flows work.

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Mustafa Sarwari.
