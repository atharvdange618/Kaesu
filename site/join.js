const code = /^\/join\/([A-Za-z0-9_-]{8,128})\/?$/.exec(window.location.pathname)?.[1];

if (code) {
  document.getElementById('open-app').href = `kaesu://join/${code}`;
  document.getElementById('invite-code').textContent = code;
  document.getElementById('invite-details').hidden = false;
} else {
  document.getElementById('invalid-invite').hidden = false;
}
