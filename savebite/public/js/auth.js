// Login and registration with Donor / Receiver role tabs.
(function () {
  if (Session.token) {
    location.href = 'dashboard.html';
    return;
  }

  let mode = 'login';
  let role = 'donor';

  const tabLogin = document.getElementById('tab-login');
  const tabReg = document.getElementById('tab-register');
  const roleDonor = document.getElementById('role-donor');
  const roleRecv = document.getElementById('role-receiver');
  const nameField = document.getElementById('name-field');
  const nameInput = document.getElementById('a-name');
  const submitBtn = document.getElementById('auth-submit');
  const errBox = document.getElementById('auth-error');
  const form = document.getElementById('auth-form');

  function showError(msg) {
    errBox.textContent = msg;
    errBox.style.display = msg ? 'block' : 'none';
  }

  function syncUI() {
    tabLogin.classList.toggle('active', mode === 'login');
    tabReg.classList.toggle('active', mode === 'register');
    roleDonor.classList.toggle('active', role === 'donor');
    roleRecv.classList.toggle('active', role === 'receiver');
    nameField.style.display = mode === 'register' ? 'block' : 'none';
    nameInput.required = mode === 'register';
    const roleLabel = role === 'donor' ? 'Donor' : 'Receiver';
    submitBtn.textContent = (mode === 'login' ? 'Log in as ' : 'Create ') + roleLabel + (mode === 'register' ? ' account' : '');
    showError('');
  }

  tabLogin.addEventListener('click', () => { mode = 'login'; syncUI(); });
  tabReg.addEventListener('click', () => { mode = 'register'; syncUI(); });
  roleDonor.addEventListener('click', () => { role = 'donor'; syncUI(); });
  roleRecv.addEventListener('click', () => { role = 'receiver'; syncUI(); });

  const hash = location.hash;
  if (hash === '#register-donor') { mode = 'register'; role = 'donor'; }
  else if (hash === '#register-receiver') { mode = 'register'; role = 'receiver'; }
  syncUI();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError('');
    const prevText = submitBtn.textContent;
    submitBtn.disabled = true;
    submitBtn.textContent = mode === 'login' ? 'Logging in...' : 'Creating account...';
    try {
      const email = document.getElementById('a-email').value.trim();
      const password = document.getElementById('a-password').value;

      if (mode === 'register') {
        const data = await api('/register', {
          method: 'POST',
          auth: false,
          body: { name: nameInput.value.trim(), email, password, role },
        });
        Session.save(data.token, data.user);
        location.href = 'dashboard.html';
      } else {
        const data = await api('/login', {
          method: 'POST',
          auth: false,
          body: { email, password },
        });
        if (data.user.role !== role) {
          const actual = data.user.role === 'receiver' ? 'Receiver' : 'Donor';
          showError(`This account is a ${actual} account. Switch tabs to log in.`);
          return;
        }
        Session.save(data.token, data.user);
        location.href = 'dashboard.html';
      }
    } catch (err) {
      showError(err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = prevText;
    }
  });
})();
