const publicKeyUrl = './api/public-key';
const subscribeUrl = './api/subscribe';
const responseUrl = './api/response';
const tokenInput = document.querySelector('#clientToken');
const saveTokenButton = document.querySelector('#saveToken');
const enablePushButton = document.querySelector('#enablePush');
const pushStatus = document.querySelector('#pushStatus');
const installHint = document.querySelector('#installHint');
const replyPanel = document.querySelector('#replyPanel');
const replyContext = document.querySelector('#replyContext');
const replyMessage = document.querySelector('#replyMessage');
const sendReplyButton = document.querySelector('#sendReply');
const replyStatus = document.querySelector('#replyStatus');
const params = new URLSearchParams(window.location.search);

const registrationPromise = 'serviceWorker' in navigator
  ? navigator.serviceWorker.register('./sw.js')
  : Promise.reject(new Error('Service workers are not available in this browser.'));

tokenInput.value = localStorage.getItem('pwa-push-bridge-client-token') || '';

function setStatus(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle('error', isError);
}

function isIosLike() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true;
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function clientToken() {
  return localStorage.getItem('pwa-push-bridge-client-token') || '';
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(clientToken() ? { Authorization: `Bearer ${clientToken()}` } : {}),
      ...(options.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

async function enablePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    throw new Error('This browser does not expose Web Push here.');
  }
  if (!('Notification' in window)) {
    throw new Error('This browser does not expose notification permission here.');
  }
  if (isIosLike() && !isStandalone()) {
    throw new Error('On iOS, add this site to Home Screen, then open the installed icon before enabling push.');
  }
  if (!clientToken()) {
    throw new Error('Save the client token first.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error(`Notification permission is ${permission}.`);

  await registrationPromise;
  const registration = await navigator.serviceWorker.ready;
  const keyData = await fetchJson(publicKeyUrl, { cache: 'no-store' });
  const subscription = await registration.pushManager.getSubscription()
    || await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(keyData.public_key)
    });
  const result = await fetchJson(subscribeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(subscription)
  });
  setStatus(pushStatus, `Push enabled. Subscription ${result.subscription_id}.`);
}

saveTokenButton.addEventListener('click', () => {
  localStorage.setItem('pwa-push-bridge-client-token', tokenInput.value.trim());
  setStatus(pushStatus, 'Client token saved locally on this device.');
});

enablePushButton.addEventListener('click', async () => {
  enablePushButton.disabled = true;
  try {
    await enablePush();
  } catch (error) {
    setStatus(pushStatus, error.message, true);
  } finally {
    enablePushButton.disabled = false;
  }
});

if (isIosLike() && !isStandalone()) {
  installHint.textContent = 'iOS note: open Share, choose Add to Home Screen, then launch the installed icon before enabling push.';
}

if (params.has('reply')) {
  replyPanel.hidden = false;
  replyContext.textContent = `Replying to notification ${params.get('reply') || 'unknown'}.`;
}

sendReplyButton.addEventListener('click', async () => {
  sendReplyButton.disabled = true;
  try {
    const result = await fetchJson(responseUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        notification_id: params.get('reply') || '',
        message: replyMessage.value
      })
    });
    setStatus(replyStatus, `Reply queued: ${result.response.id}`);
  } catch (error) {
    setStatus(replyStatus, error.message, true);
  } finally {
    sendReplyButton.disabled = false;
  }
});
