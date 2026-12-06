import { DEFAULT_SETTINGS } from './config.js';

const KEYS = {
  SETTINGS: 'roadtalk_settings_v1',
  TRIPS: 'roadtalk_trips_v1',
  VOCAB: 'roadtalk_vocab_v1',
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(KEYS.SETTINGS);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(KEYS.SETTINGS, JSON.stringify(settings));
  } catch (err) {
    console.warn('No se pudo guardar la configuración:', err);
  }
}

export function loadTrips() {
  try {
    const raw = localStorage.getItem(KEYS.TRIPS);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveTrip(trip) {
  const trips = loadTrips();
  const next = [trip, ...trips.filter((t) => t.id !== trip.id)].slice(0, 40);
  try {
    localStorage.setItem(KEYS.TRIPS, JSON.stringify(next));
  } catch (err) {
    console.warn('No se pudo guardar el viaje:', err);
  }
  return next;
}

export function deleteTrip(tripId) {
  const trips = loadTrips().filter((t) => t.id !== tripId);
  try {
    localStorage.setItem(KEYS.TRIPS, JSON.stringify(trips));
  } catch {}
  return trips;
}

export function loadVocab() {
  try {
    const raw = localStorage.getItem(KEYS.VOCAB);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function toggleVocabItem(item) {
  const list = loadVocab();
  const normalized = (item.term || '').trim().toLowerCase();
  const exists = list.some((v) => v.term.trim().toLowerCase() === normalized);
  const next = exists
    ? list.filter((v) => v.term.trim().toLowerCase() !== normalized)
    : [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          term: item.term,
          translation: item.translation || '',
          example: item.example || '',
          pronunciationHint: item.pronunciationHint || '',
          savedAt: new Date().toISOString(),
        },
        ...list,
      ].slice(0, 200);
  try {
    localStorage.setItem(KEYS.VOCAB, JSON.stringify(next));
  } catch {}
  return { list: next, saved: !exists };
}

export function isVocabSaved(term, vocabList = loadVocab()) {
  const normalized = (term || '').trim().toLowerCase();
  return vocabList.some((v) => v.term.trim().toLowerCase() === normalized);
}

export function computeStats(trips) {
  const totalTrips = trips.length;
  const totalMinutes = Math.round(
    trips.reduce((acc, t) => acc + (t.durationSec || 0), 0) / 60
  );
  const scores = trips
    .map((t) => t.report?.overallScore)
    .filter((s) => typeof s === 'number' && !Number.isNaN(s));
  const avgScore = scores.length
    ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
    : null;

  return { totalTrips, totalMinutes, avgScore };
}
