'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');

const brain = require('../brain');

function fakeStore() {
  return {
    appointments: [],
    callbacks: [],
    saveAppointment(r) {
      this.appointments.push(r);
    },
    saveCallback(r) {
      this.callbacks.push(r);
    },
  };
}

test('greeting mentions both languages', () => {
  const text = brain.greeting(brain.createSession());
  assert.match(text, /English/);
  assert.match(text, /Dari/);
});

test('FAQ: hours question is answered from the knowledge base', async () => {
  const session = brain.createSession();
  const { reply } = await brain.handleUtterance(session, 'What are your hours?', fakeStore());
  assert.match(reply, /Monday to Friday/);
});

test('FAQ: location and cost questions', async () => {
  const session = brain.createSession();
  const store = fakeStore();
  const loc = await brain.handleUtterance(session, 'Where are you located?', store);
  assert.match(loc.reply, /Community Way/);
  const cost = await brain.handleUtterance(session, 'How much does it cost?', store);
  assert.match(cost.reply, /free/i);
});

test('language switch to Dari and back to English', async () => {
  const session = brain.createSession();
  const store = fakeStore();

  const toDari = await brain.handleUtterance(session, 'Dari', store);
  assert.equal(session.lang, 'fa');
  assert.match(toDari.reply, /دری/);

  // FAQ answers follow the selected language.
  const hours = await brain.handleUtterance(session, 'What are your hours?', store);
  assert.match(hours.reply, /دوشنبه/);

  const toEnglish = await brain.handleUtterance(session, 'English please', store);
  assert.equal(session.lang, 'en');
  assert.match(toEnglish.reply, /English/);
});

test('booking flow collects all slots and saves the appointment', async () => {
  const session = brain.createSession();
  const store = fakeStore();

  let r = await brain.handleUtterance(session, 'I want to book an appointment', store);
  assert.match(r.reply, /name/i);

  r = await brain.handleUtterance(session, 'My name is Ahmad Rahimi', store);
  assert.match(r.reply, /phone/i);

  r = await brain.handleUtterance(session, '650 555 0142', store);
  assert.match(r.reply, /day and time/i);

  r = await brain.handleUtterance(session, 'Tuesday at 10 in the morning', store);
  assert.match(r.reply, /appointment for/i);

  r = await brain.handleUtterance(session, 'help with a form', store);
  assert.match(r.reply, /booked/i);
  assert.match(r.reply, /Ahmad Rahimi/);

  assert.equal(store.appointments.length, 1);
  assert.deepEqual(
    {
      name: store.appointments[0].name,
      phone: store.appointments[0].phone,
      dateTime: store.appointments[0].dateTime,
      reason: store.appointments[0].reason,
    },
    {
      name: 'Ahmad Rahimi',
      phone: '6505550142',
      dateTime: 'Tuesday at 10 in the morning',
      reason: 'help with a form',
    }
  );
});

test('booking flow re-asks when the phone number is too short', async () => {
  const session = brain.createSession();
  const store = fakeStore();
  await brain.handleUtterance(session, 'book an appointment', store);
  await brain.handleUtterance(session, 'Sara Ahmadi', store);
  const r = await brain.handleUtterance(session, '123', store);
  assert.match(r.reply, /digit by digit/i);
  assert.equal(store.appointments.length, 0);
});

test('callback flow saves a callback request', async () => {
  const session = brain.createSession();
  const store = fakeStore();

  let r = await brain.handleUtterance(session, 'Can a human call me back?', store);
  assert.match(r.reply, /name/i);

  r = await brain.handleUtterance(session, 'Layla Nazari', store);
  assert.match(r.reply, /phone/i);

  r = await brain.handleUtterance(session, '408-555-0199', store);
  assert.match(r.reply, /callback request is saved/i);

  assert.equal(store.callbacks.length, 1);
  assert.equal(store.callbacks[0].name, 'Layla Nazari');
  assert.equal(store.callbacks[0].phone, '4085550199');
});

test('cancel exits a flow without saving', async () => {
  const session = brain.createSession();
  const store = fakeStore();
  await brain.handleUtterance(session, 'book an appointment', store);
  const r = await brain.handleUtterance(session, 'never mind, cancel', store);
  assert.match(r.reply, /cancelled/i);
  assert.equal(session.flow, null);
  assert.equal(store.appointments.length, 0);
});

test('goodbye ends the call, in English and Dari', async () => {
  const en = brain.createSession();
  const r1 = await brain.handleUtterance(en, 'That is all, goodbye', fakeStore());
  assert.equal(r1.endCall, true);

  const fa = brain.createSession();
  await brain.handleUtterance(fa, 'Dari', fakeStore());
  const r2 = await brain.handleUtterance(fa, 'خدا حافظ', fakeStore());
  assert.equal(r2.endCall, true);
  assert.match(r2.reply, /خدا حافظ/);
});

test('unknown question gets a helpful fallback, not silence', async () => {
  const session = brain.createSession();
  const { reply, endCall } = await brain.handleUtterance(
    session,
    'Do you sell airplane tickets to Mars?',
    fakeStore()
  );
  assert.equal(endCall, false);
  assert.match(reply, /book an appointment|callback/i);
});
