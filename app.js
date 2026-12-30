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

function addEntry(level) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('entries', 'readwrite');
    tx.objectStore('entries').add({ level, time: Date.now() });
    tx.oncomplete = resolve;          // the data is really written
    tx.onabort = () => reject(tx.error);
  });
}

// 2. Screen
function showEntries() {
  const request = db.transaction('entries').objectStore('entries').getAll();
  request.onsuccess = () => {
    const items = request.result.reverse().map((entry) => {
      const li = document.createElement('li');
      const time = document.createElement('time');
      const level = document.createElement('strong');
      time.dateTime = new Date(entry.time).toISOString();
      time.textContent = new Date(entry.time).toLocaleString();
      level.textContent = entry.level;
      li.append(time, level);
      return li;
    });
    $('list').replaceChildren(...items);
  };
}

$('level').addEventListener('input', () => { $('value').value = $('level').value; });

$('save').addEventListener('click', async () => {
  $('save').disabled = true;          // prevents accidental double saves
  try {
    await addEntry(Number($('level').value));
    $('status').textContent = 'Saved';
    showEntries();
  } catch (error) {
    $('status').textContent = 'Not saved. Please try again.';
  }
  $('save').disabled = false;
});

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
  await navigator.serviceWorker.register('/sw.js');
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
