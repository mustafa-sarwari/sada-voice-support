'use strict';

/**
 * brain.js — the conversation brain for Sada Voice Support.
 *
 * Two layers:
 *   1. A built-in rule-based brain (default, zero API keys needed) that
 *      handles greeting, English/Dari language switching, FAQ answers from
 *      knowledge.json, multi-turn appointment booking, and human callback
 *      requests.
 *   2. An optional LLM layer: when OPENAI_API_KEY is set, open-ended
 *      questions are answered by OpenAI chat completions (via fetch, no SDK),
 *      grounded in the same knowledge base. Structured flows (booking,
 *      callback) always stay on the deterministic rule-based path so slot
 *      filling is reliable.
 *
 * A session is a plain object created by createSession() and mutated as the
 * call progresses. handleUtterance() returns { reply, endCall } where
 * `reply` is the text the voice layer should speak.
 */

const knowledge = require('./knowledge.json');

// ---------------------------------------------------------------------------
// Spoken strings, English + Dari (Afghan Persian)
// ---------------------------------------------------------------------------

const STRINGS = {
  en: {
    greeting:
      'Hello, and welcome to Sada Voice Support. I can speak English or Dari. ' +
      'Say "Dari" for Dari, or just keep speaking English. ' +
      'You can ask about our hours, location, and services, book an appointment, ' +
      'or ask for a human to call you back.',
    switched:
      'Of course, we will continue in English. How can I help you today?',
    askName: 'Of course. May I have your full name, please?',
    askPhone: 'Thank you. What is the best phone number to reach you?',
    askPhoneAgain:
      'I did not catch a full phone number. Please say your phone number slowly, digit by digit.',
    askDateTime:
      'What day and time works best for you? For example, Tuesday at 10 in the morning.',
    askReason: 'And what is the appointment for?',
    bookingConfirmed: (s) =>
      `You are all set, ${s.name}. Your appointment is booked for ${s.dateTime} ` +
      `about ${s.reason}. We will call ${s.phone} to confirm. Is there anything else I can help with?`,
    callbackAsk:
      'Of course. May I have your full name and the best phone number, so a team member can call you back?',
    callbackConfirmed: (s) =>
      `Thank you, ${s.name}. Your callback request is saved, and a team member ` +
      `will call ${s.phone} during our open hours. Is there anything else I can help with?`,
    cancelled: 'No problem, I have cancelled that. How else can I help you?',
    notUnderstood:
      'I am sorry, I did not quite catch that. You can ask about our hours, ' +
      'location, or services, say "book an appointment", or say "callback" to talk to a human.',
    goodbye: 'Thank you for calling Sada Voice Support. Take care, and goodbye.',
    hours:
      'We are open Monday to Friday, 9 AM to 5 PM, and Saturday from 10 AM to 2 PM.',
    location:
      'We are at 1200 Community Way, Suite 4. Free parking is in front, and the number 12 bus stops right outside.',
    services:
      'We help with forms and applications, translation, appointment scheduling, ' +
      'and referrals to food, housing, and legal-aid resources.',
    cost: 'Our community support services are free of charge.',
  },
  fa: {
    greeting:
      'سلام! به خط پشتیبانی «صدا» خوش آمدید. من می‌توانم به انگلیسی یا دری صحبت کنم. ' +
      'می‌توانید دربارهٔ ساعت‌های کاری، آدرس و خدمات ما بپرسید، قرار ملاقات بگیرید، ' +
      'یا بخواهید که یکی از همکاران ما با شما تماس بگیرد.',
    switched: 'حتماً، به دری ادامه می‌دهیم. امروز چطور می‌توانم به شما کمک کنم؟',
    askName: 'حتماً. لطفاً نام کامل خود را بگویید.',
    askPhone: 'تشکر. بهترین شمارهٔ تلفن برای تماس با شما چیست؟',
    askPhoneAgain:
      'شمارهٔ تلفن را کامل نشنیدم. لطفاً شمارهٔ خود را آهسته و رقم به رقم بگویید.',
    askDateTime: 'چه روز و چه ساعتی برای شما مناسب است؟ مثلاً سه‌شنبه ساعت ده صبح.',
    askReason: 'دلیل ملاقات شما چیست؟',
    bookingConfirmed: (s) =>
      `قرار ملاقات شما ثبت شد، ${s.name}. برای ${s.dateTime} دربارهٔ ${s.reason}. ` +
      `برای تأیید با شمارهٔ ${s.phone} تماس می‌گیریم. آیا سؤال دیگری دارید؟`,
    callbackAsk:
      'حتماً. لطفاً نام کامل و شمارهٔ تلفن خود را بگویید تا یکی از همکاران ما با شما تماس بگیرد.',
    callbackConfirmed: (s) =>
      `تشکر، ${s.name}. درخواست شما ثبت شد و یکی از همکاران ما در ساعت‌های کاری ` +
      `با شمارهٔ ${s.phone} تماس می‌گیرد. آیا سؤال دیگری دارید؟`,
    cancelled: 'مشکلی نیست، لغو شد. دیگر چطور می‌توانم کمک کنم؟',
    notUnderstood:
      'ببخشید، متوجه نشدم. می‌توانید دربارهٔ ساعت‌های کاری، آدرس یا خدمات ما بپرسید، ' +
      'یا بگویید «قرار ملاقات» تا برای شما وقت بگیرم.',
    goodbye: 'تشکر از تماس شما با خط پشتیبانی «صدا». خدا حافظ و مراقب خود باشید.',
    hours:
      'ما از دوشنبه تا جمعه، ساعت ۹ صبح تا ۵ عصر، و شنبه‌ها از ساعت ۱۰ صبح تا ۲ بعد از ظهر باز هستیم.',
    location: 'آدرس ما ۱۲۰۰ کامیونیتی وی، واحد ۴ است. پارکینگ رایگان در جلو ساختمان موجود است.',
    services:
      'ما در پر کردن فورم‌ها و درخواست‌ها، ترجمه، گرفتن قرار ملاقات و معرفی به خدمات ' +
      'غذایی، مسکن و کمک حقوقی کمک می‌کنیم.',
    cost: 'خدمات پشتیبانی ما کاملاً رایگان است.',
  },
};

// Dari answers for the core FAQs; other FAQs fall back to the English text
// in knowledge.json (and to the LLM layer when it is enabled).
const DARI_FAQ = { hours: 'hours', location: 'location', services: 'services', cost: 'cost' };

// ---------------------------------------------------------------------------
// Intent patterns
// ---------------------------------------------------------------------------

const PATTERNS = {
  toDari: /\b(dari|farsi|persian)\b|دری|فارسی/i,
  toEnglish: /\benglish\b|انگلیسی/i,
  goodbye:
    /\b(goodbye|bye|that'?s all|nothing else|no thanks|no thank you)\b|خدا حافظ|خداحافظ/i,
  cancel: /\b(cancel|never ?mind|forget it|stop)\b|لغو/i,
  booking:
    /\b(book|appointment|schedule|reserve|make an appointment)\b|قرار ملاقات|وقت بگیر|نوبت/i,
  callback:
    /\b(callback|call me back|human|real person|agent|representative|talk to someone)\b|تماس بگیر|انسان|کارمند/i,
};

// ---------------------------------------------------------------------------
// Session helpers
// ---------------------------------------------------------------------------

function createSession() {
  return {
    lang: 'en',
    flow: null, // null | 'booking' | 'callback'
    step: null, // current slot being filled
    slots: {},
    history: [], // {role, content} turns, used by the LLM layer
  };
}

function strings(session) {
  return STRINGS[session.lang] || STRINGS.en;
}

function greeting(session) {
  return STRINGS.en.greeting;
}

function extractPhone(text) {
  const digits = String(text).replace(/\D/g, '');
  return digits.length >= 7 ? digits : null;
}

function extractName(text) {
  const cleaned = String(text)
    .replace(/^(my name is|i am|i'm|this is|نام من|من)\s+/i, '')
    .replace(/[.!?]+$/g, '')
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

// ---------------------------------------------------------------------------
// FAQ matching over knowledge.json
// ---------------------------------------------------------------------------

function matchFaq(text) {
  const lower = String(text).toLowerCase();
  let best = null;
  let bestScore = 0;
  for (const faq of knowledge.faqs) {
    let score = 0;
    for (const keyword of faq.keywords) {
      if (lower.includes(keyword)) score += keyword.length;
    }
    if (score > bestScore) {
      best = faq;
      bestScore = score;
    }
  }
  return bestScore > 0 ? best : null;
}

function faqAnswer(session, faq) {
  if (session.lang === 'fa' && DARI_FAQ[faq.id]) {
    return STRINGS.fa[DARI_FAQ[faq.id]];
  }
  return faq.answer;
}

// ---------------------------------------------------------------------------
// Slot-filling flows (booking + callback)
// ---------------------------------------------------------------------------

const FLOW_STEPS = {
  booking: ['name', 'phone', 'dateTime', 'reason'],
  callback: ['name', 'phone'],
};

function promptFor(session, step) {
  const t = strings(session);
  switch (step) {
    case 'name':
      return session.flow === 'callback' ? t.callbackAsk : t.askName;
    case 'phone':
      return t.askPhone;
    case 'dateTime':
      return t.askDateTime;
    case 'reason':
      return t.askReason;
    default:
      return t.notUnderstood;
  }
}

function startFlow(session, flow) {
  session.flow = flow;
  session.slots = {};
  session.step = FLOW_STEPS[flow][0];
  return promptFor(session, session.step);
}

async function advanceFlow(session, text, store) {
  const t = strings(session);
  const step = session.step;

  // Validate and store the slot the caller just answered.
  if (step === 'name') {
    const name = extractName(text);
    if (!name) return t.askName;
    session.slots.name = name;
  } else if (step === 'phone') {
    const phone = extractPhone(text);
    if (!phone) return t.askPhoneAgain;
    session.slots.phone = phone;
  } else {
    const value = String(text).trim();
    if (!value) return promptFor(session, step);
    session.slots[step] = value;
  }

  // Move to the next slot, or finish the flow.
  const steps = FLOW_STEPS[session.flow];
  const next = steps[steps.indexOf(step) + 1];
  if (next) {
    session.step = next;
    return promptFor(session, next);
  }

  const flow = session.flow;
  const slots = { ...session.slots };
  session.flow = null;
  session.step = null;
  session.slots = {};

  if (store) {
    const record = { ...slots, language: session.lang, createdAt: new Date().toISOString() };
    if (flow === 'booking') await store.saveAppointment(record);
    else await store.saveCallback(record);
  }

  return flow === 'booking' ? t.bookingConfirmed(slots) : t.callbackConfirmed(slots);
}

// ---------------------------------------------------------------------------
// Optional LLM layer (OpenAI chat completions via fetch, no SDK)
// ---------------------------------------------------------------------------

async function llmReply(session, text) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  const org = knowledge.organization;
  const system = [
    `You are the voice agent for ${org.name}, a community support phone line.`,
    'Reply in short, warm, spoken sentences (1-3 sentences). Never use lists, markdown, or emojis — your words are read aloud.',
    session.lang === 'fa'
      ? 'The caller prefers Dari. Reply in Dari (Afghan Persian).'
      : 'Reply in simple, clear English. If the caller writes in Dari, reply in Dari.',
    `Facts you may use: Hours: ${org.hours}. Location: ${org.location}. Services: ${org.services.join('; ')}.`,
    'If the caller wants an appointment or a human, tell them to say "book an appointment" or "callback" and the system will handle it.',
    'Never invent services, prices, or medical/legal advice. Offer a callback instead.',
  ].join(' ');

  const messages = [
    { role: 'system', content: system },
    ...session.history.slice(-8),
    { role: 'user', content: text },
  ];

  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      messages,
      temperature: 0.4,
      max_tokens: 220,
    }),
  });

  if (!response.ok) {
    throw new Error(`OpenAI API error: ${response.status}`);
  }
  const data = await response.json();
  const reply = data.choices?.[0]?.message?.content?.trim();
  return reply || null;
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

/**
 * Handle one caller utterance.
 * @param {object} session  session from createSession()
 * @param {string} text     transcribed caller speech
 * @param {object} [store]  optional { saveAppointment, saveCallback }
 * @returns {Promise<{reply: string, endCall: boolean}>}
 */
async function handleUtterance(session, text, store) {
  const utterance = String(text || '').trim();
  const finish = (reply, endCall = false) => {
    session.history.push({ role: 'user', content: utterance });
    session.history.push({ role: 'assistant', content: reply });
    return { reply, endCall };
  };

  if (!utterance) return finish(strings(session).notUnderstood);

  // Language switching works at any point, even mid-flow.
  if (PATTERNS.toDari.test(utterance) && session.lang !== 'fa') {
    session.lang = 'fa';
    return finish(STRINGS.fa.switched);
  }
  if (PATTERNS.toEnglish.test(utterance) && session.lang !== 'en') {
    session.lang = 'en';
    return finish(STRINGS.en.switched);
  }

  // Goodbye ends the call from anywhere.
  if (PATTERNS.goodbye.test(utterance)) {
    return finish(strings(session).goodbye, true);
  }

  // Inside a booking/callback flow, the utterance answers the current slot
  // (unless the caller cancels).
  if (session.flow) {
    if (PATTERNS.cancel.test(utterance)) {
      session.flow = null;
      session.step = null;
      session.slots = {};
      return finish(strings(session).cancelled);
    }
    return finish(await advanceFlow(session, utterance, store));
  }

  // Start structured flows.
  if (PATTERNS.booking.test(utterance)) {
    return finish(startFlow(session, 'booking'));
  }
  if (PATTERNS.callback.test(utterance)) {
    return finish(startFlow(session, 'callback'));
  }

  // Knowledge-base FAQ.
  const faq = matchFaq(utterance);
  if (faq) return finish(faqAnswer(session, faq));

  // Open-ended question: try the LLM layer, fall back to rules.
  try {
    const reply = await llmReply(session, utterance);
    if (reply) return finish(reply);
  } catch (err) {
    console.error('LLM layer failed, using rule-based fallback:', err.message);
  }

  return finish(strings(session).notUnderstood);
}

module.exports = { createSession, greeting, handleUtterance, matchFaq, knowledge };
