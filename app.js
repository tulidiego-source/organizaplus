let eventTemplates = [{
  id: 'empty-workspace',
  name: 'Aún no tienes eventos',
  type: 'Organización',
  date: '2099-01-01',
  time: '14:00',
  location: 'Crea tu primer evento',
  description: 'Pulsa «Crear evento» para empezar a organizar tu próximo plan.',
  badge: 'TU ESPACIO'
}];

let attendees = [];
let tasks = [];
let expenses = [];

const colors = ['#d6c6a9', '#cfe5f3', '#d9c2cf', '#e7d5a9', '#b8d2d1', '#e5c4ba'];
const eventImageCount = 9;
const avatarImageCount = 12;
let wizardImageIndex = 0;
let selectedAvatarIndex = 0;
let wizardEventImageData = '';
let customAvatarImageData = '';
const imageCropState = { kind: '', image: null, zoom: 1, offsetX: 0, offsetY: 0, dragging: false, startX: 0, startY: 0, startOffsetX: 0, startOffsetY: 0 };
let dateOptions = [];
let toastTimer;
let selectedDate = '';
let currentVote = '';
let eventNotifications = [];
let currentTab = 'overview';
let currentEvent = eventTemplates[0];
let wizardStep = 0;
let wizardInvitees = [];
let wizardDates = [];
let wizardTasks = [];
let editingEventId = null;
const storageKey = 'organiza-plus.data.v1';
let activeInviteToken = '';
let inviteRefreshInProgress = false;
let remoteStateSyncInProgress = false;
let remoteStateSyncQueued = false;
let authUser = null;
let authMode = 'login';
let attendeeToDeleteIndex = null;
let joinedInvitationNames = {};
let joinedInvitationTokens = {};
let currentViewerAttendeeId = '';
let editingOwnAttendance = false;
let editingAttendeeId = '';
let joinAlreadyHandledToken = '';
let pendingPurchaseTaskId = '';
let taskFilter = 'all';
let communityMessages = [];
let eventPhotos = [];
let communityLoading = false;
let communityLoadedToken = '';
let communityLoadedViewerKey = '';
const notificationReadInProgress = new Set();
const pendingNotificationReadIds = new Set();
let notificationReadTimer = null;
let notificationAudioContext = null;
let notificationSoundEventId = '';
let knownNotificationIds = new Set();
let serviceWorkerRegistration = null;
let deferredInstallPrompt = null;
let pendingNotificationHighlight = null;
let pendingDeepLinkTab = '';

function registerProgressiveApp() {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(registration => {
    serviceWorkerRegistration = registration;
    return registration.update();
  }).catch(error => console.warn('No se pudo activar el modo instalable.', error));
}

function base64ToBytes(value) {
  const padding = '='.repeat((4 - value.length % 4) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  return Uint8Array.from([...raw].map(character => character.charCodeAt(0)));
}

async function enablePushNotifications() {
  const feedback = $('#push-feedback');
  const button = $('#enable-push-button');
  if (!currentEvent?.inviteToken) {
    feedback.textContent = 'Primero entra en un evento.';
    return;
  }
  if (!('Notification' in window) || !('PushManager' in window) || !('serviceWorker' in navigator)) {
    feedback.textContent = 'Este navegador no admite notificaciones push.';
    updatePushNotificationUi();
    return;
  }
  button.disabled = true;
  feedback.textContent = 'Preparando las notificaciones…';
  try {
    const keyResult = await requestApi('/api/push/public-key');
    if (!keyResult.enabled || !keyResult.publicKey) throw new Error('El servidor todavía no tiene activadas las notificaciones push.');
    const permission = Notification.permission === 'denied'
      ? 'denied'
      : await Notification.requestPermission();
    if (permission !== 'granted') throw new Error(pushNotificationInstructions('denied'));
    const registration = serviceWorkerRegistration || await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64ToBytes(keyResult.publicKey) });
    await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/push-subscriptions`, {
      method: 'POST', headers: communityHeaders(), body: JSON.stringify(subscription.toJSON())
    });
    try { localStorage.setItem(`organiza-plus.push.${currentEvent.inviteToken}`, 'enabled'); } catch (error) { console.warn('No se pudo guardar el estado local de las notificaciones.', error); }
    feedback.textContent = 'Notificaciones activadas para este evento.';
    showToast('Te avisaremos de los cambios del evento.');
    updatePushNotificationUi();
  } catch (error) {
    feedback.textContent = error.message;
    updatePushNotificationUi();
  } finally {
    button.disabled = false;
  }
}

function pushNotificationInstructions(permission = '') {
  if (permission === 'denied') {
    return /iPhone|iPad|iPod/i.test(navigator.userAgent)
      ? 'En iPhone/iPad: abre Ajustes > Notificaciones > Safari (o OrganizaT) y permite avisos. Si no aparece, añade primero la web a la pantalla de inicio.'
      : 'Has bloqueado los avisos. Pulsa el candado de la barra del navegador > Notificaciones > Permitir y vuelve a intentarlo.';
  }
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    return 'En iPhone/iPad: abre esta web en Safari, pulsa Compartir > Añadir a pantalla de inicio, abre la app instalada y permite los avisos.';
  }
  if (/Android/i.test(navigator.userAgent)) {
    return 'En Android: pulsa el menú ⋮ del navegador > Ajustes del sitio > Notificaciones y permite los avisos para esta web.';
  }
  return 'Cuando el navegador lo pregunte, pulsa «Permitir». Si ya lo bloqueaste, pulsa el candado de la barra > Notificaciones > Permitir.';
}

function updatePushNotificationUi() {
  const prompt = $('#push-notification-prompt');
  const button = $('#enable-push-button');
  const feedback = $('#push-feedback');
  const description = $('#push-description');
  const promptTitle = $('#push-prompt-title');
  const promptCopy = $('#push-prompt-copy');
  if (!prompt || !button || !feedback || !description || !promptTitle || !promptCopy) return;
  const hasEvent = Boolean(currentEvent?.inviteToken);
  const supported = 'Notification' in window && 'PushManager' in window && 'serviceWorker' in navigator;
  let enabled = false;
  try { enabled = hasEvent && localStorage.getItem(`organiza-plus.push.${currentEvent.inviteToken}`) === 'enabled'; } catch (error) { /* almacenamiento no disponible */ }
  prompt.classList.toggle('hidden', !hasEvent || enabled);
  button.disabled = !hasEvent || !supported;
  if (!hasEvent) {
    description.textContent = 'Entra en un evento para activar sus notificaciones.';
    return;
  }
  if (!supported) {
    promptTitle.textContent = 'Este navegador no admite avisos push';
    promptCopy.textContent = 'Prueba con Chrome, Edge o Safari desde el móvil y abre el evento allí.';
    button.textContent = 'No disponible';
    description.textContent = promptCopy.textContent;
    return;
  }
  const instructions = pushNotificationInstructions(Notification.permission);
  promptTitle.textContent = Notification.permission === 'denied' ? 'Permite las notificaciones para este evento' : 'Activa las notificaciones del evento';
  promptCopy.textContent = Notification.permission === 'denied' ? instructions : 'Recibirás avisos cuando cambie la fecha, haya mensajes o se comparta algo.';
  description.textContent = instructions;
  button.textContent = Notification.permission === 'denied' ? 'Ver cómo activarlas' : 'Activar notificaciones';
}

async function requestApi(route, options = {}) {
  let response;
  try {
    response = await fetch(route, {
      ...options,
      headers: {
        ...(options.headers || {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {})
      }
    });
  } catch (error) {
    throw new Error('No se pudo conectar con el servidor de invitaciones. Comprueba que la aplicación esté publicada y vuelve a intentarlo.');
  }

  let result;
  try {
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      const error = new Error(response.status === 404
        ? 'Esta publicación solo sirve archivos estáticos. El registro necesita ejecutar el servidor Node de OrganizaT.'
        : 'El servidor de OrganizaT no devolvió una respuesta válida.');
      error.status = response.status;
      throw error;
    }
    result = await response.json();
  } catch (error) {
    if (error.status) throw error;
    throw new Error('El servidor de invitaciones devolvió una respuesta no válida.');
  }
  if (!response.ok) {
    const error = new Error(result.error || 'No se pudo completar la solicitud.');
    error.status = response.status;
    throw error;
  }
  return result;
}

function cloneData(value) {
  return JSON.parse(JSON.stringify(value));
}

function addDaysToDate(dateValue, days) {
  const date = new Date(`${dateValue}T12:00:00`);
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function createEmptyEventState(event) {
  if (event.id === 'empty-workspace') {
    return {
      attendees: [],
      tasks: [],
      expenses: [],
      dateOptions: [],
      selectedDate: '',
      currentVote: '',
      notifications: []
    };
  }
  const organizer = { name: 'Diego Navarro', initial: 'D', role: 'Organizador', status: 'Confirmado', color: '#e9c3aa' };
  return {
    attendees: [organizer],
    tasks: [],
    expenses: [],
    dateOptions: [
      { date: event.date, time: event.time || '14:00', votes: 0 },
      { date: addDaysToDate(event.date, 7), time: event.time || '14:00', votes: 0 }
    ],
    selectedDate: '',
    currentVote: ''
  };
}

let eventStates = {};
eventTemplates.forEach((event, index) => {
  eventStates[event.id] = index === 0
    ? {
        attendees: cloneData(attendees),
        tasks: cloneData(tasks),
        expenses: cloneData(expenses),
        dateOptions: cloneData(dateOptions),
        selectedDate,
        currentVote
      }
    : createEmptyEventState(event);
});

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const euro = value => `${value.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

function spriteStyle(image, index, columns, rows) {
  const x = columns === 1 ? 0 : (index % columns) * (100 / (columns - 1));
  const y = rows === 1 ? 0 : Math.floor(index / columns) * (100 / (rows - 1));
  return `background-image:url('${image}');background-size:${columns * 100}% ${rows * 100}%;background-position:${x}% ${y}%;`;
}

function customImageStyle(data) {
  return data ? `background-image:url('${data}');background-size:cover;background-position:center;` : '';
}

function renderEventImagePicker() {
  const picker = $('#event-image-picker');
  if (!picker) return;
  const customChoice = wizardEventImageData ? `<button type="button" class="image-choice custom-image-choice ${wizardImageIndex === -1 ? 'selected' : ''}" data-event-custom="true" style="${customImageStyle(wizardEventImageData)}" aria-label="Imagen propia del evento"><span>✓</span></button>` : '';
  picker.innerHTML = customChoice + Array.from({ length: eventImageCount }, (_, index) => `
    <button type="button" class="image-choice ${index === wizardImageIndex ? 'selected' : ''}" data-event-image="${index}" style="${spriteStyle('/eventos.png', index, 3, 3)}" aria-label="Imagen de evento ${index + 1}"></button>
  `).join('');
}

function renderAvatarPicker() {
  const picker = $('#avatar-picker');
  if (!picker) return;
  const customChoice = customAvatarImageData ? `<button type="button" class="image-choice custom-image-choice avatar-custom-choice ${selectedAvatarIndex === -1 ? 'selected' : ''}" data-avatar-custom="true" style="${customImageStyle(customAvatarImageData)}" aria-label="Avatar propio"><span>✓</span></button>` : '';
  picker.innerHTML = customChoice + Array.from({ length: avatarImageCount }, (_, index) => `
    <button type="button" class="image-choice ${index === selectedAvatarIndex ? 'selected' : ''}" data-avatar-index="${index}" style="${spriteStyle('/avatars.png', index, 4, 3)}" aria-label="Avatar ${index + 1}"></button>
  `).join('');
}

function drawCropPreview() {
  const canvas = $('#crop-canvas');
  const image = imageCropState.image;
  if (!canvas || !image) return;
  const context = canvas.getContext('2d');
  const size = canvas.width;
  const scale = Math.max(size / image.width, size / image.height) * imageCropState.zoom;
  const width = image.width * scale;
  const height = image.height * scale;
  const maxX = Math.max(0, (width - size) / 2);
  const maxY = Math.max(0, (height - size) / 2);
  imageCropState.offsetX = Math.max(-maxX, Math.min(maxX, imageCropState.offsetX));
  imageCropState.offsetY = Math.max(-maxY, Math.min(maxY, imageCropState.offsetY));
  context.clearRect(0, 0, size, size);
  context.fillStyle = '#eef4ec';
  context.fillRect(0, 0, size, size);
  context.drawImage(image, (size - width) / 2 + imageCropState.offsetX, (size - height) / 2 + imageCropState.offsetY, width, height);
}

function openImageCrop(file, kind) {
  const reader = new FileReader();
  reader.onload = () => {
    const image = new Image();
    image.onload = () => {
      imageCropState.kind = kind;
      imageCropState.image = image;
      imageCropState.zoom = 1;
      imageCropState.offsetX = 0;
      imageCropState.offsetY = 0;
      $('#crop-title').textContent = kind === 'avatar' ? 'Ajusta tu avatar' : 'Ajusta la imagen del evento';
      $('#crop-zoom').value = '1';
      $('#crop-frame').classList.toggle('crop-circle', kind === 'avatar');
      drawCropPreview();
      openDialog('#image-crop-modal');
    };
    image.src = reader.result;
  };
  reader.readAsDataURL(file);
}

function confirmImageCrop() {
  const canvas = $('#crop-canvas');
  if (!canvas || !imageCropState.image) return;
  const data = canvas.toDataURL('image/jpeg', .86);
  if (imageCropState.kind === 'avatar') {
    customAvatarImageData = data;
    selectedAvatarIndex = -1;
    renderAvatarPicker();
  } else {
    wizardEventImageData = data;
    wizardImageIndex = -1;
    renderEventImagePicker();
  }
  $('#image-crop-modal').close();
}

function attendeePeopleCount(person) {
  return (person.adults || 1) + (person.children || 0);
}

function attendeePartyLabel(person) {
  const adults = person.adults || 1;
  const children = person.children || 0;
  const adultLabel = `${adults} ${adults === 1 ? 'adulto' : 'adultos'}`;
  return children ? `${adultLabel} · ${children} ${children === 1 ? 'niño' : 'niños'}` : adultLabel;
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove('show'), 2600);
}

function primeNotificationAudio() {
  if (!('AudioContext' in window || 'webkitAudioContext' in window)) return;
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  notificationAudioContext ||= new AudioContextClass();
  if (notificationAudioContext.state === 'suspended') notificationAudioContext.resume().catch(() => {});
}

function playNotificationSound(notification) {
  const text = `${notification.title || ''} ${notification.detail || ''}`.toLocaleLowerCase('es-ES');
  if (text.includes('gasto') || text.includes('ticket') || text.includes('compra') || text.includes('pan')) return;
  try {
    primeNotificationAudio();
    const context = notificationAudioContext;
    if (!context || context.state === 'suspended') return;
    const important = text.includes('recordatorio') || text.includes('empieza') || text.includes('pronto') || text.includes('evento actualizado');
    const start = context.currentTime;
    const master = context.createGain();
    master.gain.setValueAtTime(0.0001, start);
    master.gain.exponentialRampToValueAtTime(important ? 0.13 : 0.085, start + 0.025);
    master.gain.exponentialRampToValueAtTime(0.0001, start + (important ? 0.64 : 0.5));
    master.connect(context.destination);

    const pop = context.createOscillator();
    const popGain = context.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(190, start);
    pop.frequency.exponentialRampToValueAtTime(105, start + 0.13);
    popGain.gain.setValueAtTime(0.55, start);
    popGain.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
    pop.connect(popGain).connect(master);
    pop.start(start);
    pop.stop(start + 0.19);

    const clin = context.createOscillator();
    clin.type = 'sine';
    clin.frequency.setValueAtTime(740, start + 0.12);
    clin.frequency.exponentialRampToValueAtTime(1080, start + 0.36);
    clin.connect(master);
    clin.start(start + 0.12);
    clin.stop(start + (important ? 0.66 : 0.5));
  } catch (error) {
    console.debug('No se pudo reproducir el sonido de notificación.', error);
  }
}

function announceNewNotifications(notifications, viewerKey) {
  if (notificationSoundEventId !== currentEvent.id) {
    notificationSoundEventId = currentEvent.id;
    knownNotificationIds = new Set(notifications.map(notification => notification.id).filter(Boolean));
    return;
  }
  notifications.forEach(notification => {
    if (!notification.id || knownNotificationIds.has(notification.id)) return;
    knownNotificationIds.add(notification.id);
    const unread = !viewerKey || !Array.isArray(notification.readBy) || !notification.readBy.includes(viewerKey);
    if (unread) playNotificationSound(notification);
  });
}

function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T12:00:00`).getTime());
}

function isValidEventState(state) {
  return state
    && Array.isArray(state.attendees)
    && state.attendees.every(person => person
      && typeof person.name === 'string'
      && typeof person.initial === 'string'
      && typeof person.role === 'string'
      && ['Confirmado', 'Confirmada', 'Pendiente'].includes(person.status)
      && typeof person.color === 'string'
      && /^#[\da-f]{6}$/i.test(person.color))
    && Array.isArray(state.tasks)
    && state.tasks.every(task => task
      && typeof task.name === 'string'
      && typeof task.quantity === 'string'
      && typeof task.person === 'string'
      && typeof task.done === 'boolean')
    && Array.isArray(state.expenses)
    && state.expenses.every(expense => expense
      && typeof expense.name === 'string'
      && Number.isFinite(expense.amount)
      && expense.amount >= 0
      && typeof expense.person === 'string'
      && typeof expense.date === 'string')
    && Array.isArray(state.dateOptions)
    && state.dateOptions.every(option => option
      && validDate(option.date)
      && typeof option.time === 'string'
      && /^\d{2}:\d{2}$/.test(option.time)
      && Number.isInteger(option.votes)
      && option.votes >= 0)
    && (state.selectedDate === '' || validDate(state.selectedDate))
    && (state.currentVote === '' || validDate(state.currentVote));
}

function isValidStoredData(data) {
  return data
    && data.version === 1
    && Array.isArray(data.events)
    && data.events.length > 0
    && data.events.every(event => event
      && typeof event.id === 'string'
      && /^[a-zA-Z0-9_-]+$/.test(event.id)
      && typeof event.name === 'string'
      && typeof event.type === 'string'
      && validDate(event.date)
      && typeof event.location === 'string'
      && typeof event.description === 'string'
      && typeof event.badge === 'string')
    && new Set(data.events.map(event => event.id)).size === data.events.length
    && data.eventStates
    && typeof data.eventStates === 'object'
    && data.events.every(event => isValidEventState(data.eventStates[event.id]))
    && data.events.some(event => event.id === data.currentEventId);
}

function saveCurrentEventData() {
  eventStates[currentEvent.id] = {
    attendees: cloneData(attendees),
    tasks: cloneData(tasks),
    expenses: cloneData(expenses),
    dateOptions: cloneData(dateOptions),
    selectedDate,
    currentVote,
    notifications: cloneData(eventNotifications)
  };
}

function persistAppState() {
  saveCurrentEventData();
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      version: 1,
      events: eventTemplates,
      eventStates,
      currentEventId: currentEvent.id,
      joinedInvitationNames,
      joinedInvitationTokens
    }));
    return true;
  } catch (error) {
    console.error('Unable to persist OrganizaT data in this browser.', error);
    showToast('No se pudo guardar en este navegador. Los cambios solo estarán disponibles mientras no cierres esta página.');
    return false;
  }
}

function restoreEventData(eventId) {
  const state = eventStates[eventId] || createEmptyEventState(currentEvent);
  eventStates[eventId] = cloneData(state);
  attendees = cloneData(state.attendees);
  tasks = cloneData(state.tasks);
  expenses = cloneData(state.expenses);
  dateOptions = cloneData(state.dateOptions);
  selectedDate = state.selectedDate;
  currentVote = state.currentVote;
  eventNotifications = cloneData(state.notifications || []);
}

function loadPersistedData() {
  let serialized;
  try {
    serialized = localStorage.getItem(storageKey);
  } catch (error) {
    console.error('Unable to access OrganizaT browser storage.', error);
    showToast('El navegador no permite acceder al almacenamiento local; los cambios no persistirán al cerrar.');
    return;
  }
  if (!serialized) return;

  let storedData;
  try {
    storedData = JSON.parse(serialized);
  } catch (error) {
    console.error('Unable to parse saved OrganizaT data.', error);
    localStorage.removeItem(storageKey);
    return;
  }
  if (!isValidStoredData(storedData)) {
    localStorage.removeItem(storageKey);
    return;
  }

  joinedInvitationNames = storedData.joinedInvitationNames && typeof storedData.joinedInvitationNames === 'object'
    ? storedData.joinedInvitationNames
    : {};
  joinedInvitationTokens = storedData.joinedInvitationTokens && typeof storedData.joinedInvitationTokens === 'object'
    ? storedData.joinedInvitationTokens
    : {};
  localStorage.removeItem(storageKey);
}

function activateEvent(event) {
  saveCurrentEventData();
  currentEvent = event;
  currentTab = 'overview';
  currentViewerAttendeeId = event.viewerAttendeeId || '';
  communityMessages = [];
  eventPhotos = [];
  communityLoadedToken = '';
  restoreEventData(event.id);
  renderAll();
  setTab(currentTab);
  const saved = persistAppState();
  if (currentEvent.inviteToken) refreshRemoteAttendees();
  return saved;
}

function createEmptyWorkspaceEvent() {
  return {
    id: 'empty-workspace',
    name: 'Aún no tienes eventos',
    type: 'Organización',
    date: '2099-01-01',
    time: '14:00',
    location: 'Crea tu primer evento',
    description: 'Pulsa «Crear evento» para empezar a organizar tu próximo plan.',
    badge: 'TU ESPACIO',
    capacity: 200,
    allowGuests: false
  };
}

function showEmptyWorkspace() {
  const emptyEvent = createEmptyWorkspaceEvent();
  eventTemplates = [emptyEvent];
  eventStates = { [emptyEvent.id]: createEmptyEventState(emptyEvent) };
  currentEvent = emptyEvent;
  currentTab = 'overview';
  restoreEventData(emptyEvent.id);
  renderAll();
  setTab('overview');
  persistAppState();
}

async function loadOwnedEvents() {
  let result = await requestApi('/api/events');
  if (!result.events.length) {
    showEmptyWorkspace();
    return;
  }
  eventTemplates = result.events;
  eventStates = {};
  result.events.forEach(event => {
    if (event.viewerAttendeeToken && event.inviteToken) {
      joinedInvitationTokens[event.inviteToken] = event.viewerAttendeeToken;
    }
    if (event.viewerAttendeeId) currentViewerAttendeeId = event.viewerAttendeeId;
    eventStates[event.id] = {
      attendees: cloneData(event.attendees || []),
      tasks: cloneData(event.tasks || []),
      expenses: cloneData(event.expenses || []),
      dateOptions: cloneData(event.dateOptions || []),
      selectedDate: event.date,
      currentVote: '',
      notifications: cloneData(event.notifications || [])
    };
  });
  currentEvent = eventTemplates[0];
  currentViewerAttendeeId = currentEvent.viewerAttendeeId || '';
  restoreEventData(currentEvent.id);
  renderAll();
  setTab(currentTab);
  persistAppState();
}

function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === 'register';
  const requestingReset = mode === 'forgot-request';
  const resetting = mode === 'forgot-reset';
  $('#auth-title').textContent = registering ? 'Crea tu cuenta' : requestingReset ? 'Recupera tu contraseña' : resetting ? 'Cambia tu contraseña' : 'Inicia sesión';
  $('#auth-description').textContent = registering ? 'Guarda tus eventos y accede a ellos desde cualquier dispositivo.' : requestingReset ? 'Te enviaremos un código de 6 cifras a tu correo.' : resetting ? 'Introduce el código que recibiste y elige una contraseña nueva.' : 'Accede a tus eventos desde cualquier dispositivo.';
  $$('.auth-name-field').forEach(field => field.classList.toggle('hidden', !registering));
  $('.auth-reset-fields').classList.toggle('hidden', !resetting);
  $('#auth-password').classList.toggle('hidden', requestingReset || resetting);
  $('#auth-password').previousElementSibling.classList.toggle('hidden', requestingReset || resetting);
  $('#auth-password').required = !requestingReset && !resetting;
  $('#auth-new-password').required = resetting;
  $('#auth-code').required = resetting;
  $('#auth-name').required = registering;
  $('#auth-password').autocomplete = registering ? 'new-password' : 'current-password';
  $('#auth-submit').innerHTML = registering ? 'Crear cuenta <span>✓</span>' : requestingReset ? 'Enviar código <span>→</span>' : resetting ? 'Guardar contraseña <span>✓</span>' : 'Entrar <span>→</span>';
  $('#auth-forgot').classList.toggle('hidden', registering || requestingReset || resetting);
  $('#auth-toggle').classList.toggle('hidden', requestingReset || resetting);
  $('#auth-toggle').textContent = registering ? '¿Ya tienes cuenta? Inicia sesión' : '¿No tienes cuenta? Regístrate';
  $('#auth-feedback').textContent = '';
}

function updateProfileUi() {
  if (!authUser) return;
  const profileName = $('.profile-copy strong');
  const profileRole = $('.profile-copy small');
  const profileAvatar = $('.profile-button .avatar');
  if (profileName) profileName.textContent = authUser.name;
  if (profileRole) profileRole.textContent = authUser.email || 'Organizador';
  if (profileAvatar) {
    const customAvatar = typeof authUser.avatar === 'string' && authUser.avatar.startsWith('data:image/') ? authUser.avatar : '';
    const avatarIndex = Number.isInteger(Number(authUser.avatar)) ? Number(authUser.avatar) : 0;
    profileAvatar.style = customAvatar ? customImageStyle(customAvatar) : spriteStyle('/avatars.png', avatarIndex, 4, 3);
    profileAvatar.textContent = '';
  }
}

function openProfile() {
  if (!authUser) return;
  $('#profile-name').value = authUser.name;
  $('#profile-password').value = '';
  customAvatarImageData = typeof authUser.avatar === 'string' && authUser.avatar.startsWith('data:image/') ? authUser.avatar : '';
  selectedAvatarIndex = customAvatarImageData ? -1 : (Number.isInteger(Number(authUser.avatar)) ? Number(authUser.avatar) : 0);
  $('#profile-feedback').textContent = '';
  renderAvatarPicker();
  updatePushNotificationUi();
  openDialog('#profile-modal');
}

function updateJoinAuthenticationUi() {
  const accountStatus = $('#join-account-status');
  const loginButton = $('#join-login-button');
  const guestButton = $('#join-guest-button');
  const guestFields = $('#join-guest-fields');
  const partyFields = $('#join-party-fields');
  const statusFields = $('#join-status-fields');
  const statusInput = $('#join-status');
  const nameLabel = $('#join-name-label');
  const nameInput = $('#join-name');
  const submitButton = $('#join-submit');
  if (!accountStatus || !loginButton || !guestButton || !guestFields || !partyFields || !statusFields || !statusInput || !nameInput) return;
  const canAddParty = currentEvent.allowGuests !== false;
  const editingOrganizerAttendance = Boolean(editingAttendeeId && currentEvent.ownerToken);
  const editingPerson = editingOrganizerAttendance
    ? attendees.find(person => person.id === editingAttendeeId)
    : null;

  if (editingOwnAttendance) {
    const editingName = editingPerson?.name || authUser?.name;
    accountStatus.classList.toggle('hidden', !editingName);
    if (editingName) accountStatus.textContent = `Editando la asistencia de ${editingName}.`;
    loginButton.classList.add('hidden');
    guestButton.classList.add('hidden');
    guestFields.classList.remove('hidden');
    partyFields.classList.toggle('hidden', !canAddParty && !editingOrganizerAttendance);
    statusFields.classList.toggle('hidden', !editingOrganizerAttendance);
    if (editingOrganizerAttendance) statusInput.value = editingPerson?.status || 'Confirmado';
    submitButton.classList.remove('hidden');
    submitButton.innerHTML = 'Guardar cambios <span>✓</span>';
    if (nameLabel) nameLabel.textContent = editingOrganizerAttendance ? 'Nombre del asistente (no editable)' : 'Tu nombre';
    nameInput.classList.toggle('locked-field', editingOrganizerAttendance);
    nameInput.readOnly = true;
    nameInput.required = false;
    return;
  }

  if (authUser) {
    accountStatus.textContent = `Entrarás como ${authUser.name}.`;
    accountStatus.classList.remove('hidden');
    loginButton.classList.add('hidden');
    guestButton.classList.add('hidden');
    guestFields.classList.add('hidden');
    partyFields.classList.toggle('hidden', !canAddParty);
    statusFields.classList.add('hidden');
    submitButton.classList.remove('hidden');
    submitButton.innerHTML = 'Sí, me uno <span>✓</span>';
    if (nameLabel) nameLabel.textContent = 'Tu nombre';
    nameInput.classList.remove('locked-field');
    nameInput.value = authUser.name;
    nameInput.readOnly = true;
    nameInput.required = false;
    maybeSkipJoinConfirmation();
    return;
  }

  accountStatus.classList.add('hidden');
  loginButton.classList.remove('hidden');
  guestButton.classList.remove('hidden');
  guestFields.classList.add('hidden');
  partyFields.classList.add('hidden');
  statusFields.classList.add('hidden');
  submitButton.classList.add('hidden');
  submitButton.innerHTML = 'Sí, me uno <span>✓</span>';
  if (nameLabel) nameLabel.textContent = 'Tu nombre';
  nameInput.classList.remove('locked-field');
  nameInput.value = '';
  nameInput.readOnly = false;
  nameInput.required = false;
}

function maybeSkipJoinConfirmation() {
  if (!activeInviteToken || currentEvent.inviteToken !== activeInviteToken || joinAlreadyHandledToken === activeInviteToken) return;
  const alreadyConfirmed = attendees.some(person =>
    person.id === currentViewerAttendeeId && ['Confirmado', 'Confirmada'].includes(person.status)
  );
  if (!alreadyConfirmed) return;
  joinAlreadyHandledToken = activeInviteToken;
  $('#join-modal').close();
  setTab(pendingDeepLinkTab || 'overview');
  pendingDeepLinkTab = '';
  showToast(`Ya estás unido a «${currentEvent.name}».`);
}

async function bootstrapAuth() {
  try {
    const result = await requestApi('/api/auth/me');
    authUser = result.user;
    updateProfileUi();
    if (/^\/join\//.test(window.location.pathname)) {
      updateJoinAuthenticationUi();
    } else {
      await loadOwnedEvents();
    }
    markBootstrapReady('auth');
  } catch (error) {
    markBootstrapReady('auth');
    if (error.status === 401) {
      if (!/^\/join\//.test(window.location.pathname)) {
        showEmptyWorkspace();
        setAuthMode('login');
        openDialog('#auth-modal');
      }
    } else {
      showToast(error.message);
    }
  }
}

const bootstrapState = {
  auth: false,
  invitation: !/^\/join\//.test(window.location.pathname)
};

function markBootstrapReady(part) {
  bootstrapState[part] = true;
  if (bootstrapState.auth && bootstrapState.invitation) {
    document.body.classList.remove('app-loading');
  }
}

async function deleteCurrentEvent() {
  if (currentEvent.id === 'empty-workspace') {
    showToast('Crea primero un evento para poder eliminarlo.');
    return;
  }

  try {
    $('#confirm-delete').disabled = true;
    if (currentEvent.inviteToken) {
      await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}`, {
        method: 'DELETE',
        headers: { 'X-Organizer-Token': currentEvent.ownerToken || '' }
      });
    }
    const deletedId = currentEvent.id;
    eventTemplates = eventTemplates.filter(event => event.id !== deletedId);
    delete eventStates[deletedId];
    if (!eventTemplates.length) {
      showEmptyWorkspace();
    } else {
      currentEvent = eventTemplates[0];
      restoreEventData(currentEvent.id);
      renderAll();
      persistAppState();
    }
    $('#delete-confirm-modal').close();
    showToast('Evento eliminado.');
  } catch (error) {
    console.error('Unable to delete event.', error);
    showToast(error.message);
  } finally {
    $('#confirm-delete').disabled = false;
  }
}

function openEventActions() {
  $('#event-actions-title').textContent = currentEvent.name;
  openDialog('#event-actions-modal');
}

function openDeleteConfirmation() {
  $('#event-actions-modal').close();
  $('#delete-confirm-copy').textContent = `Se eliminará «${currentEvent.name}» junto con sus invitaciones, tareas y gastos.`;
  openDialog('#delete-confirm-modal');
}

function startEventEdit() {
  if (!currentEvent || currentEvent.id === 'empty-workspace') return;
  editingEventId = currentEvent.id;
  $('#event-actions-modal').close();
  $('#event-form').reset();
  $('#event-name').value = currentEvent.name;
  $('#event-type').value = currentEvent.type;
  $('#event-guests').value = currentEvent.capacity || 20;
  $('#event-description').value = currentEvent.description || '';
  $('#event-location').value = currentEvent.location || '';
  $('#event-allow-guests').checked = currentEvent.allowGuests !== false;
  $('#event-allow-sharing').checked = currentEvent.allowGuestSharing === true;
  wizardImageIndex = Number.isInteger(currentEvent.imageIndex) ? currentEvent.imageIndex : 0;
  wizardEventImageData = currentEvent.imageData || '';
  if (wizardEventImageData) wizardImageIndex = -1;
  wizardStep = 0;
  wizardInvitees = [];
  wizardDates = [{ date: currentEvent.date, time: currentEvent.time || '14:00' }];
  wizardTasks = cloneData(tasks.length ? tasks : [{ name: 'Comida para compartir', quantity: 'Para el grupo', person: '' }]);
  renderEventImagePicker();
  renderWizardInvites();
  renderWizardDates();
  renderWizardTasks();
  $('#wizard-finish').innerHTML = 'Guardar cambios <span>✓</span>';
  openDialog('#event-modal');
  updateWizardStep();
}

function getEventStatePayload() {
  saveCurrentEventData();
  return eventStates[currentEvent.id];
}

async function ensureRemoteInvitation() {
  if (currentEvent.id === 'empty-workspace') {
    throw new Error('Crea primero un evento para poder compartirlo.');
  }
  if (currentEvent.inviteToken && currentEvent.inviteUrl && currentEvent.ownerToken) {
    return { inviteToken: currentEvent.inviteToken, inviteUrl: currentEvent.inviteUrl, ownerToken: currentEvent.ownerToken };
  }
  const state = getEventStatePayload();
  const invitation = await requestApi('/api/events', {
    method: 'POST',
    body: JSON.stringify({
      clientEventId: currentEvent.id,
      event: currentEvent,
      attendees: state.attendees,
      tasks: state.tasks,
      dateOptions: state.dateOptions,
      expenses: state.expenses
    })
  });
  currentEvent.inviteToken = invitation.inviteToken;
  currentEvent.inviteUrl = invitation.inviteUrl;
  currentEvent.ownerToken = invitation.ownerToken;
  const remote = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}`, { headers: { 'X-Organizer-Token': currentEvent.ownerToken } });
  attendees = remote.attendees || attendees;
  tasks = remote.tasks || tasks;
  dateOptions = remote.dateOptions || dateOptions;
  expenses = remote.expenses || expenses;
  eventNotifications = remote.notifications || eventNotifications;
  persistAppState();
  return invitation;
}

function updateInviteSyncStatus(message) {
  const attendeeStatus = $('#attendee-sync-status');
  const modalStatus = $('#invite-sync-status');
  if (attendeeStatus) attendeeStatus.textContent = message;
  if (modalStatus) modalStatus.textContent = message;
}

function createWhatsAppShareUrl(message) {
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
}

async function refreshRemoteAttendees(showError = false) {
  if (!currentEvent.inviteToken || inviteRefreshInProgress) return;
  inviteRefreshInProgress = true;
  updateInviteSyncStatus('Actualizando confirmaciones…');
  try {
    const headers = currentEvent.ownerToken
      ? { 'X-Organizer-Token': currentEvent.ownerToken }
      : (joinedInvitationTokens[currentEvent.inviteToken] ? { 'X-Attendee-Token': joinedInvitationTokens[currentEvent.inviteToken] } : {});
    const previousSnapshot = JSON.stringify({ event: currentEvent, attendees, tasks, dateOptions, expenses, notifications: eventNotifications });
    const invitation = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}`, { headers });
    currentEvent = { ...currentEvent, ...(invitation.event || {}) };
    eventTemplates = eventTemplates.map(event => event.id === currentEvent.id ? currentEvent : event);
    const refreshedAttendees = invitation.attendees;
    currentViewerAttendeeId = invitation.viewerAttendeeId || '';
    currentEvent.viewerAttendeeId = currentViewerAttendeeId;
    tasks = invitation.tasks;
    dateOptions = invitation.dateOptions;
    expenses = invitation.expenses || [];
    eventNotifications = invitation.notifications || [];
    if (JSON.stringify(attendees) !== JSON.stringify(refreshedAttendees)) {
      attendees = refreshedAttendees;
    }
    const nextSnapshot = JSON.stringify({ event: currentEvent, attendees, tasks, dateOptions, expenses, notifications: eventNotifications });
    if (previousSnapshot !== nextSnapshot) {
      saveCurrentEventData();
      renderAll();
      persistAppState();
    }
    updateInviteSyncStatus('Confirmaciones sincronizadas.');
  } catch (error) {
    console.error('Unable to refresh remote event attendees.', error);
    updateInviteSyncStatus('No se pudieron actualizar las confirmaciones.');
    if (showError) showToast(error.message);
  } finally {
    inviteRefreshInProgress = false;
  }
}

async function syncRemoteEventState(showError = false) {
  if (!currentEvent.inviteToken) return;
  if (remoteStateSyncInProgress) {
    remoteStateSyncQueued = true;
    return;
  }
  remoteStateSyncInProgress = true;
  try {
    const state = getEventStatePayload();
    const invitation = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/state`, {
      method: 'PATCH',
      headers: { 'X-Organizer-Token': currentEvent.ownerToken },
      body: JSON.stringify({ tasks: state.tasks, dateOptions: state.dateOptions, expenses: state.expenses })
    });
    tasks = invitation.tasks;
    dateOptions = invitation.dateOptions;
    expenses = invitation.expenses || [];
    eventNotifications = invitation.notifications || eventNotifications;
    saveCurrentEventData();
    renderAll();
    persistAppState();
    updateInviteSyncStatus('Cambios compartidos con el grupo.');
  } catch (error) {
    console.error('Unable to synchronize shared event data.', error);
    updateInviteSyncStatus('No se pudieron compartir los últimos cambios.');
    if (showError) showToast(error.message);
  } finally {
    remoteStateSyncInProgress = false;
    if (remoteStateSyncQueued) {
      remoteStateSyncQueued = false;
      syncRemoteEventState(showError);
    }
  }
}

async function openInviteFlow() {
  $('#invite-event-summary').textContent = `Preparando invitación para «${currentEvent.name}»…`;
  $('#invite-link').textContent = 'Generando enlace privado…';
  $('#whatsapp-share-link').removeAttribute('href');
  openDialog('#invite-modal');
  try {
    const invitation = currentEvent.ownerToken
      ? await ensureRemoteInvitation()
      : { inviteUrl: currentEvent.inviteUrl };
    if (!invitation.inviteUrl) throw new Error('No se encontró el enlace de invitación.');
    const inviteUrl = invitation.inviteUrl;
    const dateText = formatDateLong(currentEvent.date);
    $('#invite-event-summary').textContent = `Comparte el enlace para que el grupo confirme su asistencia a «${currentEvent.name}».`;
    $('#invite-link').textContent = inviteUrl;
    $('#whatsapp-share-link').href = createWhatsAppShareUrl(`¡Hola! Te invito a «${currentEvent.name}» el ${dateText} a las ${currentEvent.time || '14:00'} en ${currentEvent.location}. Confirma aquí: ${inviteUrl}`);
    updateInviteSyncStatus('Los invitados que confirmen aparecerán en la lista.');
  } catch (error) {
    console.error('Unable to create the event invitation.', error);
    $('#invite-modal').close();
    showToast(error.message);
  }
}

function personColor(name) {
  const person = attendees.find(item => item.name === name);
  return person ? person.color : colors[name.length % colors.length];
}

function attendeeForName(name) {
  return attendees.find(person => person.name === name) || null;
}

function initials(name) {
  return name.split(' ').map(part => part[0]).slice(0, 2).join('');
}

function renderTaskRow(task, index, interactive = false) {
  const viewer = attendees.find(person => person.id === currentViewerAttendeeId);
  const viewerName = viewer?.name || (currentEvent.ownerToken ? attendees.find(person => person.role === 'Organizador')?.name : authUser?.name) || '';
  const isMine = Boolean(task.person && ((task.personId && viewer?.id === task.personId) || (viewerName && task.person === viewerName)));
  const purchased = task.purchased === true || task.done === true;
  const canMarkPurchased = Boolean(currentEvent.ownerToken || isMine);
  const taskPerson = task.person ? attendeeForName(task.person) : null;
  const owner = task.person
    ? `${taskPerson ? attendeeAvatarMarkup(taskPerson, attendees.indexOf(taskPerson), 'mini-avatar avatar') : `<span class="mini-avatar" style="background:${personColor(task.person)}">${escapeHtml(initials(task.person))}</span>`}${escapeHtml(isMine ? 'Tú' : task.person)}`
    : '<span class="mini-avatar unassigned">＋</span>Pendiente';
  const proposal = task.proposalStatus === 'proposed';
  const proposalAction = proposal && currentEvent.ownerToken ? `<button class="secondary-button task-accept-button" type="button" data-accept-task="${escapeHtml(task.id || '')}">Aceptar</button>` : (proposal ? '<small class="task-proposal-label">Propuesta pendiente</small>' : '');
  const assignmentControl = currentEvent.ownerToken && interactive && !proposal ? `<select class="task-assignee" data-task-assignee="${escapeHtml(task.id || '')}" aria-label="Asignar tarea"><option value="">Sin asignar</option>${attendees.filter(person => ['Confirmado', 'Confirmada'].includes(person.status)).map(person => `<option value="${escapeHtml(person.name)}" ${person.name === task.person ? 'selected' : ''}>${escapeHtml(person.name)}</option>`).join('')}</select>` : '';
  const claimControl = !currentEvent.ownerToken && !task.person
    ? `<button class="task-check task-claim" data-task-index="${index}" aria-label="Asignarme esta cosa" ${interactive ? '' : 'tabindex="-1"'}>＋</button>`
    : '';
  const purchaseMark = purchased ? '✓' : '□';
  const purchasedControl = interactive && canMarkPurchased
    ? `<button class="task-purchased ${purchased ? 'done' : ''}" data-task-purchased="${escapeHtml(task.id || '')}" type="button" aria-label="${purchased ? 'Marcar compra pendiente' : 'Marcar como comprado'}" title="${purchased ? 'Marcar compra pendiente' : 'Marcar como comprado'}">${purchaseMark}</button>`
    : `<span class="task-purchased task-purchased-static ${purchased ? 'done' : ''}" aria-label="${purchased ? 'Comprado' : 'Pendiente de compra'}" title="${purchased ? 'Comprado' : 'Pendiente de compra'}">${purchaseMark}</span>`;
  return `<div class="task-row${isMine ? ' task-row-mine' : ''}" data-task-id="${escapeHtml(task.id || '')}">
    ${claimControl}
    <span class="task-main"><strong>${escapeHtml(task.name)}</strong><small>${escapeHtml(task.quantity || 'Cantidad por definir')}</small></span>
    <span class="task-owner">${assignmentControl || owner}${proposalAction}${purchasedControl}</span>
  </div>`;
}

function renderTasks() {
  const assignedCount = tasks.filter(task => task.person).length;
  $('#task-preview').innerHTML = tasks.slice(0, 5).map((task, index) => renderTaskRow(task, index)).join('');
  const viewer = attendees.find(person => person.id === currentViewerAttendeeId);
  const viewerName = viewer?.name || (currentEvent.ownerToken ? attendees.find(person => person.role === 'Organizador')?.name : authUser?.name) || '';
  const visibleTasks = taskFilter === 'mine'
    ? tasks.filter(task => task.person && ((task.personId && viewer?.id === task.personId) || (viewerName && task.person === viewerName)))
    : taskFilter === 'unassigned'
      ? tasks.filter(task => !task.person)
      : tasks;
  const emptyFilterMessage = taskFilter === 'unassigned' ? 'No hay compras sin asignar.' : 'No tienes compras asignadas en este evento.';
  $('#task-board').innerHTML = visibleTasks.length
    ? visibleTasks.map(task => renderTaskRow(task, tasks.indexOf(task), true)).join('')
    : `<p class="task-filter-empty">${emptyFilterMessage}</p>`;
  const taskFilterInput = $('#task-filter');
  if (taskFilterInput) {
    taskFilterInput.value = taskFilter;
    taskFilterInput.onchange = event => {
      taskFilter = ['mine', 'unassigned'].includes(event.target.value) ? event.target.value : 'all';
      renderTasks();
    };
  }
  $('#task-progress').textContent = `${assignedCount} de ${tasks.length}`;
  $('#status-unassigned-count').textContent = tasks.length - assignedCount;
  $('#nav-task-count').textContent = tasks.length;

  $$('.task-check').forEach(button => {
    button.addEventListener('click', async () => {
      const task = tasks[Number(button.dataset.taskIndex)];
      const attendeeToken = joinedInvitationTokens[currentEvent.inviteToken];
      const accountAttendeeAccess = Boolean(authUser && currentViewerAttendeeId);
      if (!currentEvent.ownerToken && task.id && !task.person) {
        if (!attendeeToken && !accountAttendeeAccess) {
          showToast('Necesitas estar unido al evento para asignarte esta tarea.');
          return;
        }
        try {
          const headers = attendeeToken ? { 'X-Attendee-Token': attendeeToken } : {};
          const invitation = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/tasks/${encodeURIComponent(task.id)}`, { method: 'PATCH', headers, body: JSON.stringify({ action: 'claim' }) });
          tasks = invitation.tasks;
          eventNotifications = invitation.notifications || eventNotifications;
          renderAll();
        } catch (error) { showToast(error.message); }
        return;
      }
      showToast('La compra se marca con el check de € cuando esté hecha.');
    });
  });
  $$('button.task-purchased').forEach(button => button.addEventListener('click', async () => {
    const task = tasks.find(item => item.id === button.dataset.taskPurchased);
    if (!task) return;

    const viewer = attendees.find(person => person.id === currentViewerAttendeeId);
    const attendeeToken = joinedInvitationTokens[currentEvent.inviteToken];
    const accountAttendeeAccess = Boolean(authUser && currentViewerAttendeeId);
    if (!currentEvent.ownerToken && !attendeeToken && !accountAttendeeAccess) {
      showToast('Necesitas estar unido al evento para actualizar la compra.');
      return;
    }

    // Al marcar una compra nueva, primero pedimos los datos del ticket.
    // Si ya estaba comprada, el mismo botón permite deshacerlo directamente.
    if (!(task.purchased === true || task.done === true)) {
      pendingPurchaseTaskId = task.id;
      $('#expense-name').value = task.name;
      populatePeopleOptions();
      $('#expense-person').value = currentEvent.ownerToken ? (task.personId || expensePayer(task)?.id || '') : (viewer?.id || '');
      openDialog('#expense-modal');
      return;
    }

    try {
      const headers = currentEvent.ownerToken
        ? { 'X-Organizer-Token': currentEvent.ownerToken }
        : (attendeeToken ? { 'X-Attendee-Token': attendeeToken } : {});
      const invitation = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/tasks/${encodeURIComponent(task.id)}`, { method: 'PATCH', headers, body: JSON.stringify({ action: 'purchase' }) });
      tasks = invitation.tasks;
      eventNotifications = invitation.notifications || eventNotifications;
      renderAll();
    } catch (error) { showToast(error.message); }
  }));
  $$('.task-accept-button').forEach(button => button.addEventListener('click', async () => {
    try {
      const invitation = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/tasks/${encodeURIComponent(button.dataset.acceptTask)}`, { method: 'PATCH', headers: { 'X-Organizer-Token': currentEvent.ownerToken }, body: JSON.stringify({ action: 'approve' }) });
      tasks = invitation.tasks;
      eventNotifications = invitation.notifications || eventNotifications;
      renderAll();
      showToast('Propuesta aceptada.');
    } catch (error) { showToast(error.message); }
  }));
  $$('.task-assignee').forEach(select => select.addEventListener('change', async () => {
    try {
      const invitation = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/tasks/${encodeURIComponent(select.dataset.taskAssignee)}`, { method: 'PATCH', headers: { 'X-Organizer-Token': currentEvent.ownerToken }, body: JSON.stringify({ person: select.value }) });
      tasks = invitation.tasks;
      eventNotifications = invitation.notifications || eventNotifications;
      renderAll();
      showToast(select.value ? 'Tarea asignada.' : 'Tarea liberada.');
    } catch (error) { showToast(error.message); }
  }));
}

function attendeeAvatarStyle(person, fallbackIndex = 0) {
  const value = person?.avatar;
  if (typeof value === 'string' && value.startsWith('data:image/')) return customImageStyle(value);
  const avatarIndex = value === undefined || value === null || value === '' ? null : Number(value);
  if (Number.isInteger(avatarIndex) && avatarIndex >= 0 && avatarIndex < avatarImageCount) {
    return spriteStyle('/avatars.png', avatarIndex, 4, 3);
  }
  if (person?.id === currentViewerAttendeeId && authUser) {
    const ownAvatar = authUser.avatar;
    if (typeof ownAvatar === 'string' && ownAvatar.startsWith('data:image/')) return customImageStyle(ownAvatar);
    const ownAvatarIndex = Number(ownAvatar);
    if (Number.isInteger(ownAvatarIndex) && ownAvatarIndex >= 0 && ownAvatarIndex < avatarImageCount) {
      return spriteStyle('/avatars.png', ownAvatarIndex, 4, 3);
    }
  }
  if (Number.isInteger(fallbackIndex) && fallbackIndex >= 0) {
    return spriteStyle('/avatars.png', fallbackIndex % avatarImageCount, 4, 3);
  }
  return person?.color ? `background:${escapeHtml(person.color)};` : '';
}

function attendeeAvatarMarkup(person, fallbackIndex = 0, className = 'avatar') {
  const source = person?.avatar ? person : attendeeForName(person?.name) || person;
  const resolvedFallbackIndex = fallbackIndex >= 0 ? fallbackIndex : Math.max(0, attendees.indexOf(source));
  const style = attendeeAvatarStyle(source, resolvedFallbackIndex);
  const hasImage = style.includes('background-image:');
  return `<span class="${className}"${style ? ` style="${style}"` : ''}>${hasImage ? '' : escapeHtml(source.initial || '')}</span>`;
}

function renderAttendees() {
  const confirmedPeople = attendees.filter(person => person.status !== 'Pendiente' && person.status !== 'Cancelado');
  const confirmed = confirmedPeople.reduce((total, person) => total + attendeePeopleCount(person), 0);
  const pending = attendees.filter(person => person.status === 'Pendiente').length;
  $('#hero-attendee-count').textContent = confirmed;
  $('#hero-attendee-label').textContent = confirmed === 1 ? 'confirmado' : 'confirmados';
  $('#status-attendee-count').textContent = confirmed;
  $('#status-attendee-label').textContent = confirmed === 1 ? 'persona' : 'personas';
  $('#attendee-title-count').textContent = confirmed;
  $('#nav-attendee-count').textContent = confirmed;
  $('#pending-count').textContent = pending;
  $('#pending-label').textContent = pending === 1 ? 'pendiente' : 'pendientes';
  $('#status-pending-count').textContent = pending;
  $('#split-count').textContent = confirmed;
  $('#avatar-stack').innerHTML = confirmedPeople.slice(0, 4).map(person =>
    attendeeAvatarMarkup(person, confirmedPeople.indexOf(person))
  ).join('') + (confirmedPeople.length > 4 ? `<span class="avatar avatar-extra">+${confirmedPeople.length - 4}</span>` : '');
  $('#avatar-stack').setAttribute('aria-label', `${confirmed} ${confirmed === 1 ? 'asistente confirmado' : 'asistentes confirmados'}`);
  const me = attendees.find(person => person.id === currentViewerAttendeeId) || attendees[0];
  const organizerConfirmed = me?.status !== 'Pendiente' && me?.status !== 'Cancelado';
  $('#confirm-button').classList.toggle('confirmed', organizerConfirmed);
  $('#confirm-button').classList.toggle('hidden', Boolean(activeInviteToken && !currentViewerAttendeeId));
  $('#confirm-button-text').textContent = organizerConfirmed ? 'Asistencia confirmada' : 'Confirmar asistencia';

  $('#attendee-strip').innerHTML = attendees.slice(0, 6).map(person =>
    `<div class="person-chip">${attendeeAvatarMarkup(person, attendees.indexOf(person))}<span>${escapeHtml(person.name.split(' ')[0])}</span></div>`
  ).join('');
  $('#attendee-list').innerHTML = attendees.map((person, index) => `
    <div class="attendee-list-row" data-attendee-id="${escapeHtml(person.id || '')}">
       ${attendeeAvatarMarkup(person, index)}
      <span class="attendee-list-name"><strong>${escapeHtml(person.name)}</strong><small>${escapeHtml(person.role)} · ${escapeHtml(attendeePartyLabel(person))}</small></span>
       <span class="attendance-status ${person.status === 'Pendiente' || person.status === 'Cancelado' ? 'pending' : ''}">${person.status === 'Pendiente' ? 'Por confirmar' : person.status}</span>
       ${currentEvent.ownerToken && index > 0 ? `<button class="attendee-edit-button" type="button" data-edit-attendee="${escapeHtml(person.id || '')}" aria-label="Editar asistencia de ${escapeHtml(person.name)}">✎</button>` : ''}
       ${index > 0 && currentEvent.ownerToken ? `<button class="attendee-delete-button" type="button" data-delete-attendee="${index}" aria-label="Eliminar a ${escapeHtml(person.name)}">×</button>` : ''}
       ${!currentEvent.ownerToken && person.id === currentViewerAttendeeId ? `<button class="attendee-edit-button" type="button" data-edit-attendee="${escapeHtml(person.id || '')}" aria-label="Editar mi asistencia">✎</button>` : ''}
    </div>`).join('');
  populatePeopleOptions();
}

function openAttendeeDeleteConfirmation(index) {
  const person = attendees[index];
  if (!person || index === 0) return;
  attendeeToDeleteIndex = index;
  $('#attendee-delete-confirm-copy').textContent = `Se eliminará a «${person.name}» aunque su asistencia esté ${person.status === 'Pendiente' ? 'pendiente' : 'confirmada'}.`;
  openDialog('#attendee-delete-confirm-modal');
}

async function deleteSelectedAttendee() {
  const index = attendeeToDeleteIndex;
  const person = attendees[index];
  if (!person) return;
  const button = $('#confirm-attendee-delete');
  button.disabled = true;
  try {
    let remoteAttendees = null;
    if (currentEvent.inviteToken && currentEvent.ownerToken && person.id) {
      const invitation = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/attendees/${encodeURIComponent(person.id)}`, {
        method: 'DELETE',
        headers: { 'X-Organizer-Token': currentEvent.ownerToken }
      });
      remoteAttendees = invitation.attendees;
    }
    attendees = remoteAttendees || attendees.filter((_, attendeeIndex) => attendeeIndex !== index);
    renderAll();
    persistAppState();
    $('#attendee-delete-confirm-modal').close();
    attendeeToDeleteIndex = null;
    showToast('Asistente eliminado.');
  } catch (error) {
    console.error('Unable to delete attendee.', error);
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
}

// Legacy tickets only match a name when that name identifies exactly one attendee.
function expensePayer(expense) {
  if (expense.personId) return attendees.find(person => person.id === expense.personId) || null;
  const matches = attendees.filter(person => person.name === expense.person);
  return matches.length === 1 ? matches[0] : null;
}

let myGroupBalance = null;
let myGroupContext = null;

function renderMyGroupButton(balances) {
  const viewer = currentEvent.ownerToken ? attendees[0] : attendees.find(person => person.id === currentViewerAttendeeId);
  myGroupBalance = viewer?.id ? balances.find(person => person.id === viewer.id) : null;
  const button = $('#my-group-button');
  button.classList.toggle('hidden', !myGroupBalance);
  button.disabled = !myGroupBalance;
}

function makeOwnExpenseRowButton(row, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = row.className + ' my-group-entry-button';
  for (const attribute of row.attributes) {
    if (attribute.name.startsWith('data-')) button.setAttribute(attribute.name, attribute.value);
  }
  button.setAttribute('aria-label', label + '. Abrir Mi grupo');
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'my-group-modal');
  button.innerHTML = row.innerHTML + '<span class="my-group-entry-icon" aria-hidden="true">›</span>';
  button.addEventListener('click', openMyGroup);
  row.replaceWith(button);
}

function internalGroupKey(context) {
  return `organiza-plus.group.v1:${encodeURIComponent(context.eventId)}:${encodeURIComponent(context.attendeeId)}`;
}

function exactSplit(cents, count) {
  if (!count) return [];
  return Array.from({ length: count }, (_, index) => Math.floor(cents / count) + (index < cents % count ? 1 : 0));
}

function renderInternalGroup(values) {
  const context = myGroupContext;
  if (!context) return;
  const mode = $('#my-group-mode').value;
  const adults = Math.max(1, Number(context.person.adults) || 1);
  const children = Math.max(0, Number(context.person.children) || 0);
  const labels = Array.from({ length: adults }, (_, index) => index === 0 ? 'Tú' : `Adulto ${index + 1}`)
    .concat(Array.from({ length: children }, (_, index) => `Niño ${index + 1}`));
  let amounts = mode === 'adults' ? [...exactSplit(context.quota, adults), ...Array(children).fill(0)] : exactSplit(context.quota, labels.length);
  if (mode === 'custom' && Array.isArray(values) && values.length === labels.length && values.every(value => Number.isSafeInteger(value) && value >= 0)) amounts = values;
  $('#my-group-members').innerHTML = labels.map((label, index) => `<label for="group-member-${index}">${label}</label><input id="group-member-${index}" data-group-member type="number" min="0" step="0.01" required aria-label="Cuota de ${label} en euros" value="${(amounts[index] / 100).toFixed(2)}" ${mode === 'custom' ? '' : 'readonly'}>`).join('');
  updateInternalGroupTotal();
}

function internalGroupAmounts() {
  return $$('[data-group-member]').map(input => {
    const value = Number(input.value);
    return input.value !== '' && Number.isFinite(value) && value >= 0 && Math.abs(value * 100 - Math.round(value * 100)) < 0.00001 ? Math.round(value * 100) : NaN;
  });
}

function updateInternalGroupTotal() {
  const total = internalGroupAmounts().reduce((sum, value) => sum + value, 0);
  const difference = myGroupContext.quota - total;
  $('#my-group-feedback').textContent = !Number.isSafeInteger(total) ? 'Introduce importes válidos con dos decimales.' :
    `Total interno: ${euro(total / 100)}. ${difference === 0 ? 'La suma coincide con la cuota familiar.' : `Diferencia: ${euro(difference / 100)}.`}`;
}

function openMyGroup() {
  if (!myGroupBalance) return;
  const person = myGroupBalance;
  myGroupContext = { eventId: currentEvent.id, attendeeId: person.id, person: { ...person }, quota: person.groupShareCents };
  $('#my-group-summary').textContent = `Cuota familiar: ${euro(person.groupShare)} · Adelantado: ${euro(person.paidCents / 100)} · Saldo: ${euro(person.balance)}`;
  let saved;
  try { saved = JSON.parse(localStorage.getItem(internalGroupKey(myGroupContext)) || 'null'); } catch { saved = null; }
  $('#my-group-mode').value = ['equal', 'adults', 'custom'].includes(saved?.mode) ? saved.mode : 'equal';
  renderInternalGroup(saved?.amounts);
  openDialog('#my-group-modal');
}
$('#my-group-button').addEventListener('click', openMyGroup);
$('#my-group-mode').addEventListener('change', () => renderInternalGroup());
$('#my-group-members').addEventListener('input', updateInternalGroupTotal);
$('#my-group-form').addEventListener('submit', event => {
  event.preventDefault();
  const amounts = internalGroupAmounts();
  if (!myGroupContext || amounts.some(value => !Number.isSafeInteger(value)) || amounts.reduce((sum, value) => sum + value, 0) !== myGroupContext.quota) {
    $('#my-group-feedback').textContent = 'La suma debe coincidir exactamente con la cuota familiar.';
    return;
  }
  try {
    localStorage.setItem(internalGroupKey(myGroupContext), JSON.stringify({ mode: $('#my-group-mode').value, amounts }));
    $('#my-group-feedback').textContent = 'Reparto interno guardado en este dispositivo.';
  } catch { $('#my-group-feedback').textContent = 'No se pudo guardar el reparto en este dispositivo.'; }
});

function renderExpenses() {
  const total = expenses.reduce((sum, expense) => sum + Math.round(expense.amount * 100), 0) / 100;
  const confirmed = attendees.filter(person => ['Confirmado', 'Confirmada'].includes(person.status))
    .reduce((totalPeople, person) => totalPeople + attendeePeopleCount(person), 0);
  const share = confirmed ? total / confirmed : 0;
  $('#total-expenses').textContent = euro(total);
  $('#expense-total-large').textContent = euro(total);
  $('#per-person-total').textContent = euro(share);
  $('#ticket-count').textContent = expenses.length;
  $('#split-count').textContent = confirmed;
  $('#expense-list').innerHTML = expenses.map(expense => `
    <div class="expense-entry" data-expense-id="${escapeHtml(expense.id || '')}">
      <span class="expense-symbol">↗</span>
      <span class="expense-entry-copy"><strong>${escapeHtml(expense.name)}</strong><small>Pagado por ${escapeHtml(expense.person)} · ${escapeHtml(expense.date)}</small></span>
      <span class="expense-entry-amount">${euro(expense.amount)}</span>
    </div>`).join('');

  const totalCents = expenses.reduce((sum, expense) => sum + Math.round(expense.amount * 100), 0);
  const confirmedPeople = attendees.filter(person => ['Confirmado', 'Confirmada'].includes(person.status));
  const baseShareCents = confirmed ? Math.floor(totalCents / confirmed) : 0;
  let remainingExtraShareCents = confirmed ? totalCents % confirmed : 0;
  const paidByPerson = new Map();
  expenses.forEach(expense => {
    const paidCents = Math.round(expense.amount * 100);
    const payer = expensePayer(expense);
    if (payer) paidByPerson.set(payer, (paidByPerson.get(payer) || 0) + paidCents);
  });
  const balances = confirmedPeople
    .map(person => {
      const groupSize = attendeePeopleCount(person);
      const groupExtraShareCents = Math.min(remainingExtraShareCents, groupSize);
      const groupShareCents = baseShareCents * groupSize + groupExtraShareCents;
      remainingExtraShareCents -= groupExtraShareCents;
      return {
        ...person,
        groupSize,
        groupShareCents,
        groupShare: groupShareCents / 100,
        paidCents: paidByPerson.get(person) || 0,
        balance: ((paidByPerson.get(person) || 0) - groupShareCents) / 100
      };
    })
    .sort((a, b) => b.balance - a.balance);
  renderMyGroupButton(balances);
  $('#balances-list').innerHTML = balances.map(person => `
    <div class="balance-entry">
      ${attendeeAvatarMarkup(person, attendees.indexOf(person), 'mini-avatar avatar')}
      <span class="balance-entry-copy"><strong>${escapeHtml(person.name)}</strong><small>${person.groupSize} ${person.groupSize === 1 ? 'persona' : 'personas'} · ${person.adults || 0} ${(person.adults || 0) === 1 ? 'adulto' : 'adultos'}${person.children ? ` · ${person.children} ${person.children === 1 ? 'niño' : 'niños'}` : ''} · Grupo: ${euro(person.groupShare)}</small></span>
      <span class="owes-note">${person.balance === 0 ? 'Saldado' : person.balance > 0 ? 'A recibir' : 'Pendiente'}</span>
      <span class="balance-amount ${person.balance < 0 ? 'owes' : ''}">${person.balance === 0 ? '' : person.balance > 0 ? '+' : '−'}${euro(Math.abs(person.balance))}</span>
    </div>`).join('') || '<p class="panel-subtitle">Todavía no hay cuentas que repartir.</p>';
  if (myGroupBalance) {
    const ownBalanceIndex = balances.findIndex(person => person.id === myGroupBalance.id);
    const ownBalanceRow = $('#balances-list').children[ownBalanceIndex];
    if (ownBalanceRow) makeOwnExpenseRowButton(ownBalanceRow, 'Tu balance');
    expenses.forEach((expense, index) => {
      if (expensePayer(expense)?.id === myGroupBalance.id) {
        makeOwnExpenseRowButton($('#expense-list').children[index], 'Tu ticket: ' + expense.name);
      }
    });
  }
}

function renderDateOptions() {
  const container = $('#date-options');
  if (!container) return;
  const options = uniqueDateOptions();
  const hasDate = options.length > 0;
  const hasVotingOptions = isDateVotingOpen();
  $('.date-panel').classList.toggle('hidden', !hasDate || currentTab !== 'overview');
  $('.date-panel .vote-tag').classList.toggle('hidden', !hasVotingOptions);
  $('.date-panel .panel-subtitle').classList.toggle('hidden', !hasVotingOptions);
  $('.date-panel .vote-footer').classList.toggle('hidden', !hasVotingOptions);
  $('#close-date-voting-button')?.classList.toggle('hidden', !hasVotingOptions || !currentEvent.ownerToken);
  if (!hasDate) {
    container.innerHTML = '';
    return;
  }
  if (!hasVotingOptions) {
    const option = options.find(item => item.date === currentEvent.date) || options[0];
    container.innerHTML = `
      <div class="single-date-confirmed">
        <span class="date-label"><strong>${formatDateLong(option.date)}</strong><small>${escapeHtml(option.time)}</small></span>
        <span class="single-date-badge">${currentEvent.dateVotingClosed ? 'Fecha cerrada' : 'Fecha confirmada'}</span>
      </div>`;
    return;
  }
  const maxVotes = Math.max(1, ...options.map(option => option.votes));
  container.innerHTML = options.map(option => `
    <button class="date-option ${selectedDate === option.date ? 'selected' : ''}" data-date="${option.date}" type="button">
      <span class="date-label"><strong>${formatDateLong(option.date)}</strong><small>${escapeHtml(option.time)}</small></span>
      <span class="vote-count">${option.votes} ${option.votes === 1 ? 'voto' : 'votos'}</span>
      <span class="vote-bar"><i style="width:${Math.max(14, (option.votes / maxVotes) * 100)}%"></i></span>
    </button>
  `).join('');
  const totalVotes = options.reduce((sum, option) => sum + option.votes, 0);
  $('#vote-message').textContent = currentVote ? `Tu voto: ${formatDateLong(currentVote)}` : `${totalVotes} votos registrados · Elige una fecha`;
  $('#add-vote-button').textContent = currentVote && selectedDate === currentVote ? 'Votado ✓' : 'Votar →';
}

function populatePeopleOptions() {
  if (!currentEvent.inviteToken) attendees.forEach(person => { if (!person.id) person.id = crypto.randomUUID(); });
  const options = attendees
    .filter(person => ['Confirmado', 'Confirmada'].includes(person.status))
    .map(person => `<option value="${escapeHtml(person.name)}">${escapeHtml(person.name)}</option>`)
    .join('');
  $('#task-person').innerHTML = `<option value="">Sin asignar</option>${options}`;
  const payerSelect = $('#expense-person');
  const selectedPayer = payerSelect.value;
  const payers = currentEvent.ownerToken || !currentEvent.inviteToken
    ? attendees.filter(person => ['Confirmado', 'Confirmada'].includes(person.status))
    : attendees.filter(person => person.id === currentViewerAttendeeId && ['Confirmado', 'Confirmada'].includes(person.status));
  payerSelect.innerHTML = payers.map(person => `<option value="${escapeHtml(person.id || '')}">${escapeHtml(person.name)}</option>`).join('');
  if (payers.some(person => person.id === selectedPayer)) payerSelect.value = selectedPayer;
  payerSelect.disabled = Boolean(currentEvent.inviteToken && !currentEvent.ownerToken);
}

function renderEventGallery() {
  const gallery = $('#event-gallery');
  if (!gallery) return;
  const eventCount = $('.main-nav .nav-count');
  const hasRealEvents = eventTemplates.some(event => event.id !== 'empty-workspace');
  if (eventCount) eventCount.textContent = hasRealEvents ? String(eventTemplates.length) : '0';
  if (!hasRealEvents) {
    gallery.innerHTML = '';
    return;
  }
  gallery.innerHTML = eventTemplates.map(event => `
    <button class="event-gallery-card ${event.id === currentEvent.id ? 'active' : ''}" data-event-id="${event.id}" type="button">
      <span class="event-card-indicator" aria-hidden="true">${event.id === currentEvent.id ? '✓' : '·'}</span>
      <span class="event-card-copy"><h3>${escapeHtml(event.name)}</h3><small>${formatDate(event.date)} · ${escapeHtml(event.location)}</small></span>
    </button>
  `).join('');
  $$('.event-gallery-card').forEach(card => {
    card.addEventListener('click', () => {
      const selected = eventTemplates.find(event => event.id === card.dataset.eventId);
      if (selected) {
        if (activateEvent(selected)) showToast(`Mostrando ${selected.name}`);
      }
    });
  });
}

function formatDate(dateValue) {
  const date = new Date(dateValue + 'T12:00:00');
  return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(date).replace('.', '');
}

function formatDateLong(dateValue) {
  const date = new Date(dateValue + 'T12:00:00');
  return capitalize(new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }).format(date).replace('.', ''));
}

function uniqueDateOptions() {
  return Array.from(new Map((Array.isArray(dateOptions) ? dateOptions : []).map(option => [option.date, option])).values());
}

function isDateVotingOpen() {
  return currentEvent?.dateVotingClosed !== true && uniqueDateOptions().length > 1;
}

function renderCurrentEvent() {
  const title = $('.breadcrumbs strong');
  const isEmptyWorkspace = currentEvent.id === 'empty-workspace';
  $$('.event-only').forEach(element => element.classList.toggle('hidden', isEmptyWorkspace));
  const isOrganizer = Boolean(currentEvent.ownerToken);
  $$('.organizer-only').forEach(element => element.classList.toggle('hidden', !isOrganizer));
  const shareEventButton = $('#share-event-button');
  if (shareEventButton) shareEventButton.classList.toggle('hidden', !isOrganizer && currentEvent.allowGuestSharing !== true);
  const inviteButton = $('#invite-button');
  if (inviteButton) inviteButton.classList.toggle('hidden', !isOrganizer);
  if (title) title.textContent = currentEvent.name;
  const heroTitle = document.querySelector('.event-hero h1');
  if (heroTitle) heroTitle.innerHTML = `${escapeHtml(currentEvent.name).replace(/ /g, '&nbsp;')}`;
  const heroKicker = document.querySelector('.event-kicker');
  if (heroKicker) heroKicker.innerHTML = `<span class="kicker-dot"></span> ${escapeHtml(currentEvent.badge.toUpperCase())} <span class="kicker-separator">·</span> ${escapeHtml(currentEvent.type.toUpperCase())}`;
  const heroDescription = document.querySelector('.hero-description');
  if (heroDescription) heroDescription.textContent = currentEvent.description;
  const organizer = attendees.find(person => person.role === 'Organizador') || attendees[0];
  const organizerLabel = document.querySelector('#event-organizer');
  if (organizerLabel) organizerLabel.textContent = `Organiza: ${organizer?.name || authUser?.name || 'Organizador'}`;
  const heroImage = document.querySelector('.hero-image');
  if (heroImage) {
    heroImage.setAttribute('aria-label', isEmptyWorkspace ? 'Ilustración de espacio vacío' : 'Ilustración del evento');
    if (currentEvent.id === 'empty-workspace') {
      heroImage.style.backgroundImage = '';
      heroImage.style.backgroundSize = '';
      heroImage.style.backgroundPosition = '';
      heroImage.classList.remove('event-image-selected');
    } else {
      const imageIndex = Number.isInteger(currentEvent.imageIndex) ? currentEvent.imageIndex : 0;
      if (currentEvent.imageData) {
        heroImage.style.backgroundImage = `url('${currentEvent.imageData}')`;
        heroImage.style.backgroundSize = 'cover';
        heroImage.style.backgroundPosition = 'center';
      } else {
        heroImage.style.backgroundImage = "url('/eventos.png')";
        heroImage.style.backgroundSize = '300% 300%';
        heroImage.style.backgroundPosition = `${(imageIndex % 3) * 50}% ${Math.floor(imageIndex / 3) * 50}%`;
      }
      heroImage.classList.add('event-image-selected');
    }
  }
  const meta = document.querySelectorAll('.meta-item strong');
  if (meta.length > 0) {
    if (isDateVotingOpen()) {
      meta[0].textContent = 'Fecha por decidir';
    } else {
      const dateText = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(currentEvent.date + 'T12:00:00'));
      meta[0].textContent = capitalize(dateText);
    }
    meta[1].textContent = currentEvent.location;
  }
  const dateMeta = document.querySelector('.meta-item small');
  if (dateMeta) dateMeta.textContent = isDateVotingOpen() ? 'Votación abierta' : `${currentEvent.time || '14:00'} h`;
  const locationMeta = document.querySelector('.meta-item:nth-child(2) small');
  if (locationMeta) {
    const mapQuery = encodeURIComponent(currentEvent.location);
    locationMeta.innerHTML = `<span>${escapeHtml(currentEvent.location)}</span> <a href="https://www.google.com/maps/search/?api=1&query=${mapQuery}" class="map-link" target="_blank" rel="noopener noreferrer">Ver mapa ↗</a>`;
  }
  const heading = document.querySelector('.breadcrumbs strong');
  if (heading) heading.textContent = currentEvent.name;
  updatePushNotificationUi();
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function notificationDestinationTab(notification) {
  if (notification?.targetType === 'attendee') return 'attendees';
  if (notification?.targetType === 'task') return 'tasks';
  if (notification?.targetType === 'expense') return 'expenses';
  if (notification?.targetType === 'chat') return 'chat';
  if (notification?.targetType === 'photo') return 'photos';
  const text = `${notification?.title || ''} ${notification?.detail || ''}`.toLocaleLowerCase('es-ES');
  if (text.includes('chat') || text.includes('mensaje')) return 'chat';
  if (text.includes('foto') || text.includes('álbum')) return 'photos';
  if (text.includes('asist') || text.includes('unido') || text.includes('confirm') || text.includes('cancel')) return 'attendees';
  if (text.includes('tarea') || text.includes('llevar') || text.includes('propuesta') || text.includes('comprad')) return 'tasks';
  if (text.includes('ticket') || text.includes('gasto') || text.includes('pag')) return 'expenses';
  return 'overview';
}

function unreadSectionNotifications(tab) {
  const viewerKey = currentEvent.ownerToken
    ? `organizer:${currentEvent.ownerToken}`
    : (currentViewerAttendeeId ? `attendee:${currentViewerAttendeeId}` : '');
  return eventNotifications.filter(notification => (
    notificationDestinationTab(notification) === tab
    && (!viewerKey || !Array.isArray(notification.readBy) || !notification.readBy.includes(viewerKey))
  ));
}

function viewSectionChanges(tab) {
  if (!['attendees', 'tasks', 'expenses', 'chat', 'photos'].includes(tab)) return;
  const unread = unreadSectionNotifications(tab).slice().sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  if (unread.length) {
    window.requestAnimationFrame(() => {
      if (tab === 'chat') highlightNotificationTarget(unread[0], tab);
      else unread.forEach((notification, index) => highlightNotificationTarget(notification, tab, { scroll: index === 0 }));
    });
  }
  const ids = unread.map(notification => notification.id).filter(Boolean);
  if (ids.length) queueNotificationRead(ids);
}

function highlightNotificationTarget(notification, tab, options = {}) {
  if (!notification) return;
  const text = `${notification.title || ''} ${notification.detail || ''}`.toLocaleLowerCase('es-ES');
  let elements = [];
  if (tab === 'attendees') {
    const person = notification.targetId
      ? attendees.find(item => item.id === notification.targetId)
      : attendees.find(item => text.includes(item.name.toLocaleLowerCase('es-ES')));
    if (person) elements = $$(`[data-attendee-id="${String(person.id).replace(/(["\\])/g, '\\$1')}"]`);
  } else if (tab === 'tasks') {
    const task = notification.targetId
      ? tasks.find(item => item.id === notification.targetId)
      : tasks.find(item => text.includes(item.name.toLocaleLowerCase('es-ES')));
    if (task) elements = $$(`[data-task-id="${String(task.id).replace(/(["\\])/g, '\\$1')}"]`);
  } else if (tab === 'expenses') {
    const expense = notification.targetId
      ? expenses.find(item => item.id === notification.targetId)
      : expenses.find(item => text.includes(item.name.toLocaleLowerCase('es-ES')));
    if (expense) elements = $$(`[data-expense-id="${String(expense.id).replace(/(["\\])/g, '\\$1')}"]`);
  } else if (tab === 'chat') {
    const message = notification.targetId
      ? communityMessages.find(item => item.id === notification.targetId)
      : communityMessages.slice().reverse().find(item => text.includes(item.authorName.toLocaleLowerCase('es-ES')));
    if (message) elements = $$(`[data-message-id="${String(message.id).replace(/(["\\])/g, '\\$1')}"]`);
  } else if (tab === 'photos') {
    const photo = notification.targetId
      ? eventPhotos.find(item => item.id === notification.targetId)
      : eventPhotos.slice().reverse().find(item => text.includes(item.authorName.toLocaleLowerCase('es-ES')));
    if (photo) elements = $$(`[data-photo-id="${String(photo.id).replace(/(["\\])/g, '\\$1')}"]`);
  }
  if (!elements.length) {
    if (['chat', 'photos'].includes(tab)) pendingNotificationHighlight = notification;
    return;
  }
  pendingNotificationHighlight = null;
  elements.forEach(element => {
    element.classList.remove('item-new-highlight');
    void element.offsetWidth;
    element.classList.add('item-new-highlight');
    window.setTimeout(() => element.classList.remove('item-new-highlight'), 4200);
  });
  if (options.scroll !== false) elements[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function setTab(tab, options = {}) {
  const validTabs = ['events', 'overview', 'attendees', 'tasks', 'expenses', 'chat', 'photos'];
  currentTab = validTabs.includes(tab) ? tab : 'overview';
  const hasEvent = currentEvent && currentEvent.id !== 'empty-workspace';
  const viewer = attendees.find(person => person.id === currentViewerAttendeeId);
  const canAccessCommunity = Boolean(currentEvent?.ownerToken || (viewer && ['Confirmado', 'Confirmada'].includes(viewer.status)));
  if (!hasEvent && ['attendees', 'tasks', 'expenses', 'chat', 'photos'].includes(currentTab)) currentTab = 'overview';
  if (!canAccessCommunity && ['chat', 'photos'].includes(currentTab)) currentTab = 'overview';
  // El organizador debe poder crear eventos desde cualquier apartado del espacio.
  const canCreateEvent = Boolean(authUser) && !/^\/join\//.test(window.location.pathname);
  $('#create-event-button')?.classList.toggle('hidden', !canCreateEvent);
  $('.event-label').classList.toggle('hidden', !hasEvent);
  $('.event-nav').classList.toggle('hidden', !hasEvent);
  $$('.event-nav [data-tab="chat"], .event-nav [data-tab="photos"]').forEach(button => button.classList.toggle('hidden', !canAccessCommunity));
  const showOverview = currentTab === 'overview';
  const showEventGallery = currentTab === 'overview' || currentTab === 'events';
  $('#event-gallery').classList.toggle('hidden', !showEventGallery);
  $('.event-hero').classList.toggle('hidden', !showOverview);
  $('.event-status').classList.toggle('hidden', !showOverview || !hasEvent);
  $('.content-grid').classList.toggle('hidden', !showOverview || !hasEvent);
  $('#plan-panel').classList.toggle('hidden', !showOverview || !hasEvent);
  $('.date-panel').classList.toggle('hidden', !showOverview || !hasEvent);
  $('.attendees-panel').classList.toggle('hidden', !showOverview || !hasEvent);
  $('#attendees-view').classList.toggle('hidden', currentTab !== 'attendees' || !hasEvent);
  $('#tasks-view').classList.toggle('hidden', currentTab !== 'tasks' || !hasEvent);
  $('#expenses-view').classList.toggle('hidden', currentTab !== 'expenses' || !hasEvent);
  $('#chat-view').classList.toggle('hidden', currentTab !== 'chat' || !hasEvent || !canAccessCommunity);
  $('#photos-view').classList.toggle('hidden', currentTab !== 'photos' || !hasEvent || !canAccessCommunity);
  $$('.sidebar .nav-link[data-tab]').forEach(button => button.classList.toggle('active', button.dataset.tab === currentTab));
  if (['chat', 'photos'].includes(currentTab)) loadCommunity();
  if (options.highlight) highlightNotificationTarget(options.notification, currentTab);
  if (['attendees', 'tasks', 'expenses', 'chat', 'photos'].includes(currentTab)) {
    viewSectionChanges(currentTab);
    renderNotifications();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

const swipeSurface = $('.main-content');
let swipeStart = null;
swipeSurface?.addEventListener('touchstart', event => {
  if (event.touches.length !== 1 || event.target.closest?.('input, textarea, select, button, a, dialog')) return;
  const touch = event.touches[0];
  swipeStart = { x: touch.clientX, y: touch.clientY, time: Date.now() };
}, { passive: true });
swipeSurface?.addEventListener('touchend', event => {
  if (!swipeStart || event.changedTouches.length !== 1) return;
  const touch = event.changedTouches[0];
  const deltaX = touch.clientX - swipeStart.x;
  const deltaY = touch.clientY - swipeStart.y;
  const elapsed = Date.now() - swipeStart.time;
  swipeStart = null;
  if (elapsed > 700 || Math.abs(deltaX) < 55 || Math.abs(deltaX) < Math.abs(deltaY) * 1.25) return;
  const tabs = ['overview', ...$$('.event-nav [data-tab]')
    .filter(button => !button.classList.contains('hidden'))
    .map(button => button.dataset.tab)
    .filter(tab => tab !== 'overview')];
  const currentIndex = tabs.indexOf(currentTab);
  if (currentIndex < 0) return;
  const nextIndex = currentIndex + (deltaX < 0 ? 1 : -1);
  if (nextIndex >= 0 && nextIndex < tabs.length) setTab(tabs[nextIndex]);
});

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]);
}

function communityHeaders() {
  if (currentEvent.ownerToken) return { 'X-Organizer-Token': currentEvent.ownerToken };
  const attendeeToken = joinedInvitationTokens[currentEvent.inviteToken];
  return attendeeToken ? { 'X-Attendee-Token': attendeeToken } : {};
}

function renderCommunity() {
  const chat = $('#chat-messages');
  if (chat) {
    const previousScrollTop = chat.scrollTop;
    communityMessages.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    chat.innerHTML = communityMessages.length
      ? communityMessages.map(message => `<article class="chat-message" data-message-id="${escapeHtml(message.id || '')}"><div class="chat-message-heading"><strong>${escapeHtml(message.authorName)}</strong><small>${escapeHtml(new Date(message.createdAt).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}</small></div><p>${escapeHtml(message.text)}</p></article>`).join('')
      : '<p class="empty-hint">Todavía no hay mensajes. ¡Saluda al grupo!</p>';
    chat.scrollTop = previousScrollTop;
  }
  const grid = $('#photo-grid');
  if (grid) {
    grid.innerHTML = eventPhotos.length
      ? eventPhotos.slice().reverse().map(photo => `<figure class="event-photo" data-photo-id="${escapeHtml(photo.id || '')}"><img src="${photo.data}" alt="${escapeHtml(photo.name)}" loading="lazy"><figcaption>${escapeHtml(photo.authorName)} · ${escapeHtml(photo.name)}</figcaption></figure>`).join('')
      : '<p class="empty-hint">Todavía no hay fotos. Comparte la primera del evento.</p>';
  }
  if (pendingNotificationHighlight && ['chat', 'photos'].includes(currentTab)) highlightNotificationTarget(pendingNotificationHighlight, currentTab);
}

async function loadCommunity(force = false) {
  const viewerKey = currentEvent?.ownerToken ? `organizer:${currentEvent.ownerToken}` : `attendee:${currentViewerAttendeeId || joinedInvitationTokens[currentEvent?.inviteToken] || ''}`;
  if (!currentEvent?.inviteToken || communityLoading || (!force && communityLoadedToken === currentEvent.inviteToken && communityLoadedViewerKey === viewerKey)) return;
  const viewer = attendees.find(person => person.id === currentViewerAttendeeId);
  if (!currentEvent.ownerToken && (!viewer || !['Confirmado', 'Confirmada'].includes(viewer.status))) return;
  communityLoading = true;
  try {
    const [result, photosResult] = await Promise.all([
      requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/chat`, { headers: communityHeaders() }),
      requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/photos`, { headers: communityHeaders() })
    ]);
    communityMessages = result.chatMessages || [];
    eventPhotos = photosResult.photos || [];
    eventNotifications = photosResult.notifications || result.notifications || eventNotifications;
    communityLoadedToken = currentEvent.inviteToken;
    communityLoadedViewerKey = viewerKey;
    renderCommunity();
    viewSectionChanges(currentTab);
    renderNotifications();
  } catch (error) {
    if (currentTab === 'chat' || currentTab === 'photos') showToast(error.message);
  } finally {
    communityLoading = false;
  }
}

async function compressPhoto(file) {
  const source = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = URL.createObjectURL(file);
  });
  const scale = Math.min(1, 1600 / source.width, 1600 / source.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', .78);
}

$('#chat-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  if (form.dataset.sending === 'true') return;
  const input = $('#chat-message');
  const submitButton = form.querySelector('button[type="submit"]');
  const text = input.value.trim();
  if (!text || !currentEvent.inviteToken) return;
  form.dataset.sending = 'true';
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.setAttribute('aria-busy', 'true');
    submitButton.textContent = 'Enviando…';
  }
  try {
    const result = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/chat`, { method: 'POST', headers: communityHeaders(), body: JSON.stringify({ text }) });
    communityMessages = result.chatMessages || [];
    eventNotifications = result.notifications || eventNotifications;
    input.value = '';
    communityLoadedToken = currentEvent.inviteToken;
    renderCommunity();
    renderNotifications();
  } catch (error) {
    showToast(error.message);
  } finally {
    form.dataset.sending = 'false';
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.removeAttribute('aria-busy');
      submitButton.innerHTML = 'Enviar <span>↗</span>';
    }
  }
});

$('#photo-input').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || !currentEvent.inviteToken) return;
  try {
    const data = await compressPhoto(file);
    const result = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/photos`, { method: 'POST', headers: communityHeaders(), body: JSON.stringify({ name: file.name.replace(/\.[^.]+$/, ''), data }) });
    eventPhotos = result.photos || [];
    eventNotifications = result.notifications || eventNotifications;
    communityLoadedToken = currentEvent.inviteToken;
    renderCommunity();
    renderNotifications();
    showToast('Foto compartida con el grupo.');
  } catch (error) { showToast(error.message || 'No se pudo compartir la foto.'); }
});

$$('[data-tab]').forEach(button => button.addEventListener('click', () => setTab(button.dataset.tab)));

function renderNotifications() {
  const viewerKey = currentEvent.ownerToken
    ? `organizer:${currentEvent.ownerToken}`
    : (currentViewerAttendeeId ? `attendee:${currentViewerAttendeeId}` : '');
  const unreadCount = eventNotifications.filter(notification => !viewerKey || !Array.isArray(notification.readBy) || !notification.readBy.includes(viewerKey)).length;
  announceNewNotifications(eventNotifications, viewerKey);
  const unreadTabs = new Set();
  eventNotifications.forEach(notification => {
    const isUnread = !viewerKey || !Array.isArray(notification.readBy) || !notification.readBy.includes(viewerKey);
    if (isUnread) unreadTabs.add(notificationDestinationTab(notification));
  });
  $('[data-inbox-dot]')?.classList.toggle('visible', unreadCount > 0);
  $$('[data-section-dot]').forEach(dot => dot.classList.toggle('visible', unreadTabs.has(dot.dataset.sectionDot)));
}

function queueNotificationRead(ids) {
  ids.forEach(id => pendingNotificationReadIds.add(id));
  window.clearTimeout(notificationReadTimer);
  notificationReadTimer = window.setTimeout(() => {
    const queuedIds = Array.from(pendingNotificationReadIds);
    pendingNotificationReadIds.clear();
    markNotificationIdsRead(queuedIds);
  }, 350);
}

async function markNotificationIdsRead(ids) {
  if (!currentEvent.inviteToken || !ids.length) return;
  try {
    const result = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/notifications/read`, {
      method: 'PATCH',
      headers: communityHeaders(),
      body: JSON.stringify({ notificationIds: ids })
    });
    eventNotifications = result.notifications || eventNotifications;
    renderNotifications();
  } catch (error) {
    ids.forEach(id => notificationReadInProgress.delete(id));
    console.warn('No se pudo marcar la notificación como vista.', error);
  }
}

async function markNotificationsRead() {
  if (!currentEvent.inviteToken) return;
  try {
    const result = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/notifications/read`, { method: 'PATCH', headers: communityHeaders() });
    eventNotifications = result.notifications || [];
    renderNotifications();
    showToast('Notificaciones marcadas como leídas.');
  } catch (error) { showToast(error.message); }
}

$('#confirm-button').addEventListener('click', async () => {
  const me = attendees.find(person => person.id === currentViewerAttendeeId) || attendees[0];
  if (!me) return;
  const token = joinedInvitationTokens[currentEvent.inviteToken];
  const nextStatus = me.status === 'Cancelado' || me.status === 'Pendiente' ? 'Confirmado' : 'Cancelado';
  if (currentEvent.inviteToken && token && me.id) {
    try {
      const result = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/attendees/${encodeURIComponent(me.id)}`, {
        method: 'PATCH',
        headers: { 'X-Attendee-Token': token },
        body: JSON.stringify({ status: nextStatus, adults: me.adults || 1, children: me.children || 0 })
      });
      attendees = result.attendees;
      eventNotifications = result.notifications || eventNotifications;
      showToast(nextStatus === 'Confirmado' ? '¡Genial! Ya has confirmado tu asistencia.' : 'Has cancelado tu asistencia.');
    } catch (error) {
      showToast(error.message);
      return;
    }
  } else {
    me.status = nextStatus;
    showToast(nextStatus === 'Confirmado' ? '¡Genial! Ya has confirmado tu asistencia.' : 'Has cancelado tu asistencia.');
  }
  renderAll();
  persistAppState();
});

$('#date-options').addEventListener('click', event => {
  const button = event.target.closest('.date-option');
  if (!button) return;
  selectedDate = button.dataset.date;
  renderDateOptions();
  persistAppState();
});

$('#add-vote-button').addEventListener('click', async () => {
  if (!isDateVotingOpen()) return;
  if (!selectedDate) {
    showToast('Elige primero la fecha que prefieres.');
    return;
  }
  if (selectedDate === currentVote) {
    showToast('Ya has votado por esa fecha.');
    return;
  }
  const selectedOption = dateOptions.find(option => option.date === selectedDate);
  if (!selectedOption) return;
  const voteButton = $('#add-vote-button');
  voteButton.disabled = true;
  voteButton.textContent = 'Guardando…';
  try {
    if (currentEvent.inviteToken) {
      const invitation = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/date-vote`, {
        method: 'POST', headers: communityHeaders(), body: JSON.stringify({ date: selectedDate })
      });
      currentEvent = { ...currentEvent, ...(invitation.event || {}) };
      dateOptions = invitation.dateOptions || dateOptions;
      eventNotifications = invitation.notifications || eventNotifications;
    } else {
      if (currentVote) {
        const previousOption = dateOptions.find(option => option.date === currentVote);
        if (previousOption) previousOption.votes = Math.max(0, previousOption.votes - 1);
      }
      selectedOption.votes += 1;
    }
    currentVote = selectedDate;
    renderAll();
    persistAppState();
    showToast(`Tu voto para ${formatDateLong(selectedDate)} se ha guardado.`);
  } catch (error) {
    showToast(error.message);
  } finally {
    voteButton.disabled = false;
    renderDateOptions();
  }
});

$('#close-date-voting-button').addEventListener('click', async () => {
  if (!isDateVotingOpen() || !currentEvent.ownerToken) return;
  const option = dateOptions.find(item => item.date === selectedDate)
    || dateOptions.slice().sort((a, b) => b.votes - a.votes)[0];
  if (!option) return;
  if (!window.confirm(`¿Cerrar la votación con ${formatDateLong(option.date)}? Después nadie podrá cambiar su voto.`)) return;
  const button = $('#close-date-voting-button');
  button.disabled = true;
  try {
    const invitation = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/date-voting`, {
      method: 'PATCH', headers: { 'X-Organizer-Token': currentEvent.ownerToken }, body: JSON.stringify({ date: option.date })
    });
    currentEvent = { ...currentEvent, ...(invitation.event || {}) };
    dateOptions = invitation.dateOptions || [option];
    eventNotifications = invitation.notifications || eventNotifications;
    selectedDate = option.date;
    currentVote = option.date;
    renderAll();
    persistAppState();
    showToast(`Fecha cerrada: ${formatDateLong(option.date)}.`);
  } catch (error) {
    showToast(error.message);
  } finally {
    button.disabled = false;
  }
});

function openDialog(id) {
  const dialog = $(id);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

$('#open-task-modal').addEventListener('click', () => openDialog('#task-modal'));
$('#open-task-modal-secondary').addEventListener('click', () => openDialog('#task-modal'));
$('#open-expense-modal').addEventListener('click', () => {
  populatePeopleOptions();
  openDialog('#expense-modal');
});
$('#invite-button').addEventListener('click', openInviteFlow);
$('#create-event-button').addEventListener('click', startEventWizard);
$('#tutorial-button').addEventListener('click', () => openDialog('#tutorial-modal'));
$('#tutorial-create-event').addEventListener('click', () => {
  $('#tutorial-modal').close();
  startEventWizard();
});
$('#delete-event-button').addEventListener('click', openEventActions);
$('#share-event-button').addEventListener('click', () => {
  $('#event-actions-modal').close();
  openInviteFlow();
});
$('#edit-event-button').addEventListener('click', startEventEdit);
$('#open-delete-confirm').addEventListener('click', openDeleteConfirmation);
$('#cancel-delete').addEventListener('click', () => $('#delete-confirm-modal').close());
$('#confirm-delete').addEventListener('click', deleteCurrentEvent);
$('#attendee-list').addEventListener('click', event => {
  const editButton = event.target.closest('[data-edit-attendee]');
  if (editButton) {
    const targetId = editButton.dataset.editAttendee || currentViewerAttendeeId;
    const person = attendees.find(item => item.id === targetId);
    if (!person) return;
    editingOwnAttendance = true;
    editingAttendeeId = person.id;
    activeInviteToken = activeInviteToken || currentEvent.inviteToken || '';
    if (!currentEvent.ownerToken) currentViewerAttendeeId = person.id;
    $('#join-name').value = person.name;
    $('#join-name').readOnly = true;
    $('#join-guest-fields').classList.remove('hidden');
    $('#join-party-fields').classList.remove('hidden');
    $('#join-submit').classList.remove('hidden');
    $('#join-submit').innerHTML = 'Guardar cambios <span>✓</span>';
    $('#join-adults').value = Math.max(0, (person.adults || 1) - 1);
    $('#join-children').value = person.children || 0;
    $('#join-feedback').textContent = '';
    updateJoinAuthenticationUi();
    openDialog('#join-modal');
    return;
  }
  const button = event.target.closest('[data-delete-attendee]');
  if (!button) return;
  openAttendeeDeleteConfirmation(Number(button.dataset.deleteAttendee));
});
$('#cancel-attendee-delete').addEventListener('click', () => {
  attendeeToDeleteIndex = null;
  $('#attendee-delete-confirm-modal').close();
});
$('#confirm-attendee-delete').addEventListener('click', deleteSelectedAttendee);
$$('.modal-close').forEach(button => button.addEventListener('click', () => {
  const dialog = button.closest('dialog');
  if (dialog?.id === 'join-modal') {
    editingOwnAttendance = false;
    editingAttendeeId = '';
  }
  dialog.close();
}));

$('#auth-toggle').addEventListener('click', () => setAuthMode(authMode === 'login' ? 'register' : 'login'));
$('#auth-forgot').addEventListener('click', () => setAuthMode('forgot-request'));
$('#auth-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const submitButton = $('#auth-submit');
  submitButton.disabled = true;
  $('#auth-feedback').textContent = authMode === 'register' ? 'Creando tu cuenta…' : authMode === 'forgot-request' ? 'Enviando el código…' : authMode === 'forgot-reset' ? 'Actualizando la contraseña…' : 'Comprobando tus datos…';
  try {
    if (authMode === 'forgot-request') {
      await requestApi('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email: form.get('email') }) });
      $('#auth-feedback').textContent = 'Si existe una cuenta con ese correo, recibirás un código en unos minutos.';
      setAuthMode('forgot-reset');
      $('#auth-email').value = form.get('email');
      return;
    }
    if (authMode === 'forgot-reset') {
      await requestApi('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ email: form.get('email'), code: form.get('code'), password: form.get('newPassword') }) });
      setAuthMode('login');
      $('#auth-password').value = '';
      $('#auth-feedback').textContent = 'Contraseña actualizada. Ya puedes iniciar sesión.';
      return;
    }
    const result = await requestApi(`/api/auth/${authMode}`, {
      method: 'POST',
      body: JSON.stringify({ name: form.get('name'), email: form.get('email'), password: form.get('password') })
    });
    authUser = result.user;
    const profileName = $('.profile-copy strong');
    if (profileName) profileName.textContent = authUser.name;
    $('#auth-modal').close();
    if (activeInviteToken) {
      updateJoinAuthenticationUi();
      openDialog('#join-modal');
      showToast(`Sesión iniciada como ${authUser.name}.`);
    } else {
      await loadOwnedEvents();
      showToast(`Bienvenido, ${authUser.name}.`);
    }
  } catch (error) {
    $('#auth-feedback').textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

$('#join-login-button').addEventListener('click', () => {
  $('#join-modal').close();
  setAuthMode('login');
  openDialog('#auth-modal');
});

$('#join-guest-button').addEventListener('click', () => {
  $('#join-guest-fields').classList.remove('hidden');
  $('#join-party-fields').classList.remove('hidden');
  $('#join-submit').classList.remove('hidden');
  $('#join-name').required = true;
  $('#join-guest-button').classList.add('hidden');
  $('#join-name').focus();
});

$('#profile-button').addEventListener('click', openProfile);
$('#enable-push-button').addEventListener('click', enablePushNotifications);
$('#push-prompt-button').addEventListener('click', enablePushNotifications);

$('#event-image-upload').addEventListener('change', event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) openImageCrop(file, 'event');
});

$('#avatar-image-upload').addEventListener('change', event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (file) openImageCrop(file, 'avatar');
});

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  $('#install-app-button').classList.remove('hidden');
});

$('#install-app-button').addEventListener('click', async () => {
  if (!deferredInstallPrompt) {
    showToast('En el móvil usa el menú del navegador y elige «Añadir a pantalla de inicio».');
    return;
  }
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  $('#install-app-button').classList.add('hidden');
});

$('#avatar-picker').addEventListener('click', event => {
  if (event.target.closest('[data-avatar-custom]')) {
    selectedAvatarIndex = -1;
    renderAvatarPicker();
    return;
  }
  const choice = event.target.closest('[data-avatar-index]');
  if (!choice) return;
  selectedAvatarIndex = Number(choice.dataset.avatarIndex);
  renderAvatarPicker();
});

$('#event-image-picker').addEventListener('click', event => {
  if (event.target.closest('[data-event-custom]')) {
    wizardImageIndex = -1;
    renderEventImagePicker();
    return;
  }
  const choice = event.target.closest('[data-event-image]');
  if (!choice) return;
  wizardImageIndex = Number(choice.dataset.eventImage);
  wizardEventImageData = '';
  renderEventImagePicker();
});

$('#crop-zoom').addEventListener('input', event => {
  imageCropState.zoom = Number(event.target.value);
  drawCropPreview();
});

$('#crop-frame').addEventListener('pointerdown', event => {
  imageCropState.dragging = true;
  imageCropState.startX = event.clientX;
  imageCropState.startY = event.clientY;
  imageCropState.startOffsetX = imageCropState.offsetX;
  imageCropState.startOffsetY = imageCropState.offsetY;
  event.currentTarget.setPointerCapture(event.pointerId);
});
$('#crop-frame').addEventListener('pointermove', event => {
  if (!imageCropState.dragging) return;
  imageCropState.offsetX = imageCropState.startOffsetX + event.clientX - imageCropState.startX;
  imageCropState.offsetY = imageCropState.startOffsetY + event.clientY - imageCropState.startY;
  drawCropPreview();
});
$('#crop-frame').addEventListener('pointerup', () => { imageCropState.dragging = false; });
$('#crop-frame').addEventListener('pointercancel', () => { imageCropState.dragging = false; });
$('#cancel-image-crop').addEventListener('click', () => $('#image-crop-modal').close());
$('#confirm-image-crop').addEventListener('click', confirmImageCrop);

$('#profile-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const submitButton = $('#profile-submit');
  submitButton.disabled = true;
  $('#profile-feedback').textContent = 'Guardando cambios…';
  try {
    const result = await requestApi('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ name: form.get('name'), password: form.get('password'), avatar: customAvatarImageData && selectedAvatarIndex === -1 ? customAvatarImageData : String(Math.max(0, selectedAvatarIndex)) })
    });
    authUser = result.user;
    updateProfileUi();
    if (currentEvent?.inviteToken) renderAttendees();
    $('#profile-modal').close();
    showToast('Perfil actualizado.');
  } catch (error) {
    $('#profile-feedback').textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

$('#logout-button').addEventListener('click', async () => {
  $('#profile-modal').close();
  try {
    await requestApi('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) });
  } catch (error) {
    console.error('Unable to close the organizer session.', error);
  }
  authUser = null;
  try { localStorage.removeItem(storageKey); } catch (error) { console.error('Unable to clear local organizer data.', error); }
  showEmptyWorkspace();
  setAuthMode('login');
  openDialog('#auth-modal');
});

function localDateAfter(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function startEventWizard() {
  editingEventId = null;
  $('#event-form').reset();
  wizardStep = 0;
  wizardImageIndex = 0;
  wizardEventImageData = '';
  renderEventImagePicker();
  wizardInvitees = [];
  wizardDates = [
    { date: localDateAfter(7), time: '14:00' },
    { date: localDateAfter(14), time: '14:00' }
  ];
  wizardTasks = [{ name: 'Comida para compartir', quantity: 'Para el grupo', person: '' }];
  renderWizardInvites();
  renderWizardDates();
  renderWizardTasks();
  $('#wizard-finish').innerHTML = 'Crear evento <span>✓</span>';
  updateWizardStep();
  openDialog('#event-modal');
}

function updateWizardStep() {
  $$('[data-wizard-panel]').forEach((panel, index) => panel.classList.toggle('hidden', index !== wizardStep));
  $$('[data-step-indicator]').forEach((indicator, index) => {
    indicator.classList.toggle('active', index === wizardStep);
    indicator.classList.toggle('complete', index < wizardStep);
  });
  $('#wizard-title').textContent = [
    'Empecemos por el plan',
    '¿A quién invitamos?',
    'Busquemos el mejor día',
    '¿Qué hace falta llevar?'
  ][wizardStep];
  $('#wizard-description').textContent = [
    'Cuéntanos qué vas a organizar.',
    'Añade a las personas con las que quieres compartirlo.',
    'Propón fechas y elige la que mejor te venga.',
    'Deja preparada una lista para organizarse entre todos.'
  ][wizardStep];
  $('#wizard-step-caption').textContent = `Paso ${wizardStep + 1} de 4`;
  $('#wizard-back').classList.toggle('hidden', wizardStep === 0);
  $('#wizard-next').classList.toggle('hidden', wizardStep === 3);
  $('#wizard-finish').classList.toggle('hidden', wizardStep !== 3);
}

function validateWizardStep() {
  if (wizardStep === 0) {
    const name = $('#event-name');
    const location = $('#event-location');
    if (!name.value.trim()) {
      name.focus();
      name.reportValidity();
      return false;
    }
    if (!location.value.trim()) {
      location.focus();
      location.reportValidity();
      return false;
    }
    const capacity = Number($('#event-guests').value);
    if (!Number.isInteger(capacity) || capacity < 2 || capacity > 200) {
      $('#event-guests').focus();
      showToast('El aforo debe estar entre 2 y 200 personas.');
      return false;
    }
  }
  if (wizardStep === 2) {
    if (!wizardDates.length || wizardDates.some(option => !option.date || !option.time)) {
      showToast('Completa la fecha y hora de cada opción.');
      return false;
    }
    if (wizardDates.some(option => option.date < localDateAfter(0))) {
      showToast('Las fechas propuestas deben ser hoy o posteriores.');
      return false;
    }
    const uniqueOptions = new Set(wizardDates.map(option => `${option.date}-${option.time}`));
    if (uniqueOptions.size !== wizardDates.length) {
      showToast('No repitas la misma fecha y hora.');
      return false;
    }
    const uniqueDates = new Set(wizardDates.map(option => option.date));
    if (uniqueDates.size > 1 && !$('#wizard-vote-choice input:checked')) {
      showToast('Elige la fecha que prefieres para registrar tu voto.');
      return false;
    }
  }
  if (wizardStep === 3 && !wizardTasks.some(task => task.name.trim())) {
    showToast('Añade al menos una cosa a la lista para continuar.');
    $('#wizard-task-list input[name="task-name"]').focus();
    return false;
  }
  return true;
}

$('#wizard-next').addEventListener('click', () => {
  if (!validateWizardStep()) return;
  wizardStep = Math.min(3, wizardStep + 1);
  updateWizardStep();
});
$('#wizard-back').addEventListener('click', () => {
  wizardStep = Math.max(0, wizardStep - 1);
  updateWizardStep();
});

function renderWizardInvites() {
  const list = $('#wizard-invite-list');
  list.innerHTML = wizardInvitees.length
    ? wizardInvitees.map((email, index) => `<span class="invite-chip">${escapeHtml(email)}<button type="button" data-remove-invite="${index}" aria-label="Quitar ${escapeHtml(email)}">×</button></span>`).join('')
    : '<span class="empty-hint">Todavía no has añadido a nadie.</span>';
}

function addWizardInvites() {
  const input = $('#invite-emails');
  const entries = input.value.split(/[,;\s]+/).map(email => email.trim()).filter(Boolean);
  if (!entries.length) {
    showToast('Escribe al menos un correo electrónico.');
    input.focus();
    return;
  }
  const invalid = entries.find(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  if (invalid) {
    showToast(`Revisa este correo: ${invalid}`);
    input.focus();
    return;
  }
  entries.forEach(email => {
    if (!wizardInvitees.some(existing => existing.toLowerCase() === email.toLowerCase())) wizardInvitees.push(email);
  });
  input.value = '';
  renderWizardInvites();
  renderWizardTasks();
}

$('#add-wizard-invite').addEventListener('click', addWizardInvites);
$('#invite-emails').addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    addWizardInvites();
  }
});
$('#wizard-invite-list').addEventListener('click', event => {
  const button = event.target.closest('[data-remove-invite]');
  if (!button) return;
  const [removedEmail] = wizardInvitees.splice(Number(button.dataset.removeInvite), 1);
  wizardTasks.forEach(task => {
    if (task.person === removedEmail) task.person = '';
  });
  renderWizardInvites();
  renderWizardTasks();
});

function renderWizardDates() {
  const list = $('#wizard-date-list');
  list.innerHTML = wizardDates.map((option, index) => `
    <div class="wizard-date-row" data-wizard-date-index="${index}">
      <label>Fecha<input type="date" min="${localDateAfter(0)}" value="${escapeHtml(option.date)}" data-date-index="${index}"></label>
      <label>Hora<input type="time" value="${escapeHtml(option.time)}" data-time-index="${index}"></label>
      <button class="remove-wizard-row" type="button" data-remove-date="${index}" aria-label="Quitar fecha">×</button>
    </div>`).join('');
  renderWizardVoteChoices();
}

function renderWizardVoteChoices() {
  const choices = $('#wizard-vote-choice');
  if (!choices) return;
  const uniqueDates = Array.from(new Map(wizardDates.map(option => [option.date, option])).values());
  choices.classList.toggle('hidden', uniqueDates.length < 2);
  const selectedDate = choices.querySelector('input:checked')?.value || (uniqueDates[0] ? `${uniqueDates[0].date}-${uniqueDates[0].time}` : '');
  choices.innerHTML = uniqueDates.length < 2 ? '' : uniqueDates.map(option => {
    const value = `${option.date}-${option.time}`;
    return `<label class="wizard-vote-option"><input type="radio" name="organizer-vote" value="${escapeHtml(value)}" ${value === selectedDate ? 'checked' : ''}><span>${formatDateLong(option.date)} · ${escapeHtml(option.time)}</span></label>`;
  }).join('');
}

$('#wizard-date-list').addEventListener('input', event => {
  const dateIndex = event.target.dataset.dateIndex;
  const timeIndex = event.target.dataset.timeIndex;
  if (dateIndex !== undefined) wizardDates[Number(dateIndex)].date = event.target.value;
  if (timeIndex !== undefined) wizardDates[Number(timeIndex)].time = event.target.value;
  renderWizardVoteChoices();
});
$('#wizard-date-list').addEventListener('click', event => {
  const button = event.target.closest('[data-remove-date]');
  if (!button) return;
  wizardDates.splice(Number(button.dataset.removeDate), 1);
  renderWizardDates();
});
$('#add-wizard-date').addEventListener('click', () => {
  wizardDates.push({ date: localDateAfter(21), time: '14:00' });
  renderWizardDates();
});

function renderWizardTasks() {
  const list = $('#wizard-task-list');
  const inviteOptions = wizardInvitees.map(email => `<option value="${escapeHtml(email)}">${escapeHtml(email)}</option>`).join('');
  const organizerName = authUser?.name || 'Diego Navarro';
  list.innerHTML = wizardTasks.map((task, index) => `
    <div class="wizard-task-row" data-wizard-task-index="${index}">
      <label>Qué hay que llevar<input name="task-name" maxlength="50" value="${escapeHtml(task.name)}" placeholder="Ej. Hielo"></label>
      <label>Cantidad<input name="task-quantity" maxlength="30" value="${escapeHtml(task.quantity)}" placeholder="Ej. 2 bolsas"></label>
      <label>Responsable<select name="task-person"><option value="">Pendiente</option><option value="${escapeHtml(organizerName)}" ${task.person === organizerName ? 'selected' : ''}>${escapeHtml(organizerName)}</option>${inviteOptions.replace(`value="${escapeHtml(task.person)}"`, `value="${escapeHtml(task.person)}" selected`)}</select></label>
      <button class="remove-wizard-row" type="button" data-remove-task="${index}" aria-label="Quitar tarea">×</button>
    </div>`).join('');
}

$('#wizard-task-list').addEventListener('input', event => {
  const row = event.target.closest('[data-wizard-task-index]');
  if (!row) return;
  const task = wizardTasks[Number(row.dataset.wizardTaskIndex)];
  if (event.target.name === 'task-name') task.name = event.target.value;
  if (event.target.name === 'task-quantity') task.quantity = event.target.value;
});
$('#wizard-task-list').addEventListener('change', event => {
  const row = event.target.closest('[data-wizard-task-index]');
  if (row && event.target.name === 'task-person') wizardTasks[Number(row.dataset.wizardTaskIndex)].person = event.target.value;
});
$('#wizard-task-list').addEventListener('click', event => {
  const button = event.target.closest('[data-remove-task]');
  if (!button) return;
  wizardTasks.splice(Number(button.dataset.removeTask), 1);
  renderWizardTasks();
});
$('#add-wizard-task').addEventListener('click', () => {
  wizardTasks.push({ name: '', quantity: '', person: '' });
  renderWizardTasks();
  $('#wizard-task-list .wizard-task-row:last-child input[name="task-name"]').focus();
});

async function completeEventWizard() {
  if (!validateWizardStep()) return;
  const form = new FormData($('#event-form'));
  if (editingEventId) {
    const selectedOption = wizardDates[0];
    if (!selectedOption || !selectedOption.date || !selectedOption.time) {
      showToast('Completa el día y la hora del evento.');
      return;
    }
    const nextEvent = {
      ...currentEvent,
      name: String(form.get('name') || '').trim(),
      type: String(form.get('type') || 'Evento'),
      date: selectedOption.date,
      time: selectedOption.time,
      location: String(form.get('location') || '').trim(),
      description: String(form.get('description') || '').trim(),
      capacity: Number(form.get('guests')) || 20,
      allowGuests: form.get('allowGuests') === 'on',
      allowGuestSharing: form.get('allowGuestSharing') === 'on',
      imageIndex: wizardImageIndex < 0 ? 0 : wizardImageIndex,
      imageData: wizardEventImageData
    };
    const finishButton = $('#wizard-finish');
    finishButton.disabled = true;
    try {
      if (currentEvent.inviteToken) {
        const invitation = await requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/event`, {
          method: 'PATCH',
          headers: { 'X-Organizer-Token': currentEvent.ownerToken || '' },
          body: JSON.stringify({ event: nextEvent })
        });
        currentEvent = { ...currentEvent, ...invitation.event };
        eventNotifications = invitation.notifications || eventNotifications;
      } else {
        currentEvent = nextEvent;
      }
      eventTemplates = eventTemplates.map(event => event.id === editingEventId ? currentEvent : event);
      tasks = wizardTasks.filter(task => task.name && task.name.trim()).map(task => ({ ...task, name: task.name.trim(), quantity: (task.quantity || '').trim() }));
      dateOptions = [{ date: currentEvent.date, time: currentEvent.time, votes: 1 }];
      selectedDate = currentEvent.date;
      saveCurrentEventData();
      renderAll();
      persistAppState();
      $('#event-modal').close();
      showToast('Evento actualizado. El grupo verá el aviso al sincronizar.');
    } catch (error) {
      console.error('Unable to update event.', error);
      showToast(error.message);
    } finally {
      finishButton.disabled = false;
      editingEventId = null;
      $('#wizard-finish').innerHTML = 'Crear evento <span>✓</span>';
    }
    return;
  }
  const uniqueWizardDates = Array.from(new Map(wizardDates.map(option => [option.date, option])).values());
  const chosenVote = $('#wizard-vote-choice input:checked')?.value || (uniqueWizardDates.length === 1 ? `${uniqueWizardDates[0].date}-${uniqueWizardDates[0].time}` : '');
  const selectedOption = wizardDates.find(option => `${option.date}-${option.time}` === chosenVote) || (uniqueWizardDates.length === 1 ? uniqueWizardDates[0] : null);
  if (!selectedOption) {
    showToast('Selecciona una de las fechas propuestas.');
    return;
  }
  const capacity = Number(form.get('guests')) || 20;
  if (wizardInvitees.length + 1 > capacity) {
    wizardStep = 0;
    updateWizardStep();
    showToast(`El aforo de ${capacity} personas no alcanza para el grupo invitado.`);
    return;
  }
  const name = String(form.get('name') || '').trim();
  const type = String(form.get('type') || 'Evento');
  const description = String(form.get('description') || '').trim();
  const location = String(form.get('location') || '').trim();
  const organizerName = authUser?.name || 'Diego Navarro';
  const organizer = { name: organizerName, initial: initials(organizerName), role: 'Organizador', status: 'Confirmado', adults: 1, children: 0, color: '#e9c3aa' };
  const invitees = wizardInvitees.map((email, index) => {
    const localName = email.split('@')[0].replace(/[._-]+/g, ' ').trim();
    const inviteeName = localName.replace(/\b\w/g, character => character.toUpperCase()) || email;
    return {
      name: inviteeName,
      email,
      initial: initials(inviteeName),
      role: 'Invitación enviada',
      status: 'Pendiente',
      adults: 1,
      children: 0,
      color: colors[index % colors.length]
    };
  });
  const newEvent = {
    id: `event-${Date.now()}`,
    name,
    type,
    date: selectedOption.date,
    time: selectedOption.time,
    location,
    description: description || `Un plan de ${type.toLowerCase()} para compartir.`,
    badge: 'Nuevo evento',
    capacity,
    allowGuests: form.get('allowGuests') === 'on',
    allowGuestSharing: form.get('allowGuestSharing') === 'on',
    dateVotingClosed: uniqueWizardDates.length < 2,
    imageIndex: wizardImageIndex < 0 ? 0 : wizardImageIndex,
    imageData: wizardEventImageData,
    invitees: wizardInvitees.slice()
  };
  saveCurrentEventData();
  if (eventTemplates.some(event => event.id === 'empty-workspace')) {
    eventTemplates = eventTemplates.filter(event => event.id !== 'empty-workspace');
    delete eventStates['empty-workspace'];
  }
  eventTemplates.unshift(newEvent);
  currentEvent = newEvent;
  attendees = [organizer, ...invitees];
  tasks = wizardTasks.filter(task => task.name.trim()).map(task => ({
    name: task.name.trim(),
    quantity: task.quantity.trim(),
    person: task.person && task.person !== organizerName
      ? invitees.find(person => person.email === task.person)?.name || ''
      : task.person,
    done: false
  }));
  expenses = [];
  dateOptions = wizardDates.map(option => ({
    date: option.date,
    time: option.time,
    votes: `${option.date}-${option.time}` === chosenVote ? 1 : 0
  }));
  selectedDate = selectedOption.date;
  currentVote = selectedOption.date;
  $('#add-vote-button').textContent = 'Votado ✓';
  renderAll();
  const saved = persistAppState();
  const finishButton = $('#wizard-finish');
  finishButton.disabled = true;
  let remoteSaved = false;
  try {
    if (authUser) {
      await ensureRemoteInvitation();
      remoteSaved = true;
    }
  } catch (error) {
    console.error('Unable to save the new event remotely.', error);
    showToast(`Guardado en este dispositivo. ${error.message}`);
  } finally {
    finishButton.disabled = false;
  }
  $('#event-modal').close();
  setTab('overview');
  if (saved && remoteSaved) showToast(`¡Listo! ${name} ya está guardado en tu cuenta.`);
  else if (saved && !authUser) showToast(`¡Listo! ${name} está guardado localmente.`);
}

$('#wizard-finish').addEventListener('click', completeEventWizard);
$('#event-form').addEventListener('submit', event => event.preventDefault());

$('#task-form').addEventListener('submit', event => {
  event.preventDefault();
  const formElement = event.currentTarget;
  const form = new FormData(event.currentTarget);
  const person = form.get('person');
  const taskData = { name: form.get('name').trim(), quantity: form.get('quantity').trim(), person, done: false, purchased: false };
  const attendeeToken = joinedInvitationTokens[currentEvent.inviteToken];
  const accountAttendeeAccess = Boolean(authUser && currentViewerAttendeeId);
  if (!currentEvent.ownerToken && (attendeeToken || accountAttendeeAccess)) {
    const headers = attendeeToken ? { 'X-Attendee-Token': attendeeToken } : {};
    requestApi(`/api/invitations/${encodeURIComponent(currentEvent.inviteToken)}/tasks/proposals`, { method: 'POST', headers, body: JSON.stringify(taskData) })
      .then(invitation => { tasks = invitation.tasks; eventNotifications = invitation.notifications || eventNotifications; renderAll(); persistAppState(); formElement.reset(); $('#task-modal').close(); showToast('Propuesta enviada al organizador.'); })
      .catch(error => showToast(error.message));
    return;
  }
  tasks.push(taskData);
  renderTasks();
  const saved = persistAppState();
  event.currentTarget.reset();
  $('#task-modal').close();
  if (saved) showToast(person ? '¡Añadido! Ya tiene responsable.' : 'Añadido a la lista. Queda pendiente de asignar.');
  syncRemoteEventState();
});

let expenseSubmitting = false;
$('#expense-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (expenseSubmitting) return;
  const formElement = event.currentTarget;
  const form = new FormData(formElement);
  const amount = Number(form.get('amount'));
  const payer = attendees.find(person => person.id === $('#expense-person').value);
  if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.00001) {
    showToast('Introduce un importe positivo con un máximo de dos decimales.');
    return;
  }
  if (!payer || !['Confirmado', 'Confirmada'].includes(payer.status)
      || (currentEvent.inviteToken && !currentEvent.ownerToken && payer.id !== currentViewerAttendeeId)) {
    showToast('Selecciona un pagador confirmado válido.');
    return;
  }
  const purchaseTaskId = pendingPurchaseTaskId;
  const eventId = currentEvent.id;
  const token = currentEvent.inviteToken;
  const headers = communityHeaders();
  const ticket = { name: String(form.get('name') || '').trim(), amount: Math.round(amount * 100) / 100,
    person: payer.name, personId: payer.id, date: new Date().toISOString().slice(0, 10) };
  if (!ticket.name) return;
  expenseSubmitting = true;
  const submit = formElement.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    if (token) {
      const result = await requestApi(`/api/invitations/${encodeURIComponent(token)}/expenses`, {
        method: 'POST', headers, body: JSON.stringify(ticket)
      });
      if (currentEvent.id !== eventId) return;
      expenses = result.expenses;
      eventNotifications = result.notifications || eventNotifications;
    } else {
      expenses.unshift(ticket);
    }
    saveCurrentEventData();
    const savedLocally = persistAppState();
    formElement.reset();
    pendingPurchaseTaskId = '';
    $('#expense-modal').close();
    renderAll();
    if (token || savedLocally) showToast(token ? 'Ticket guardado y gastos actualizados.' : 'Ticket guardado en este dispositivo.');
    if (purchaseTaskId) {
      try {
        if (token) {
          const result = await requestApi(`/api/invitations/${encodeURIComponent(token)}/tasks/${encodeURIComponent(purchaseTaskId)}`, {
            method: 'PATCH', headers, body: JSON.stringify({ action: 'purchase' })
          });
          if (currentEvent.id !== eventId) return;
          tasks = result.tasks;
          eventNotifications = result.notifications || eventNotifications;
        } else {
          const task = tasks.find(item => item.id === purchaseTaskId);
          if (task) { task.purchased = true; task.done = true; }
        }
        saveCurrentEventData();
        persistAppState();
        renderAll();
      } catch (error) { showToast(`Ticket guardado; no se pudo marcar la compra: ${error.message}`); }
    }
  } catch (error) {
    showToast(error.message);
  } finally {
    expenseSubmitting = false;
    submit.disabled = false;
  }
});

$('#expense-modal').addEventListener('close', () => {
  pendingPurchaseTaskId = '';
});

$('#copy-invite-button').addEventListener('click', async () => {
  const inviteUrl = $('#invite-link').textContent;
  if (!/^https?:\/\//.test(inviteUrl)) {
    showToast('El enlace de invitación todavía no está disponible.');
    return;
  }
  try {
    await navigator.clipboard.writeText(inviteUrl);
    showToast('Enlace copiado. ¡Compártelo con el grupo!');
  } catch {
    const field = document.createElement('textarea');
    field.value = inviteUrl;
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    showToast(copied ? 'Enlace copiado. ¡Compártelo con el grupo!' : 'No se pudo copiar el enlace; selecciónalo y cópialo manualmente.');
  }
});

$('#whatsapp-share-link').addEventListener('click', event => {
  const inviteLink = $('#whatsapp-share-link').getAttribute('href');
  if (!inviteLink || inviteLink === '#') {
    event.preventDefault();
    showToast('Espera a que se genere el enlace de invitación.');
  }
});

$('#native-share-button').addEventListener('click', async event => {
  const inviteUrl = $('#invite-link').textContent;
  const shareData = {
    title: currentEvent.name,
    text: `¡Te apuntas a ${currentEvent.name}?`,
    url: inviteUrl
  };
  if (navigator.share) {
    try {
      await navigator.share(shareData);
    } catch (error) {
      if (error.name !== 'AbortError') showToast('No se pudo abrir el menú para compartir.');
    }
  } else {
    $('#invite-modal').close();
    $('#copy-invite-button').click();
  }
});

async function loadInvitationFromLink() {
  const routeMatch = window.location.pathname.match(/^\/join\/([A-Za-z0-9_-]{32})\/?$/);
  if (!routeMatch) return;

  activeInviteToken = routeMatch[1];
  const requestedTab = new URLSearchParams(window.location.search).get('tab');
  pendingDeepLinkTab = ['overview', 'attendees', 'tasks', 'expenses', 'chat', 'photos'].includes(requestedTab) ? requestedTab : '';
  joinAlreadyHandledToken = '';
  $('#join-feedback').textContent = 'Cargando los detalles del evento…';
  openDialog('#join-modal');
  try {
    const invitation = await requestApi(`/api/invitations/${encodeURIComponent(activeInviteToken)}`, {
      headers: joinedInvitationTokens[activeInviteToken] ? { 'X-Attendee-Token': joinedInvitationTokens[activeInviteToken] } : {}
    });
    const remoteEvent = {
      ...invitation.event,
      inviteToken: activeInviteToken,
      inviteUrl: `${window.location.origin}/join/${activeInviteToken}`
    };
    const existingState = eventStates[remoteEvent.id];
    eventTemplates = [remoteEvent, ...eventTemplates.filter(event => event.id !== remoteEvent.id && event.id !== 'empty-workspace')];
    eventStates[remoteEvent.id] = {
      attendees: cloneData(invitation.attendees),
      tasks: cloneData(invitation.tasks),
      expenses: cloneData(invitation.expenses || []),
      dateOptions: cloneData(invitation.dateOptions),
      selectedDate: existingState ? existingState.selectedDate : (remoteEvent.dateVotingClosed ? remoteEvent.date : ''),
      currentVote: existingState ? existingState.currentVote : '',
      notifications: cloneData(invitation.notifications || [])
    };
    currentEvent = remoteEvent;
    currentViewerAttendeeId = invitation.viewerAttendeeId || '';
    currentEvent.viewerAttendeeId = currentViewerAttendeeId;
    communityLoadedToken = '';
    communityLoadedViewerKey = '';
    restoreEventData(remoteEvent.id);
    renderAll();
    persistAppState();
    $('#join-event-name').textContent = remoteEvent.name;
    $('#join-event-details').textContent = `${formatDateLong(remoteEvent.date)} · ${remoteEvent.time || '14:00'} · ${remoteEvent.location}`;
    updateJoinAuthenticationUi();
    maybeSkipJoinConfirmation();
    $('#join-feedback').textContent = '';
    markBootstrapReady('invitation');
  } catch (error) {
    console.error('Unable to load the event invitation.', error);
    $('#join-event-name').textContent = 'Invitación no disponible';
    $('#join-event-details').textContent = 'El enlace puede haber caducado o no estar publicado correctamente.';
    $('#join-feedback').textContent = error.message;
    $('#join-submit').disabled = true;
    markBootstrapReady('invitation');
  }
}

$('#join-form').addEventListener('submit', async event => {
  event.preventDefault();
  const name = $('#join-name').value.trim();
  if (!name || !activeInviteToken) {
    $('#join-feedback').textContent = 'Escribe tu nombre para confirmar que te unes.';
    return;
  }
  const submitButton = $('#join-submit');
  const additionalAdults = Math.max(0, Number($('#join-adults').value) || 0);
  const children = Math.max(0, Number($('#join-children').value) || 0);
  submitButton.disabled = true;
  $('#join-feedback').textContent = 'Guardando tu confirmación…';
  try {
    if (editingOwnAttendance && editingAttendeeId && (currentEvent.ownerToken || joinedInvitationTokens[activeInviteToken] || authUser)) {
      const editedPerson = attendees.find(person => person.id === editingAttendeeId);
      const editedStatus = currentEvent.ownerToken
        ? ($('#join-status').value || editedPerson?.status || 'Confirmado')
        : (editedPerson?.status || 'Confirmado');
      const headers = currentEvent.ownerToken
        ? { 'X-Organizer-Token': currentEvent.ownerToken }
        : (joinedInvitationTokens[activeInviteToken] ? { 'X-Attendee-Token': joinedInvitationTokens[activeInviteToken] } : {});
      const updated = await requestApi(`/api/invitations/${encodeURIComponent(activeInviteToken)}/attendees/${encodeURIComponent(editingAttendeeId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ status: editedStatus, adults: 1 + additionalAdults, children })
      });
      attendees = updated.attendees;
      eventNotifications = updated.notifications || eventNotifications;
      editingOwnAttendance = false;
      editingAttendeeId = '';
      $('#join-submit').innerHTML = 'Sí, me uno <span>✓</span>';
      $('#join-modal').close();
      renderAll();
      persistAppState();
      showToast(currentEvent.ownerToken ? 'Asistencia actualizada.' : 'Tu asistencia se ha actualizado.');
      return;
    }
    const result = await requestApi(`/api/invitations/${encodeURIComponent(activeInviteToken)}/join`, {
      method: 'POST',
      body: JSON.stringify({ name, adults: additionalAdults, children })
    });
    attendees = result.attendees;
    if (result.attendeeToken) joinedInvitationTokens[activeInviteToken] = result.attendeeToken;
    currentViewerAttendeeId = result.viewerAttendeeId || '';
    const joinedRemote = await requestApi(`/api/invitations/${encodeURIComponent(activeInviteToken)}`, { headers: { 'X-Attendee-Token': joinedInvitationTokens[activeInviteToken] } });
    tasks = joinedRemote.tasks || tasks;
    dateOptions = joinedRemote.dateOptions || dateOptions;
    expenses = joinedRemote.expenses || expenses;
    eventNotifications = joinedRemote.notifications || eventNotifications;
    currentViewerAttendeeId = joinedRemote.viewerAttendeeId || '';
    currentEvent.viewerAttendeeId = currentViewerAttendeeId;
    communityLoadedToken = '';
    communityLoadedViewerKey = '';
    joinedInvitationNames[activeInviteToken] = name;
    saveCurrentEventData();
    renderAll();
    persistAppState();
    $('#join-modal').close();
    setTab(pendingDeepLinkTab || 'overview');
    pendingDeepLinkTab = '';
    showToast(`¡Listo, ${name}! Ya apareces en la lista de asistentes.`);
  } catch (error) {
    console.error('Unable to add the invited guest.', error);
    $('#join-feedback').textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

function renderAll() {
  renderEventGallery();
  renderCurrentEvent();
  renderDateOptions();
  renderAttendees();
  renderTasks();
  renderExpenses();
  renderCommunity();
  renderNotifications();
}

document.body.classList.add('app-loading');
document.addEventListener('pointerdown', primeNotificationAudio, { once: true });
registerProgressiveApp();
loadPersistedData();
renderAll();
bootstrapAuth();
loadInvitationFromLink();
const remoteRefreshIntervalMs = 5000;
const refreshVisibleRemoteData = () => {
  if (document.hidden) return;
  if (currentEvent.inviteToken) refreshRemoteAttendees();
  if (['chat', 'photos'].includes(currentTab)) loadCommunity(true);
};
window.setInterval(refreshVisibleRemoteData, remoteRefreshIntervalMs);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshVisibleRemoteData();
});
