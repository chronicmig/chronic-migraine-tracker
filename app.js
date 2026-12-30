'use strict';
const $ = (id) => document.getElementById(id);
let db;

// 1. Database
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('tracker', 1);
    // Runs only the first time, or when the number above goes up
    request.onupgradeneeded = () =>
      request.result.createObjectStore('entries', { keyPath: 'id', autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function addEntry(entry) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('entries', 'readwrite');
    tx.objectStore('entries').add(entry);
    tx.oncomplete = resolve;          // the data is really written
    tx.onabort = () => reject(tx.error);
  });
}

// 2. Screen
const SYMPTOMS = ['Fatigue', 'Brain fog', 'Muscle pain', 'Headache', 'Exercise intolerance',
  'Dizziness / orthostatic symptoms', 'Breathlessness', 'Palpitations', 'Migraine', 'Other'];
let checkins = [];

// One labelled slider. It counts as empty until you touch it.
function addSlider(parent, name) {
  const label = document.createElement('label');
  const output = document.createElement('output');
  const input = document.createElement('input');
  input.type = 'range';
  input.min = 0;
  input.max = 10;
  input.value = 5;
  input.dataset.name = name;
  output.textContent = '–';
  const mark = () => { input.dataset.set = 'yes'; output.textContent = input.value; };
  input.addEventListener('input', mark);
  input.addEventListener('click', mark);
  label.append(name, output, input);
  $(parent).append(label);
}

const reading = (input) => input.dataset.set ? Number(input.value) : '';

function resetForm() {
  document.querySelectorAll('input').forEach((input) => {
    delete input.dataset.set;
    input.value = input.type === 'range' ? 5 : '';
  });
  document.querySelectorAll('output').forEach((output) => { output.textContent = '–'; });
}

function showSleep() {
  $('sleep').hidden = $('period').value !== 'Morning';
}

function showEntries() {
  const request = db.transaction('entries').objectStore('entries').getAll();
  request.onsuccess = () => {
    // Test entries from version 1.0 have no type, so they are left out
    checkins = request.result.filter((entry) => entry.type === 'checkin');
    $('export').disabled = checkins.length === 0;
    const items = [...checkins].reverse().map((entry) => {
      const li = document.createElement('li');
      const title = document.createElement('strong');
      const detail = document.createElement('span');
      title.textContent = `${new Date(entry.time).toLocaleString()}, ${entry.period.toLowerCase()}`;
      detail.textContent = Object.entries(entry.values)
        .filter(([, value]) => value !== '')
        .map(([name, value]) => `${name === 'Other' && entry.otherName || name} ${value}`)
        .join(', ');
      li.append(title, detail);
      return li;
    });
    $('list').replaceChildren(...items);
  };
}

$('save').addEventListener('click', async () => {
  const values = {};
  document.querySelectorAll('#symptoms input').forEach((input) => {
    values[input.dataset.name] = reading(input);
  });
  const morning = $('period').value === 'Morning';
  const sleepQuality = morning ? reading(document.querySelector('#sleepQuality input')) : '';
  const sleepHours = morning ? $('sleepHours').value : '';
  if ([...Object.values(values), sleepQuality, sleepHours].every((value) => value === '')) {
    $('status').textContent = 'Set at least one score before saving.';
    return;
  }
  $('save').disabled = true;
  try {
    await addEntry({ type: 'checkin', time: Date.now(), period: $('period').value,
      values, otherName: $('otherName').value.trim(), sleepQuality, sleepHours });
    $('status').textContent = 'Saved';
    resetForm();
    showEntries();
  } catch (error) {
    $('status').textContent = 'Not saved. Please try again.';
  }
  $('save').disabled = false;
});

// Export
function cell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@]/.test(text)) text = "'" + text;   // stops Excel running it as a formula
  return '"' + text.replaceAll('"', '""') + '"';
}

$('export').addEventListener('click', async () => {
  const two = (n) => String(n).padStart(2, '0');
  const day = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const rows = [['Date', 'Time', 'Period', ...SYMPTOMS, 'Other name', 'Sleep quality', 'Sleep hours']];
  for (const entry of checkins) {
    const date = new Date(entry.time);
    rows.push([day(date), `${two(date.getHours())}:${two(date.getMinutes())}`, entry.period,
      ...SYMPTOMS.map((name) => entry.values[name]),
      entry.otherName, entry.sleepQuality, entry.sleepHours]);
  }
  // The first character tells Excel the file is UTF-8
  const csv = '\ufeff' + rows.map((row) => row.map(cell).join(',')).join('\r\n');
  const file = new File([csv], `tracker-${day(new Date())}.csv`, { type: 'text/csv' });

  // Phones get the share sheet; computers get a download
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (error) {
      if (error.name !== 'AbortError') $('status').textContent = 'Export failed.';
    }
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

SYMPTOMS.forEach((name) => addSlider('symptoms', name));
addSlider('sleepQuality', 'Sleep quality (0 very poor, 10 very good)');
$('period').value = new Date().getHours() < 14 ? 'Morning' : 'Evening';
$('period').addEventListener('change', showSleep);
showSleep();

// 3. Ask the browser not to clear our data
async function requestPersistence() {
  let granted = false;
  if (navigator.storage && navigator.storage.persist) {
    granted = await navigator.storage.persisted() || await navigator.storage.persist();
  }
  $('storage').textContent = granted
    ? 'Persistent storage: granted'
    : 'Persistent storage: not granted';
}

// 4. Offline support, and ask the service worker for its version
async function startServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (event) => {
    $('version').textContent = event.data.version;
  });
  navigator.serviceWorker.startMessages();
  await navigator.serviceWorker.register('sw.js');
  const registration = await navigator.serviceWorker.ready;
  registration.active.postMessage('version');
}

openDB().then((opened) => {
  db = opened;
  $('save').disabled = false;
  showEntries();
}).catch(() => { $('status').textContent = 'Storage could not be opened.'; });
requestPersistence();
startServiceWorker();
