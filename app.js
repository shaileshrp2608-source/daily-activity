(() => {
  'use strict';

  const STORAGE_KEY = 'daily_activity_app_v1';
  const RING_CIRCUMFERENCE = 2 * Math.PI * 24;

  const CATEGORIES = {
    general: 'General',
    morning: 'Morning',
    health: 'Health',
    work: 'Work',
    personal: 'Personal',
    evening: 'Evening',
  };

  const STARTER_ACTIVITIES = [
    { title: 'Morning walk', time: '07:00', category: 'morning', repeatDaily: true },
    { title: 'Drink a glass of water', time: '07:30', category: 'health', repeatDaily: true },
    { title: 'Focus on top priority', time: '09:30', category: 'work', repeatDaily: false },
    { title: 'Read for 20 minutes', time: '20:30', category: 'evening', repeatDaily: true },
  ];

  // State
  let state = loadState();
  let selectedDate = toDateKey(new Date());
  let currentFilter = 'all';
  let editingId = null;
  let lastDeleted = null;
  let toastTimer = null;
  let deferredInstallPrompt = null;

  // Elements
  const el = {
    dateHeading: document.getElementById('date-heading'),
    dateSubtitle: document.getElementById('date-subtitle'),
    progressCircle: document.getElementById('progress-circle'),
    progressPct: document.getElementById('progress-pct'),
    progressCount: document.getElementById('progress-count'),
    weekStrip: document.getElementById('week-strip'),
    prevDayBtn: document.getElementById('prev-day-btn'),
    nextDayBtn: document.getElementById('next-day-btn'),
    todayBtn: document.getElementById('today-btn'),
    activityForm: document.getElementById('activity-form'),
    activityInput: document.getElementById('activity-input'),
    activityTime: document.getElementById('activity-time'),
    activityCategory: document.getElementById('activity-category'),
    categoryDotPreview: document.getElementById('category-dot-preview'),
    activityRepeat: document.getElementById('activity-repeat'),
    filterPills: document.querySelectorAll('.filter-pill'),
    clearDoneBtn: document.getElementById('clear-done-btn'),
    installBtn: document.getElementById('install-btn'),
    activityList: document.getElementById('activity-list'),
    emptyState: document.getElementById('empty-state'),
    emptyTitle: document.getElementById('empty-title'),
    emptyCopy: document.getElementById('empty-copy'),
    starterChips: document.getElementById('starter-chips'),
    exportBtn: document.getElementById('export-btn'),
    editModal: document.getElementById('edit-modal'),
    editForm: document.getElementById('edit-form'),
    editTitle: document.getElementById('edit-title'),
    editTime: document.getElementById('edit-time'),
    editCategory: document.getElementById('edit-category'),
    editNote: document.getElementById('edit-note'),
    editRepeat: document.getElementById('edit-repeat'),
    closeModalBtn: document.getElementById('close-modal-btn'),
    cancelEditBtn: document.getElementById('cancel-edit-btn'),
    modalDeleteBtn: document.getElementById('modal-delete-btn'),
    toast: document.getElementById('toast'),
    toastMessage: document.getElementById('toast-message'),
    toastUndoBtn: document.getElementById('toast-undo-btn'),
  };

  // Date helpers
  function toDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function fromDateKey(key) {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function addDays(key, delta) {
    const dt = fromDateKey(key);
    dt.setDate(dt.getDate() + delta);
    return toDateKey(dt);
  }

  function formatTime(timeStr) {
    if (!timeStr) return '';
    const [hStr, mStr] = timeStr.split(':');
    const h = Number(hStr);
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 || 12;
    return `${h12}:${mStr} ${period}`;
  }

  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `act_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  // Storage
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.activities)) {
          return {
            activities: parsed.activities,
            completions: parsed.completions || {},
            excluded: parsed.excluded || {},
          };
        }
      }
    } catch (_) {
      // Fallback to empty state
    }
    return { activities: [], completions: {}, excluded: {} };
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      showToast('Could not save to device storage');
    }
  }

  // Queries
  function isVisibleOnDate(activity, dateKey) {
    if (activity.repeatDaily) {
      if (activity.dateKey && dateKey < activity.dateKey) return false;
      const excluded = state.excluded[dateKey] || [];
      return !excluded.includes(activity.id);
    }
    return activity.dateKey === dateKey;
  }

  function isCompleted(activityId, dateKey) {
    const doneIds = state.completions[dateKey] || [];
    return doneIds.includes(activityId);
  }

  function getActivitiesForDate(dateKey) {
    return state.activities
      .filter((a) => isVisibleOnDate(a, dateKey))
      .sort((a, b) => {
        if (a.time && b.time) return a.time.localeCompare(b.time);
        if (a.time) return -1;
        if (b.time) return 1;
        return (a.createdAt || 0) - (b.createdAt || 0);
      });
  }

  // Mutations
  function addActivity({ title, time = '', category = 'general', repeatDaily = false, note = '' }) {
    const trimmed = title.trim();
    if (!trimmed) return;
    const item = {
      id: createId(),
      title: trimmed,
      time,
      category: CATEGORIES[category] ? category : 'general',
      repeatDaily: Boolean(repeatDaily),
      note: note.trim(),
      dateKey: selectedDate,
      createdAt: Date.now(),
    };
    state.activities.push(item);
    saveState();
    render();
    showToast(item.repeatDaily ? 'Added daily routine' : 'Activity added');
  }

  function toggleComplete(id, dateKey) {
    if (!state.completions[dateKey]) state.completions[dateKey] = [];
    const list = state.completions[dateKey];
    const idx = list.indexOf(id);
    if (idx >= 0) {
      list.splice(idx, 1);
    } else {
      list.push(id);
    }
    saveState();
    render();
  }

  function deleteActivity(id) {
    const idx = state.activities.findIndex((a) => a.id === id);
    if (idx === -1) return;
    const removed = state.activities[idx];
    const prevCompletions = {};
    for (const [dKey, ids] of Object.entries(state.completions)) {
      if (ids.includes(id)) prevCompletions[dKey] = true;
    }

    state.activities.splice(idx, 1);
    for (const dKey of Object.keys(state.completions)) {
      state.completions[dKey] = state.completions[dKey].filter((x) => x !== id);
    }
    lastDeleted = { item: removed, prevCompletions };
    saveState();
    render();
    showToast(`Deleted "${removed.title}"`, true);
  }

  function undoDelete() {
    if (!lastDeleted) return;
    state.activities.push(lastDeleted.item);
    for (const dKey of Object.keys(lastDeleted.prevCompletions)) {
      if (!state.completions[dKey]) state.completions[dKey] = [];
      if (!state.completions[dKey].includes(lastDeleted.item.id)) {
        state.completions[dKey].push(lastDeleted.item.id);
      }
    }
    lastDeleted = null;
    saveState();
    render();
    hideToast();
  }

  function clearCompletedForDate(dateKey) {
    const doneIds = new Set(state.completions[dateKey] || []);
    if (doneIds.size === 0) return;

    const toKeep = [];
    for (const act of state.activities) {
      if (isVisibleOnDate(act, dateKey) && doneIds.has(act.id)) {
        if (act.repeatDaily) {
          // For repeating activities, only uncheck/exclude today? Better: keep routine for future days, skip today.
          if (!state.excluded[dateKey]) state.excluded[dateKey] = [];
          if (!state.excluded[dateKey].includes(act.id)) {
            state.excluded[dateKey].push(act.id);
          }
          toKeep.push(act);
        }
        // non-repeating activities are dropped
      } else {
        toKeep.push(act);
      }
    }

    state.activities = toKeep;
    state.completions[dateKey] = [];
    saveState();
    render();
    showToast('Cleared completed activities');
  }

  // Rendering
  function renderHeader() {
    const todayKey = toDateKey(new Date());
    const dateObj = fromDateKey(selectedDate);
    let label = dateObj.toLocaleDateString(undefined, { weekday: 'long' });
    if (selectedDate === todayKey) {
      label = 'Today';
    } else if (selectedDate === addDays(todayKey, 1)) {
      label = 'Tomorrow';
    } else if (selectedDate === addDays(todayKey, -1)) {
      label = 'Yesterday';
    }

    el.dateHeading.textContent = label;
    el.dateSubtitle.textContent = dateObj.toLocaleDateString(undefined, {
      weekday: label === 'Today' || label === 'Tomorrow' || label === 'Yesterday' ? 'long' : undefined,
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });

    el.todayBtn.classList.toggle('hidden', selectedDate === todayKey);

    const items = getActivitiesForDate(selectedDate);
    const total = items.length;
    const done = items.filter((a) => isCompleted(a.id, selectedDate)).length;
    const pct = total === 0 ? 0 : Math.round((done / total) * 100);
    const offset = RING_CIRCUMFERENCE * (1 - pct / 100);

    el.progressCircle.style.strokeDasharray = String(RING_CIRCUMFERENCE);
    el.progressCircle.style.strokeDashoffset = String(offset);
    el.progressPct.textContent = `${pct}%`;
    el.progressCount.textContent = `${done}/${total}`;
  }

  function renderWeekStrip() {
    const todayKey = toDateKey(new Date());
    const center = fromDateKey(selectedDate);
    const fragment = document.createDocumentFragment();

    for (let offset = -3; offset <= 3; offset++) {
      const dt = new Date(center);
      dt.setDate(center.getDate() + offset);
      const key = toDateKey(dt);
      const dayItems = getActivitiesForDate(key);
      const doneCount = dayItems.filter((a) => isCompleted(a.id, key)).length;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'day-pill';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(key === selectedDate));
      btn.setAttribute('aria-label', dt.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }));
      if (key === todayKey) btn.classList.add('is-today');
      if (key === selectedDate) btn.classList.add('is-selected');

      const name = document.createElement('span');
      name.className = 'day-name';
      name.textContent = dt.toLocaleDateString(undefined, { weekday: 'short' });

      const num = document.createElement('span');
      num.className = 'day-num';
      num.textContent = String(dt.getDate());

      const dot = document.createElement('span');
      dot.className = 'day-dot';
      if (dayItems.length > 0) {
        dot.classList.add(doneCount === dayItems.length ? 'all-done' : 'has-pending');
      }

      btn.append(name, num, dot);
      btn.addEventListener('click', () => {
        selectedDate = key;
        render();
      });
      fragment.appendChild(btn);
    }

    el.weekStrip.innerHTML = '';
    el.weekStrip.appendChild(fragment);
  }

  function renderList() {
    const allItems = getActivitiesForDate(selectedDate);
    const doneTotal = allItems.filter((a) => isCompleted(a.id, selectedDate)).length;
    el.clearDoneBtn.classList.toggle('hidden', doneTotal === 0);

    const visibleItems = allItems.filter((a) => {
      const done = isCompleted(a.id, selectedDate);
      if (currentFilter === 'active') return !done;
      if (currentFilter === 'done') return done;
      return true;
    });

    el.activityList.innerHTML = '';

    if (visibleItems.length === 0) {
      el.emptyState.classList.remove('hidden');
      if (allItems.length === 0) {
        el.emptyTitle.textContent = 'A fresh slate for the day';
        el.emptyCopy.textContent = 'Add an activity above, or tap a quick routine to start:';
        el.starterChips.classList.remove('hidden');
        renderStarterChips();
      } else if (currentFilter === 'active') {
        el.emptyTitle.textContent = 'All caught up';
        el.emptyCopy.textContent = 'Every activity for this day is checked off.';
        el.starterChips.classList.add('hidden');
      } else {
        el.emptyTitle.textContent = 'Nothing completed yet';
        el.emptyCopy.textContent = 'Check off an activity to see your progress here.';
        el.starterChips.classList.add('hidden');
      }
      return;
    }

    el.emptyState.classList.add('hidden');
    const fragment = document.createDocumentFragment();

    for (const item of visibleItems) {
      const done = isCompleted(item.id, selectedDate);
      const li = document.createElement('li');
      li.className = 'activity-item' + (done ? ' is-done' : '');

      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'check-btn';
      checkBtn.setAttribute('aria-label', done ? `Mark "${item.title}" as not done` : `Mark "${item.title}" as done`);
      checkBtn.setAttribute('aria-pressed', String(done));
      checkBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>`;
      checkBtn.addEventListener('click', () => toggleComplete(item.id, selectedDate));

      const body = document.createElement('div');
      body.className = 'activity-body';
      body.addEventListener('click', () => openEditModal(item.id));

      const title = document.createElement('p');
      title.className = 'activity-title';
      title.textContent = item.title;
      body.appendChild(title);

      if (item.note) {
        const note = document.createElement('p');
        note.className = 'activity-note';
        note.textContent = item.note;
        body.appendChild(note);
      }

      const meta = document.createElement('div');
      meta.className = 'activity-meta';

      if (item.time) {
        const timeEl = document.createElement('span');
        timeEl.className = 'meta-item';
        timeEl.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>`;
        timeEl.append(formatTime(item.time));
        meta.appendChild(timeEl);
      }

      const catEl = document.createElement('span');
      catEl.className = 'meta-item';
      const catDot = document.createElement('span');
      catDot.className = `cat-dot cat-${item.category}`;
      catEl.append(catDot, CATEGORIES[item.category] || 'General');
      meta.appendChild(catEl);

      if (item.repeatDaily) {
        const repEl = document.createElement('span');
        repEl.className = 'meta-item';
        repEl.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l4 4-4 4"/><path d="M3 11v-1a4 4 0 014-4h14"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v1a4 4 0 01-4 4H3"/></svg>`;
        repEl.append('Daily');
        meta.appendChild(repEl);
      }

      body.appendChild(meta);

      const actions = document.createElement('div');
      actions.className = 'item-actions';

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'item-action-btn';
      editBtn.setAttribute('aria-label', `Edit "${item.title}"`);
      editBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>`;
      editBtn.addEventListener('click', () => openEditModal(item.id));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'item-action-btn delete';
      delBtn.setAttribute('aria-label', `Delete "${item.title}"`);
      delBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>`;
      delBtn.addEventListener('click', () => deleteActivity(item.id));

      actions.append(editBtn, delBtn);
      li.append(checkBtn, body, actions);
      fragment.appendChild(li);
    }

    el.activityList.appendChild(fragment);
  }

  function renderStarterChips() {
    el.starterChips.innerHTML = '';
    for (const preset of STARTER_ACTIVITIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'starter-chip';
      const dot = document.createElement('span');
      dot.className = `cat-dot cat-${preset.category}`;
      btn.append(dot, `${preset.title}`);
      btn.addEventListener('click', () => addActivity(preset));
      el.starterChips.appendChild(btn);
    }
  }

  function render() {
    renderHeader();
    renderWeekStrip();
    renderList();
  }

  // Modal
  function openEditModal(id) {
    const item = state.activities.find((a) => a.id === id);
    if (!item) return;
    editingId = id;
    el.editTitle.value = item.title;
    el.editTime.value = item.time || '';
    el.editCategory.value = item.category || 'general';
    el.editNote.value = item.note || '';
    el.editRepeat.checked = Boolean(item.repeatDaily);
    el.editModal.classList.remove('hidden');
    el.editTitle.focus();
  }

  function closeEditModal() {
    editingId = null;
    el.editModal.classList.add('hidden');
  }

  // Toast
  function showToast(message, showUndo = false) {
    clearTimeout(toastTimer);
    el.toastMessage.textContent = message;
    el.toastUndoBtn.classList.toggle('hidden', !showUndo);
    el.toast.classList.remove('hidden');
    toastTimer = setTimeout(hideToast, showUndo ? 4500 : 2400);
  }

  function hideToast() {
    el.toast.classList.add('hidden');
    clearTimeout(toastTimer);
  }

  // Export
  function exportData() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `daily-activities-${toDateKey(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported activities');
  }

  // Event listeners
  el.activityForm.addEventListener('submit', (e) => {
    e.preventDefault();
    addActivity({
      title: el.activityInput.value,
      time: el.activityTime.value,
      category: el.activityCategory.value,
      repeatDaily: el.activityRepeat.checked,
    });
    el.activityInput.value = '';
    el.activityTime.value = '';
    el.activityRepeat.checked = false;
    el.activityInput.focus();
  });

  el.activityCategory.addEventListener('change', () => {
    el.categoryDotPreview.className = `cat-dot cat-${el.activityCategory.value}`;
  });

  el.prevDayBtn.addEventListener('click', () => {
    selectedDate = addDays(selectedDate, -1);
    render();
  });

  el.nextDayBtn.addEventListener('click', () => {
    selectedDate = addDays(selectedDate, 1);
    render();
  });

  el.todayBtn.addEventListener('click', () => {
    selectedDate = toDateKey(new Date());
    render();
  });

  el.filterPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      currentFilter = pill.dataset.filter;
      el.filterPills.forEach((p) => p.classList.toggle('active', p === pill));
      renderList();
    });
  });

  el.clearDoneBtn.addEventListener('click', () => clearCompletedForDate(selectedDate));
  el.exportBtn.addEventListener('click', exportData);
  el.toastUndoBtn.addEventListener('click', undoDelete);

  el.closeModalBtn.addEventListener('click', closeEditModal);
  el.cancelEditBtn.addEventListener('click', closeEditModal);
  el.editModal.addEventListener('click', (e) => {
    if (e.target === el.editModal) closeEditModal();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.editModal.classList.contains('hidden')) {
      closeEditModal();
    }
  });

  el.editForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!editingId) return;
    const item = state.activities.find((a) => a.id === editingId);
    if (!item) return;
    const nextTitle = el.editTitle.value.trim();
    if (!nextTitle) return;
    item.title = nextTitle;
    item.time = el.editTime.value;
    item.category = el.editCategory.value;
    item.note = el.editNote.value.trim();
    item.repeatDaily = el.editRepeat.checked;
    saveState();
    closeEditModal();
    render();
    showToast('Changes saved');
  });

  el.modalDeleteBtn.addEventListener('click', () => {
    if (!editingId) return;
    const id = editingId;
    closeEditModal();
    deleteActivity(id);
  });

  // PWA install prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    el.installBtn.classList.remove('hidden');
  });

  el.installBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    el.installBtn.classList.add('hidden');
  });

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  render();
})();
