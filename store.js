'use strict';

/**
 * store.js — persistence for appointments and callback requests.
 *
 * Uses Node's built-in node:sqlite when available (Node >= 22.5), otherwise
 * falls back to a JSON file. Either way the interface is the same:
 *   saveAppointment(record), saveCallback(record),
 *   listAppointments(), listCallbacks()
 */

const fs = require('fs');
const path = require('path');

function createSqliteStore(dbPath) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT, phone TEXT, date_time TEXT, reason TEXT,
      language TEXT, created_at TEXT
    );
    CREATE TABLE IF NOT EXISTS callbacks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT, phone TEXT, language TEXT, created_at TEXT
    );
  `);

  const insertAppointment = db.prepare(
    'INSERT INTO appointments (name, phone, date_time, reason, language, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const insertCallback = db.prepare(
    'INSERT INTO callbacks (name, phone, language, created_at) VALUES (?, ?, ?, ?)'
  );

  return {
    kind: 'sqlite',
    saveAppointment(r) {
      insertAppointment.run(r.name, r.phone, r.dateTime, r.reason, r.language, r.createdAt);
    },
    saveCallback(r) {
      insertCallback.run(r.name, r.phone, r.language, r.createdAt);
    },
    listAppointments() {
      return db.prepare('SELECT * FROM appointments ORDER BY id DESC').all();
    },
    listCallbacks() {
      return db.prepare('SELECT * FROM callbacks ORDER BY id DESC').all();
    },
  };
}

function createJsonStore(filePath) {
  function load() {
    try {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      return { appointments: [], callbacks: [] };
    }
  }
  function save(data) {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
  }
  return {
    kind: 'json',
    saveAppointment(r) {
      const data = load();
      data.appointments.push({ id: data.appointments.length + 1, ...r });
      save(data);
    },
    saveCallback(r) {
      const data = load();
      data.callbacks.push({ id: data.callbacks.length + 1, ...r });
      save(data);
    },
    listAppointments() {
      return load().appointments.slice().reverse();
    },
    listCallbacks() {
      return load().callbacks.slice().reverse();
    },
  };
}

function createStore() {
  const dbPath = process.env.DATABASE_PATH || path.join(__dirname, 'data.db');
  try {
    return createSqliteStore(dbPath);
  } catch (err) {
    console.warn(`node:sqlite unavailable (${err.message}); using JSON file store.`);
    return createJsonStore(path.join(__dirname, 'data.json'));
  }
}

module.exports = { createStore };
