// Dashboard for donors (list food, answer requests) and receivers (browse food, request pickup).
(function () {
  const user = Session.user;
  if (!user || !Session.token) { location.replace('auth.html'); return; }

  const app = document.getElementById('app');
  const STATUS_LABEL = { available: 'Available', requested: 'Requested', accepted: 'Accepted', picked_up: 'Picked up' };
  let foods = [];

  // ---------- small building blocks ----------
  const pill = (status) => el('span', { class: 'pill ' + status }, STATUS_LABEL[status] || status);
  const meta = (label, value) => el('p', { class: 'meta' }, el('strong', {}, label + ': '), value);
  const btn = (text, onclick, cls = 'outline') => el('button', { type: 'button', class: 'btn small ' + cls, onclick }, text);
  const emptyNote = (text) => el('p', { class: 'empty' }, text);

  const BULK_THRESHOLD_KG = 5;
  const UNITS = [
    { value: 'kg', label: 'kg' },
    { value: 'g', label: 'g' },
    { value: 'litres', label: 'litres' },
    { value: 'servings', label: 'servings/meals' },
    { value: 'packets', label: 'packets/boxes' },
    { value: 'pieces', label: 'pieces' },
  ];
  const CATEGORIES = ['cooked meal', 'bakery', 'fruits and vegetables', 'packaged', 'dairy', 'grains and pulses', 'other'];
  const DIETARY = ['veg', 'non-veg', 'vegan'];
  const PACKAGING = ['sealed', 'covered containers', 'loose'];
  const ALLERGENS = ['nuts', 'dairy', 'gluten', 'eggs', 'soy', 'none known'];

  function isUseSoon(f) {
    const t = f.best_before || f.expires_at;
    if (!t) return false;
    const diff = Date.parse(t) - Date.now();
    return diff > 0 && diff <= 3 * 3600 * 1000;
  }

  function formatQty(f) {
    const v = f.quantity_value != null ? f.quantity_value : f.quantity_kg;
    const u = f.quantity_unit || 'kg';
    return v + ' ' + u;
  }

  function foodCard(f, extra, actions) {
    const imgSrc = f.photo_url ? f.photo_url : null;
    const badges = el('div', { class: 'badges' },
      pill(f.status),
      f.is_bulk ? el('span', { class: 'pill bulk' }, 'Bulk donation') : null,
      isUseSoon(f) ? el('span', { class: 'pill soon' }, 'Use soon') : null,
      f.category ? el('span', { class: 'pill cat' }, f.category) : null,
      f.dietary ? el('span', { class: 'pill cat' }, f.dietary) : null
    );
    const descRow = imgSrc
      ? el('div', { class: 'desc-row' },
          el('img', { class: 'card-thumb', src: imgSrc, alt: f.title, loading: 'lazy' }),
          f.description ? el('p', { class: 'desc' }, f.description) : null
        )
      : (f.description ? el('p', { class: 'desc' }, f.description) : null);

    return el('article', { class: 'card' },
      el('div', { class: 'card-body' },
        el('div', { class: 'row' }, el('h3', {}, f.title)),
        badges,
        descRow,
        meta('Quantity', formatQty(f)),
        meta('Pickup location', f.location),
        meta('Pickup time', formatWhen(f.pickup_time)),
        f.prepared_at ? meta('Prepared/packed', formatWhen(f.prepared_at)) : null,
        f.best_before ? meta('Best before', formatWhen(f.best_before)) : null,
        f.expires_at ? meta('Expires at', formatWhen(f.expires_at)) : null,
        f.storage_notes ? meta('Storage', f.storage_notes) : null,
        f.packaging ? meta('Packaging', f.packaging) : null,
        f.allergens && f.allergens.length ? meta('Allergens', f.allergens.join(', ')) : null,
        extra,
        el('div', { class: 'actions' }, actions)
      )
    );
  }

  async function act(successText, fn) {
    try {
      await fn();
      toast(successText);
      await load();
    } catch (err) {
      toast(err.message, true);
    }
  }

  function localInputValue(date) {
    const pad = (n) => String(n).padStart(2, '0');
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + 'T' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  // ---------- sensor readings dialog ----------
  const readingsDlg = el('dialog', { 'aria-labelledby': 'readings-title' });
  document.body.append(readingsDlg);
  let readingsTimer = null;
  readingsDlg.addEventListener('close', () => { clearInterval(readingsTimer); readingsTimer = null; });

  function readingBox(value, label) {
    return el('div', { class: 'reading' }, el('div', { class: 'value' }, value), el('div', { class: 'label' }, label));
  }

  async function openReadings(food) {
    const body = el('div', { class: 'dialog-body' });
    readingsDlg.replaceChildren(body);

    const draw = async () => {
      let readings = [];
      try {
        readings = (await api('/sensor-data/' + food.id + '?limit=10')).readings;
      } catch (err) {
        body.replaceChildren(el('div', { class: 'error' }, err.message));
        return;
      }
      const latest = readings[0];
      const online = latest && (Date.now() - Date.parse(latest.recorded_at)) < 30000;
      const spark = readings.length > 1 ? (() => {
        const vals = readings.slice().reverse().map((r) => Number(r.air_quality));
        const min = Math.min(...vals);
        const max = Math.max(...vals);
        const span = max - min || 1;
        const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 220},${36 - ((v - min) / span) * 28}`).join(' ');
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 220 40');
        svg.setAttribute('width', '220');
        svg.setAttribute('height', '40');
        svg.style.display = 'block';
        svg.style.margin = '8px 0';
        svg.innerHTML = `<polyline fill="none" stroke="#1f7a4c" stroke-width="2.5" points="${pts}"/>`;
        return svg;
      })() : null;

      body.replaceChildren(
        el('h2', { id: 'readings-title' }, 'Sensor readings: ' + food.title),
        latest
          ? el('div', {},
              el('div', { class: 'badges', style: 'margin-bottom:8px;' },
                el('span', { class: 'pill ' + (online ? 'available' : 'picked_up') }, online ? 'Device online' : 'Device offline')
              ),
              el('div', { class: 'readings-latest' },
                readingBox(String(Math.round(latest.air_quality)), 'Air quality (experimental)'),
                latest.temperature != null ? readingBox(Number(latest.temperature).toFixed(1) + ' \u00b0C', 'Air temperature around the food') : null,
                latest.humidity != null ? readingBox(Math.round(latest.humidity) + ' %', 'Humidity') : null),
              spark,
              el('p', { class: 'hint' }, 'Last updated ' + formatWhen(latest.recorded_at) + ' from device ' + latest.device_id + '. Refreshes every 5s.'))
          : emptyNote('No sensor readings yet. Readings appear here when a SaveBite sensor box is attached to this food.'),
        readings.length > 1 ? historyTable(readings) : null,
        el('p', { class: 'disclaimer' }, 'These readings describe the air around the food, measured by a DHT11 (temperature and humidity) and an MQ-135 (experimental air-quality) sensor. They are indicative only and do not show whether the food is safe to eat.'),
        el('div', { class: 'dialog-actions' }, btn('Close', () => readingsDlg.close()))
      );
    };

    await draw();
    readingsDlg.showModal();
    readingsTimer = setInterval(draw, 5000);
  }

  function historyTable(readings) {
    const rows = readings.map((r) => el('tr', {},
      el('td', {}, formatWhen(r.recorded_at)),
      el('td', {}, Number(r.temperature).toFixed(1)),
      el('td', {}, String(Math.round(r.humidity))),
      el('td', {}, String(Math.round(r.air_quality)))));
    return el('div', { class: 'table-scroll' },
      el('table', { class: 'history' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Time'), el('th', {}, '\u00b0C'), el('th', {}, 'Humidity %'), el('th', {}, 'Air value'))),
        el('tbody', {}, rows)));
  }

  const readingsButton = (f) => btn('Sensor readings', () => openReadings(f));

  // ---------- page skeleton (built once so typed text is never wiped by refreshes) ----------
  const firstName = user.name.split(' ')[0];
  app.replaceChildren(
    el('div', { class: 'dash-head' },
      el('h1', {}, 'Hello, ' + firstName),
      el('span', { class: 'role-tag' }, user.role === 'donor' ? 'Donor' : 'Receiver'))
  );

  const lists = {};

  if (user.role === 'donor') {
    const qtyInput = el('input', { type: 'number', id: 'f-qty', min: '0.1', max: '100000', step: '0.1', required: true });
    const unitSelect = el('select', { id: 'f-unit' }, ...UNITS.map((u) => el('option', { value: u.value }, u.label)));
    const bulkWrap = el('div', { class: 'field wide', id: 'f-bulk-wrap', style: 'display:none' },
      el('label', { class: 'check-item' },
        el('input', { type: 'checkbox', id: 'f-bulk-transport' }),
        'Pickup help or a vehicle is needed for this bulk donation'
      )
    );

    function updateBulkVisibility() {
      const val = Number(qtyInput.value);
      const unit = unitSelect.value;
      const kg = unit === 'kg' || unit === 'litres' ? val : (unit === 'g' ? val / 1000 : 0);
      bulkWrap.style.display = Number.isFinite(kg) && kg >= BULK_THRESHOLD_KG ? 'block' : 'none';
    }
    qtyInput.addEventListener('input', updateBulkVisibility);
    unitSelect.addEventListener('change', updateBulkVisibility);

    const chips = el('div', { class: 'chips' },
      ...[1, 2, 5, 10].map((n) => el('button', {
        type: 'button',
        class: 'chip',
        onclick: () => { qtyInput.value = String(n); updateBulkVisibility(); },
      }, String(n)))
    );

    const form = el('form', { id: 'food-form', novalidate: true },
      el('div', { class: 'error', id: 'food-error', role: 'alert' }),
      el('div', { class: 'form-grid' },
        el('h3', { class: 'form-section-title' }, 'Basic Details'),
        el('div', { class: 'field' }, el('label', { for: 'f-title' }, 'Food name'), el('input', { type: 'text', id: 'f-title', maxlength: '100', required: true })),
        el('div', { class: 'field' },
          el('label', { for: 'f-qty' }, 'Quantity'),
          el('div', { class: 'qty-row' }, qtyInput, unitSelect),
          chips,
          el('div', { class: 'hint' }, `Bulk threshold: ${BULK_THRESHOLD_KG} kg (or equivalent in g/litres) adds a "Bulk donation" badge.`)
        ),
        bulkWrap,
        el('div', { class: 'field' }, el('label', { for: 'f-loc' }, 'Pickup location'), el('input', { type: 'text', id: 'f-loc', maxlength: '150', required: true }), el('div', { class: 'hint' }, 'An area or landmark is enough. Share the exact address after you accept a request.')),
        el('div', { class: 'field' }, el('label', { for: 'f-time' }, 'Pickup time'), el('input', { type: 'datetime-local', id: 'f-time', required: true })),
        el('h3', { class: 'form-section-title' }, 'Food & Storage Details (optional)'),
        el('div', { class: 'field' }, el('label', { for: 'f-cat' }, 'Category'), el('select', { id: 'f-cat' }, el('option', { value: '' }, 'Select category'), ...CATEGORIES.map((c) => el('option', { value: c }, c)))),
        el('div', { class: 'field' }, el('label', { for: 'f-diet' }, 'Dietary'), el('select', { id: 'f-diet' }, el('option', { value: '' }, 'Select veg / non-veg / vegan'), ...DIETARY.map((d) => el('option', { value: d }, d)))),
        el('div', { class: 'field' }, el('label', { for: 'f-prep' }, 'Prepared / packed time'), el('input', { type: 'datetime-local', id: 'f-prep' })),
        el('div', { class: 'field' }, el('label', { for: 'f-best' }, 'Best before'), el('input', { type: 'datetime-local', id: 'f-best' })),
        el('div', { class: 'field' }, el('label', { for: 'f-expires' }, 'Expires at'), el('input', { type: 'datetime-local', id: 'f-expires' })),
        el('div', { class: 'field' }, el('label', { for: 'f-pack' }, 'Packaging'), el('select', { id: 'f-pack' }, el('option', { value: '' }, 'Select packaging'), ...PACKAGING.map((p) => el('option', { value: p }, p)))),
        el('div', { class: 'field' }, el('label', { for: 'f-storage' }, 'Storage notes'), el('input', { type: 'text', id: 'f-storage', maxlength: '200', placeholder: 'Keep refrigerated, serve hot...' })),
        el('div', { class: 'field wide' },
          el('label', {}, 'Allergens'),
          el('div', { class: 'check-group', id: 'f-allergens' },
            ...ALLERGENS.map((a) => el('label', { class: 'check-item' }, el('input', { type: 'checkbox', value: a }), a))
          )
        ),
        el('div', { class: 'field wide' }, el('label', { for: 'f-desc' }, 'Description'), el('textarea', { id: 'f-desc', maxlength: '500' })),
        el('div', { class: 'field wide' },
          el('button', {
            type: 'button',
            class: 'link-toggle',
            onclick: (e) => {
              const wrap = document.getElementById('f-photo-wrap');
              const open = wrap.style.display === 'none';
              wrap.style.display = open ? 'block' : 'none';
              e.target.textContent = open ? 'Hide photo' : 'Add a photo (optional)';
            },
          }, 'Add a photo (optional)'),
          el('div', { id: 'f-photo-wrap', style: 'display:none; margin-top:8px;' },
            el('label', { for: 'f-photo' }, 'Photo URL'),
            el('input', { type: 'url', id: 'f-photo', placeholder: 'https://...' })
          )
        )),
      el('button', { class: 'btn', type: 'submit' }, 'List food'));

    app.append(
      el('section', { class: 'panel' }, el('h2', {}, 'List surplus food'), el('p', { class: 'sub' }, 'Receivers will see this listing and can ask to collect it.'), form),
      el('section', { class: 'panel' }, el('h2', {}, 'Your listings'), (lists.mine = el('div', { class: 'cards' }))));

    const timeInput = form.querySelector('#f-time');
    const resetTime = () => { timeInput.value = localInputValue(new Date(Date.now() + 2 * 3600 * 1000)); };
    resetTime();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errorBox = document.getElementById('food-error');
      const button = form.querySelector('button[type="submit"]');
      errorBox.textContent = '';

      const qVal = Number(qtyInput.value);
      if (!Number.isFinite(qVal) || qVal <= 0 || qVal > 100000) {
        errorBox.textContent = 'Quantity must be greater than 0 (max 100000).';
        return;
      }

      button.disabled = true;
      try {
        const allergens = [...document.querySelectorAll('#f-allergens input:checked')].map((c) => c.value);
        await api('/foods', {
          method: 'POST',
          body: {
            title: document.getElementById('f-title').value,
            description: document.getElementById('f-desc').value,
            quantity_value: qVal,
            quantity_unit: unitSelect.value,
            bulk_transport_needed: document.getElementById('f-bulk-transport').checked,
            category: document.getElementById('f-cat').value || undefined,
            dietary: document.getElementById('f-diet').value || undefined,
            prepared_at: document.getElementById('f-prep').value || undefined,
            best_before: document.getElementById('f-best').value || undefined,
            expires_at: document.getElementById('f-expires').value || undefined,
            packaging: document.getElementById('f-pack').value || undefined,
            storage_notes: document.getElementById('f-storage').value.trim() || undefined,
            allergens,
            location: document.getElementById('f-loc').value,
            pickup_time: timeInput.value,
            photo_url: document.getElementById('f-photo').value.trim() || undefined,
          },
        });
        form.reset();
        updateBulkVisibility();
        resetTime();
        toast('Food listed. Receivers can now see it.');
        await load();
      } catch (err) {
        errorBox.textContent = err.message;
      } finally {
        button.disabled = false;
      }
    });
  } else {
    const fCat = el('select', { id: 'flt-cat' }, el('option', { value: '' }, 'All categories'), ...CATEGORIES.map((c) => el('option', { value: c }, c)));
    const fDiet = el('select', { id: 'flt-diet' }, el('option', { value: '' }, 'All dietary'), ...DIETARY.map((d) => el('option', { value: d }, d)));
    const fBulk = el('label', { class: 'check-item' }, el('input', { type: 'checkbox', id: 'flt-bulk' }), 'Bulk only');
    const fSoon = el('label', { class: 'check-item' }, el('input', { type: 'checkbox', id: 'flt-soon' }), 'Expiring soon');
    const fSort = el('select', { id: 'flt-sort' },
      el('option', { value: 'newest' }, 'Sort: Newest'),
      el('option', { value: 'expiring' }, 'Sort: Expiring soonest'),
      el('option', { value: 'largest' }, 'Sort: Largest quantity')
    );
    [fCat, fDiet, fBulk.querySelector('input'), fSoon.querySelector('input'), fSort].forEach((node) => node.addEventListener('change', render));
    const filterBar = el('div', { class: 'filter-bar' }, fCat, fDiet, fBulk, fSoon, fSort);

    app.append(
      el('section', { class: 'panel' }, el('h2', {}, 'Available food'), el('p', { class: 'sub' }, 'Pick something you can collect. The donor will accept or decline your request.'), filterBar, (lists.available = el('div', { class: 'cards' }))),
      el('section', { class: 'panel' }, el('h2', {}, 'Your requests'), (lists.mine = el('div', { class: 'cards' }))));
  }

  // ---------- request dialog (receivers) ----------
  let pendingFood = null;
  const noteInput = el('textarea', { id: 'req-note', maxlength: '300' });
  const requestError = el('div', { class: 'error', role: 'alert' });
  const requestTitle = el('h2', { id: 'req-title' });
  const requestForm = el('form', { class: 'dialog-body', novalidate: true },
    requestTitle,
    requestError,
    el('div', { class: 'field' }, el('label', { for: 'req-note' }, 'Note for the donor (optional)'), noteInput, el('div', { class: 'hint' }, 'For example, when you can arrive or who will collect.')),
    el('div', { class: 'dialog-actions' },
      btn('Cancel', () => requestDlg.close()),
      el('button', { class: 'btn small', type: 'submit' }, 'Send request')));
  const requestDlg = el('dialog', { 'aria-labelledby': 'req-title' }, requestForm);
  document.body.append(requestDlg);

  requestForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    requestError.textContent = '';
    try {
      await api('/foods/' + pendingFood.id + '/request', { method: 'POST', body: { note: noteInput.value } });
      requestDlg.close();
      toast('Request sent. The donor will get back to you.');
      await load();
    } catch (err) {
      requestError.textContent = err.message;
    }
  });

  function askToRequest(food) {
    pendingFood = food;
    requestTitle.textContent = 'Request ' + food.title;
    requestError.textContent = '';
    noteInput.value = '';
    requestDlg.showModal();
  }

  // ---------- rendering the lists ----------
  function donorCard(f) {
    let extra = null;
    if (f.status === 'requested') {
      extra = el('p', { class: 'note' }, el('strong', {}, f.receiver_name), ' (' + f.receiver_email + ') wants this food.', f.request_note ? el('span', {}, ' Note: ' + f.request_note) : null);
    } else if (f.status === 'accepted') {
      extra = el('p', { class: 'note' }, 'Accepted for ', el('strong', {}, f.receiver_name), ' (' + f.receiver_email + ').');
    } else if (f.status === 'picked_up') {
      extra = el('p', { class: 'note' }, 'Collected by ', el('strong', {}, f.receiver_name), '.');
    }
    const actions = [];
    if (f.status === 'requested') {
      actions.push(
        btn('Accept', () => act('Request accepted.', () => api('/foods/' + f.id + '/respond', { method: 'POST', body: { decision: 'accept' } })), ''),
        btn('Decline', () => act('Request declined. The food is available again.', () => api('/foods/' + f.id + '/respond', { method: 'POST', body: { decision: 'decline' } }))));
    }
    if (f.status === 'accepted') {
      actions.push(btn('Mark as picked up', () => act('Marked as picked up.', () => api('/foods/' + f.id + '/picked-up', { method: 'POST' })), ''));
    }
    if (f.status === 'available') {
      actions.push(btn('Remove listing', () => {
        if (confirm('Remove "' + f.title + '"?')) act('Listing removed.', () => api('/foods/' + f.id, { method: 'DELETE' }));
      }, 'danger'));
    }
    actions.push(readingsButton(f));
    return foodCard(f, [meta('Listing number', f.id), extra], actions);
  }

  function availableCard(f) {
    const extra = [meta('Donor', f.donor_name)];
    if (f.is_bulk) extra.push(el('p', { class: 'note' }, 'Bulk pickup: bring transport'));
    return foodCard(f, extra, [btn('Request this food', () => askToRequest(f), ''), readingsButton(f)]);
  }

  function requestCard(f) {
    const parts = [meta('Donor', f.donor_name)];
    if (f.request_note) parts.push(el('p', { class: 'note' }, 'Your note: ' + f.request_note));
    if (f.donor_email) parts.push(el('p', { class: 'note' }, 'Contact the donor: ' + f.donor_email));
    else if (f.status === 'requested') parts.push(el('p', { class: 'note' }, 'Waiting for the donor to accept. Their contact details appear here once they do.'));
    const actions = [];
    if (f.status === 'requested' || f.status === 'accepted') {
      actions.push(btn('Cancel request', () => {
        if (confirm('Cancel your request for "' + f.title + '"?')) act('Request cancelled.', () => api('/foods/' + f.id + '/cancel', { method: 'POST' }));
      }, 'danger'));
    }
    actions.push(readingsButton(f));
    return foodCard(f, parts, actions);
  }

  function fill(container, items, build, emptyText) {
    container.replaceChildren(...(items.length ? items.map(build) : [emptyNote(emptyText)]));
  }

  function render() {
    if (user.role === 'donor') {
      fill(lists.mine, foods, donorCard, 'You have not listed any food yet. Use the form above to add your first listing.');
    } else {
      const cat = document.getElementById('flt-cat').value;
      const diet = document.getElementById('flt-diet').value;
      const bulkOnly = document.getElementById('flt-bulk').checked;
      const soonOnly = document.getElementById('flt-soon').checked;
      const sort = document.getElementById('flt-sort').value;

      let avail = foods.filter((f) => f.status === 'available');
      if (cat) avail = avail.filter((f) => f.category === cat);
      if (diet) avail = avail.filter((f) => f.dietary === diet);
      if (bulkOnly) avail = avail.filter((f) => f.is_bulk);
      if (soonOnly) avail = avail.filter((f) => isUseSoon(f));

      if (sort === 'expiring') {
        avail.sort((a, b) => Date.parse(a.best_before || a.expires_at || '9999') - Date.parse(b.best_before || b.expires_at || '9999'));
      } else if (sort === 'largest') {
        avail.sort((a, b) => Number(b.quantity_kg) - Number(a.quantity_kg));
      }

      fill(lists.available, avail, availableCard, 'No food matches your filters right now.');
      fill(lists.mine, foods.filter((f) => f.is_mine), requestCard, 'You have not requested any food yet.');
    }
  }

  async function load() {
    try {
      foods = (await api('/foods')).foods;
      render();
    } catch (err) {
      toast(err.message, true);
    }
  }

  load();
  // Pick up new requests and listings without reloading, but never while a window is open.
  setInterval(() => { if (!document.querySelector('dialog[open]')) load(); }, 10000);
})();
