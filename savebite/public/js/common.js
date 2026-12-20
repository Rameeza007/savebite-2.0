// Shared helpers: login session, API calls, small DOM helper, navigation bar, toast messages.
const Session = {
  get token() { return localStorage.getItem('savebite_token'); },
  get user() {
    try { return JSON.parse(localStorage.getItem('savebite_user') || 'null'); } catch (e) { return null; }
  },
  save(token, user) {
    localStorage.setItem('savebite_token', token);
    localStorage.setItem('savebite_user', JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem('savebite_token');
    localStorage.removeItem('savebite_user');
  },
};

async function api(path, { method = 'GET', body, auth = true } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && Session.token) headers.Authorization = 'Bearer ' + Session.token;
  let res;
  try {
    res = await fetch('/api' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw new Error('Cannot reach the server. Check your connection and try again.');
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* no JSON body */ }
  if (!res.ok) {
    if (res.status === 401 && auth) {
      Session.clear();
      if (!location.pathname.endsWith('auth.html')) location.href = 'auth.html';
    }
    throw new Error((data && data.error) || 'Request failed (' + res.status + ').');
  }
  return data;
}

// el('div', { class: 'x', onclick: fn }, 'text', childNode) builds elements without innerHTML (safe against XSS).
function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else node.setAttribute(key, value);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

let toastTimer = null;
function toast(message, bad = false) {
  let box = document.getElementById('toast');
  if (!box) {
    box = el('div', { id: 'toast', role: 'status', 'aria-live': 'polite', hidden: true });
    document.body.append(box);
  }
  box.textContent = message;
  box.className = bad ? 'bad' : '';
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 3500);
}

function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function logout() {
  Session.clear();
  location.href = 'index.html';
}

function renderNav() {
  const header = document.querySelector('.site-header');
  const nav = document.getElementById('nav');
  if (!nav) return;

  const isHome = location.pathname.endsWith('index.html') || location.pathname === '/';
  const isDash = location.pathname.endsWith('dashboard.html');

  const links = [
    el('a', { href: 'index.html', class: isHome ? 'nav-link active' : 'nav-link' }, 'Home'),
    el('a', { href: 'index.html#how', class: 'nav-link' }, 'How It Works'),
  ];

  if (Session.user) {
    const outBtn = el('button', { class: 'btn-logout', type: 'button', onclick: logout });
    outBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg><span>Log out</span>';
    links.push(el('a', { href: 'dashboard.html', class: isDash ? 'nav-link active' : 'nav-link' }, 'Dashboard'), outBtn);
  } else {
    links.push(
      el('a', { href: 'auth.html', class: 'btn-nav-ghost' }, 'Login'),
      el('a', { href: 'auth.html#register-donor', class: 'btn-nav-accent' }, 'Register')
    );
  }

  nav.replaceChildren(...links);

  if (header && !header.querySelector('.nav-toggle')) {
    const toggle = el('button', {
      type: 'button',
      class: 'nav-toggle',
      'aria-label': 'Toggle menu',
      'aria-expanded': 'false',
      onclick: () => {
        const open = nav.classList.toggle('open');
        toggle.setAttribute('aria-expanded', String(open));
      },
    });
    toggle.innerHTML = '<span></span><span></span><span></span>';
    header.querySelector('.container').insertBefore(toggle, nav);
  }

  nav.querySelectorAll('a, button').forEach((item) => {
    item.addEventListener('click', () => {
      nav.classList.remove('open');
      const t = header && header.querySelector('.nav-toggle');
      if (t) t.setAttribute('aria-expanded', 'false');
    });
  });
}
document.addEventListener('DOMContentLoaded', renderNav);
