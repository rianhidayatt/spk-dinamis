const PALETTE = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#4f46e5'];
const LOCAL_STORAGE_KEY = 'spk_dinamis_demo_v1';

let sb = null;
let isCloudConfigured = false;
let currentUser = null;
let isReadOnly = false;
let chartInstance = null;

let projectsList = [];
let state = {
  project: null,
  criteria: [],
  alternatives: [],
  scores: {},
  savedInCloud: false
};

// Utilitas UUID valid (cocok dengan tipe uuid PostgreSQL)
function makeId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function makeShareCode() {
  return makeId().replace(/-/g, '').slice(0, 10);
}

function createSampleProject() {
  const pid = makeId();
  const c1 = makeId(), c2 = makeId(), c3 = makeId(), c4 = makeId();
  const a1 = makeId(), a2 = makeId(), a3 = makeId();

  return {
    project: {
      id: pid,
      title: 'Pemilihan Laptop Kerja & Belajar',
      description: 'Contoh kasus dinamis — geser slider atau ganti data sesuai kebutuhanmu.',
      method: 'SAW',
      is_public: false,
      share_code: null
    },
    criteria: [
      { id: c1, name: 'Harga (juta Rp)', type: 'cost', weight: 40, sort_order: 0 },
      { id: c2, name: 'Performa (1-10)', type: 'benefit', weight: 30, sort_order: 1 },
      { id: c3, name: 'Daya Baterai (jam)', type: 'benefit', weight: 20, sort_order: 2 },
      { id: c4, name: 'Berat (kg)', type: 'cost', weight: 10, sort_order: 3 }
    ],
    alternatives: [
      { id: a1, name: 'Laptop A (Ringkas)', notes: '', sort_order: 0 },
      { id: a2, name: 'Laptop B (Kencang)', notes: '', sort_order: 1 },
      { id: a3, name: 'Laptop C (Hemat)', notes: '', sort_order: 2 }
    ],
    scores: {
      [a1]: { [c1]: 11, [c2]: 7, [c3]: 12, [c4]: 1.2 },
      [a2]: { [c1]: 14, [c2]: 9.5, [c3]: 7, [c4]: 2.0 },
      [a3]: { [c1]: 8, [c2]: 6, [c3]: 10, [c4]: 1.5 }
    },
    savedInCloud: false
  };
}

function createBlankProject() {
  const pid = makeId();
  const c1 = makeId(), c2 = makeId();
  const a1 = makeId(), a2 = makeId();

  return {
    project: {
      id: pid,
      title: 'Keputusan Baru',
      description: '',
      method: 'SAW',
      is_public: false,
      share_code: null
    },
    criteria: [
      { id: c1, name: 'Biaya', type: 'cost', weight: 50, sort_order: 0 },
      { id: c2, name: 'Kualitas', type: 'benefit', weight: 50, sort_order: 1 }
    ],
    alternatives: [
      { id: a1, name: 'Opsi A', notes: '', sort_order: 0 },
      { id: a2, name: 'Opsi B', notes: '', sort_order: 1 }
    ],
    scores: {
      [a1]: { [c1]: 100, [c2]: 8 },
      [a2]: { [c1]: 120, [c2]: 9 }
    },
    savedInCloud: false
  };
}

// --- Penyimpanan Lokal (Mode Demo) ---
function readLocalProjects() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalProjects(list) {
  localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
}

function saveCurrentLocal() {
  const list = readLocalProjects();
  const idx = list.findIndex((p) => p.project.id === state.project.id);
  const copy = JSON.parse(JSON.stringify(state));
  if (idx >= 0) {
    list[idx] = copy;
  } else {
    list.unshift(copy);
  }
  writeLocalProjects(list);
  projectsList = list.map((item) => ({
    id: item.project.id,
    title: item.project.title,
    is_public: false
  }));
  renderSidebar();
  setStatus('Tersimpan di browser');
}

// --- Inisialisasi ---
document.addEventListener('DOMContentLoaded', async () => {
  bindEvents();

  const cfg = window.APP_CONFIG || {};
  isCloudConfigured =
    Boolean(window.supabase) &&
    Boolean(cfg.SUPABASE_URL) &&
    Boolean(cfg.SUPABASE_ANON_KEY) &&
    !cfg.SUPABASE_URL.includes('MASUKKAN_') &&
    !cfg.SUPABASE_ANON_KEY.includes('MASUKKAN_');

  const modeBadge = document.getElementById('mode-badge');
  const btnOpenAuth = document.getElementById('btn-open-auth');
  const sidebarHint = document.getElementById('sidebar-hint');

  if (isCloudConfigured) {
    sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    modeBadge.textContent = 'Supabase Cloud';
    modeBadge.className = 'pill pill-cloud';
    sidebarHint.textContent = 'Masuk untuk menyimpan proyek ke database Supabase dan membagikan link.';

    const params = new URLSearchParams(window.location.search);
    const shareCode = params.get('share');

    const { data: sessionData } = await sb.auth.getSession();
    currentUser = sessionData?.session?.user || null;
    updateAuthUI();

    sb.auth.onAuthStateChange(async (_event, session) => {
      const nextUser = session?.user || null;
      const changed = (nextUser?.id || null) !== (currentUser?.id || null);
      currentUser = nextUser;
      updateAuthUI();
      if (changed && !isReadOnly) {
        if (currentUser) {
          await loadCloudProjectsList();
        } else {
          projectsList = [];
          loadLocalOrSample();
        }
      }
    });

    if (shareCode) {
      await loadSharedProject(shareCode);
      return;
    }

    if (currentUser) {
      await loadCloudProjectsList();
      return;
    }
  } else {
    btnOpenAuth.classList.add('hidden');
  }

  loadLocalOrSample();
});

function loadLocalOrSample() {
  const local = readLocalProjects();
  if (local.length > 0) {
    state = local[0];
    projectsList = local.map((item) => ({
      id: item.project.id,
      title: item.project.title,
      is_public: false
    }));
  } else {
    state = createSampleProject();
    saveCurrentLocal();
  }
  renderAll();
}

function updateAuthUI() {
  const emailEl = document.getElementById('user-email');
  const btnLogin = document.getElementById('btn-open-auth');
  const btnLogout = document.getElementById('btn-logout');

  if (!isCloudConfigured) {
    emailEl.classList.add('hidden');
    btnLogin.classList.add('hidden');
    btnLogout.classList.add('hidden');
    return;
  }

  if (currentUser) {
    emailEl.textContent = currentUser.email;
    emailEl.classList.remove('hidden');
    btnLogin.classList.add('hidden');
    btnLogout.classList.remove('hidden');
  } else {
    emailEl.classList.add('hidden');
    btnLogin.classList.remove('hidden');
    btnLogout.classList.add('hidden');
  }
}

// --- Supabase CRUD ---
async function loadCloudProjectsList() {
  const { data, error } = await sb
    .from('projects')
    .select('id, title, is_public, updated_at')
    .order('updated_at', { ascending: false });

  if (error) {
    setAlert(`Gagal memuat daftar proyek: ${error.message}`);
    return;
  }

  projectsList = data || [];
  if (projectsList.length > 0) {
    await loadCloudProjectDetail(projectsList[0].id, false);
  } else {
    state = createSampleProject();
    renderAll();
  }
}

async function loadCloudProjectDetail(projectId, readOnlyMode) {
  const [projRes, critRes, altRes, scoreRes] = await Promise.all([
    sb.from('projects').select('*').eq('id', projectId).single(),
    sb.from('criteria').select('*').eq('project_id', projectId).order('sort_order'),
    sb.from('alternatives').select('*').eq('project_id', projectId).order('sort_order'),
    sb.from('scores').select('*').eq('project_id', projectId)
  ]);

  if (projRes.error) {
    setAlert(`Gagal membuka proyek: ${projRes.error.message}`);
    return;
  }

  const scoreMap = {};
  (altRes.data || []).forEach((a) => { scoreMap[a.id] = {}; });
  (scoreRes.data || []).forEach((s) => {
    if (!scoreMap[s.alternative_id]) scoreMap[s.alternative_id] = {};
    scoreMap[s.alternative_id][s.criteria_id] = Number(s.value);
  });

  isReadOnly = readOnlyMode;
  state = {
    project: projRes.data,
    criteria: (critRes.data || []).map((c) => ({ ...c, weight: Number(c.weight) })),
    alternatives: altRes.data || [],
    scores: scoreMap,
    savedInCloud: true
  };

  renderAll();
  setStatus(readOnlyMode ? 'Mode Simulasi' : 'Tersinkron');
}

async function loadSharedProject(shareCode) {
  const { data, error } = await sb
    .from('projects')
    .select('id')
    .eq('share_code', shareCode)
    .eq('is_public', true)
    .single();

  if (error || !data) {
    setAlert('Link berbagi tidak ditemukan atau sudah dinonaktifkan oleh pemiliknya.');
    loadLocalOrSample();
    return;
  }

  await loadCloudProjectDetail(data.id, true);
}

async function saveProjectToCloud() {
  if (!currentUser) {
    openAuthModal('Masuk atau daftar akun dulu untuk menyimpan proyek ke Supabase.');
    return false;
  }

  setStatus('Menyimpan...');
  const pid = state.project.id;
  const payloadProject = {
    id: pid,
    user_id: currentUser.id,
    title: state.project.title.trim() || 'Keputusan Tanpa Judul',
    description: state.project.description || '',
    method: 'SAW',
    is_public: Boolean(state.project.is_public),
    share_code: state.project.share_code || null,
    updated_at: new Date().toISOString()
  };

  const { error: pErr } = await sb.from('projects').upsert(payloadProject, { onConflict: 'id' });
  if (pErr) {
    setAlert(`Gagal menyimpan proyek: ${pErr.message}`);
    setStatus('Gagal');
    return false;
  }

  // Ambil ID lama untuk membersihkan item yang dihapus user setelah upsert sukses
  const [oldCritRes, oldAltRes] = await Promise.all([
    sb.from('criteria').select('id').eq('project_id', pid),
    sb.from('alternatives').select('id').eq('project_id', pid)
  ]);

  const critPayload = state.criteria.map((c, idx) => ({
    id: c.id,
    project_id: pid,
    name: c.name.trim() || 'Kriteria',
    type: c.type === 'cost' ? 'cost' : 'benefit',
    weight: Math.max(0, Number(c.weight) || 0),
    sort_order: idx
  }));

  const altPayload = state.alternatives.map((a, idx) => ({
    id: a.id,
    project_id: pid,
    name: a.name.trim() || 'Alternatif',
    notes: a.notes || '',
    sort_order: idx
  }));

  const scorePayload = [];
  state.alternatives.forEach((a) => {
    state.criteria.forEach((c) => {
      const val = Number(state.scores[a.id]?.[c.id]);
      scorePayload.push({
        project_id: pid,
        alternative_id: a.id,
        criteria_id: c.id,
        value: Number.isFinite(val) ? val : 0
      });
    });
  });

  if (critPayload.length > 0) {
    const { error } = await sb.from('criteria').upsert(critPayload, { onConflict: 'id' });
    if (error) { setAlert(`Gagal menyimpan kriteria: ${error.message}`); setStatus('Gagal'); return false; }
  }
  if (altPayload.length > 0) {
    const { error } = await sb.from('alternatives').upsert(altPayload, { onConflict: 'id' });
    if (error) { setAlert(`Gagal menyimpan alternatif: ${error.message}`); setStatus('Gagal'); return false; }
  }
  if (scorePayload.length > 0) {
    const { error } = await sb.from('scores').upsert(scorePayload, { onConflict: 'alternative_id,criteria_id' });
    if (error) { setAlert(`Gagal menyimpan nilai matriks: ${error.message}`); setStatus('Gagal'); return false; }
  }

  // Hapus kriteria/alternatif yang sudah dihapus dari UI
  const currCritIds = new Set(state.criteria.map((c) => c.id));
  const staleCrit = (oldCritRes.data || []).map((r) => r.id).filter((id) => !currCritIds.has(id));
  if (staleCrit.length > 0) await sb.from('criteria').delete().in('id', staleCrit);

  const currAltIds = new Set(state.alternatives.map((a) => a.id));
  const staleAlt = (oldAltRes.data || []).map((r) => r.id).filter((id) => !currAltIds.has(id));
  if (staleAlt.length > 0) await sb.from('alternatives').delete().in('id', staleAlt);

  state.savedInCloud = true;
  state.project.title = payloadProject.title;

  const { data: listData } = await sb
    .from('projects')
    .select('id, title, is_public, updated_at')
    .order('updated_at', { ascending: false });
  projectsList = listData || [];
  renderSidebar();
  renderShareBanner();
  setStatus('Tersimpan di Supabase');
  return true;
}

// --- Render UI ---
function setStatus(text) {
  document.getElementById('save-status').textContent = text;
}

function setAlert(msg) {
  const el = document.getElementById('alert-box');
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
  } else {
    el.textContent = msg;
    el.classList.remove('hidden');
  }
}

function renderAll() {
  document.getElementById('project-title').value = state.project.title || '';
  document.getElementById('project-desc').value = state.project.description || '';
  document.getElementById('project-title').disabled = isReadOnly;
  document.getElementById('project-desc').disabled = isReadOnly;

  document.getElementById('readonly-banner').classList.toggle('hidden', !isReadOnly);
  document.getElementById('btn-save-project').classList.toggle('hidden', isReadOnly);
  document.getElementById('btn-delete-project').classList.toggle('hidden', isReadOnly);
  document.getElementById('btn-share-project').classList.toggle('hidden', isReadOnly);
  document.getElementById('btn-add-criterion').classList.toggle('hidden', isReadOnly);
  document.getElementById('btn-add-alternative').classList.toggle('hidden', isReadOnly);

  renderSidebar();
  renderShareBanner();
  renderCriteriaList();
  renderMatrixTable();
  recalculateAndRenderResults();
}

function renderSidebar() {
  const ul = document.getElementById('project-list');
  ul.innerHTML = '';

  if (projectsList.length === 0) {
    const li = document.createElement('li');
    li.className = 'section-sub';
    li.textContent = 'Belum ada proyek tersimpan.';
    ul.appendChild(li);
    return;
  }

  projectsList.forEach((p) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `project-item ${p.id === state.project.id && !isReadOnly ? 'active' : ''}`;

    const title = document.createElement('span');
    title.textContent = p.title || 'Tanpa Judul';
    btn.appendChild(title);

    if (p.is_public) {
      const sub = document.createElement('span');
      sub.className = 'project-item-sub';
      sub.textContent = 'Dibagikan publik';
      btn.appendChild(sub);
    }

    btn.addEventListener('click', async () => {
      if (isCloudConfigured && currentUser) {
        await loadCloudProjectDetail(p.id, false);
      } else {
        const found = readLocalProjects().find((x) => x.project.id === p.id);
        if (found) {
          isReadOnly = false;
          state = found;
          renderAll();
        }
      }
    });

    li.appendChild(btn);
    ul.appendChild(li);
  });
}

function renderShareBanner() {
  const banner = document.getElementById('share-banner');
  const input = document.getElementById('share-url-input');
  if (!isReadOnly && state.project.is_public && state.project.share_code) {
    const url = `${window.location.origin}${window.location.pathname}?share=${state.project.share_code}`;
    input.value = url;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

function renderCriteriaList() {
  const container = document.getElementById('criteria-list');
  container.innerHTML = '';

  state.criteria.forEach((c, idx) => {
    const item = document.createElement('div');
    item.className = 'criterion-item';

    const top = document.createElement('div');
    top.className = 'criterion-top';

    const swatch = document.createElement('span');
    swatch.className = 'color-swatch';
    swatch.style.background = PALETTE[idx % PALETTE.length];

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'crit-name-input';
    nameInput.value = c.name;
    nameInput.disabled = isReadOnly;
    nameInput.addEventListener('input', (e) => {
      c.name = e.target.value;
      updateMatrixHeaderLabels();
      recalculateAndRenderResults();
      setStatus('Belum disimpan');
    });

    const typeSelect = document.createElement('select');
    typeSelect.className = 'crit-type-select';
    typeSelect.disabled = isReadOnly;
    [['benefit', 'Benefit'], ['cost', 'Cost']].forEach(([val, label]) => {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      if (c.type === val) opt.selected = true;
      typeSelect.appendChild(opt);
    });
    typeSelect.addEventListener('change', (e) => {
      c.type = e.target.value;
      updateMatrixHeaderLabels();
      recalculateAndRenderResults();
      setStatus('Belum disimpan');
    });

    top.append(swatch, nameInput, typeSelect);

    if (!isReadOnly) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'icon-btn';
      delBtn.title = 'Hapus kriteria';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => {
        if (state.criteria.length <= 1) {
          setAlert('Minimal harus tersisa 1 kriteria.');
          return;
        }
        state.criteria = state.criteria.filter((x) => x.id !== c.id);
        renderCriteriaList();
        renderMatrixTable();
        recalculateAndRenderResults();
        setStatus('Belum disimpan');
      });
      top.appendChild(delBtn);
    }

    const sliderRow = document.createElement('div');
    sliderRow.className = 'slider-row';

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.step = '1';
    slider.className = 'weight-slider';
    slider.value = String(c.weight);
    slider.addEventListener('input', (e) => {
      c.weight = Number(e.target.value);
      recalculateAndRenderResults();
      if (!isReadOnly) setStatus('Belum disimpan');
    });

    const readout = document.createElement('span');
    readout.className = 'weight-readout';
    readout.dataset.critId = c.id;

    sliderRow.append(slider, readout);
    item.append(top, sliderRow);
    container.appendChild(item);
  });
}

function updateMatrixHeaderLabels() {
  document.querySelectorAll('#matrix-thead th[data-crit-id]').forEach((th) => {
    const c = state.criteria.find((x) => x.id === th.dataset.critId);
    if (!c) return;
    th.innerHTML = '';
    th.append(document.createTextNode(c.name || 'Kriteria'));
    const chip = document.createElement('span');
    chip.className = `type-chip ${c.type === 'benefit' ? 'chip-benefit' : 'chip-cost'}`;
    chip.textContent = c.type === 'benefit' ? 'Benefit' : 'Cost';
    th.appendChild(chip);
  });
}

function renderMatrixTable() {
  const thead = document.getElementById('matrix-thead');
  const tbody = document.getElementById('matrix-tbody');
  thead.innerHTML = '';
  tbody.innerHTML = '';

  const trHead = document.createElement('tr');
  const thAlt = document.createElement('th');
  thAlt.textContent = 'Alternatif';
  trHead.appendChild(thAlt);

  state.criteria.forEach((c) => {
    const th = document.createElement('th');
    th.dataset.critId = c.id;
    trHead.appendChild(th);
  });

  if (!isReadOnly) {
    const thAct = document.createElement('th');
    thAct.textContent = '';
    trHead.appendChild(thAct);
  }
  thead.appendChild(trHead);
  updateMatrixHeaderLabels();

  state.alternatives.forEach((alt) => {
    if (!state.scores[alt.id]) state.scores[alt.id] = {};
    const tr = document.createElement('tr');

    const tdName = document.createElement('td');
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'cell-input cell-alt-name';
    nameInput.value = alt.name;
    nameInput.disabled = isReadOnly;
    nameInput.addEventListener('input', (e) => {
      alt.name = e.target.value;
      recalculateAndRenderResults();
      setStatus('Belum disimpan');
    });
    tdName.appendChild(nameInput);
    tr.appendChild(tdName);

    state.criteria.forEach((c) => {
      const td = document.createElement('td');
      const numInput = document.createElement('input');
      numInput.type = 'number';
      numInput.step = 'any';
      numInput.min = '0';
      numInput.className = 'cell-input cell-score';
      const val = state.scores[alt.id]?.[c.id];
      numInput.value = val !== undefined ? val : 0;
      numInput.addEventListener('input', (e) => {
        state.scores[alt.id][c.id] = e.target.value === '' ? 0 : Number(e.target.value);
        recalculateAndRenderResults();
        if (!isReadOnly) setStatus('Belum disimpan');
      });
      td.appendChild(numInput);
      tr.appendChild(td);
    });

    if (!isReadOnly) {
      const tdDel = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'icon-btn';
      delBtn.title = 'Hapus alternatif';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => {
        if (state.alternatives.length <= 1) {
          setAlert('Minimal harus tersisa 1 alternatif.');
          return;
        }
        state.alternatives = state.alternatives.filter((x) => x.id !== alt.id);
        delete state.scores[alt.id];
        renderMatrixTable();
        recalculateAndRenderResults();
        setStatus('Belum disimpan');
      });
      tdDel.appendChild(delBtn);
      tr.appendChild(tdDel);
    }

    tbody.appendChild(tr);
  });
}

function recalculateAndRenderResults() {
  const result = window.calculateSAW(state.criteria, state.alternatives, state.scores);

  // Perbarui teks readout slider tanpa me-render ulang elemen <input> agar drag tetap mulus
  document.querySelectorAll('.weight-readout').forEach((el) => {
    const c = state.criteria.find((x) => x.id === el.dataset.critId);
    if (!c) return;
    const pct = (result.normalizedWeights[c.id] || 0) * 100;
    el.innerHTML = '';
    el.append(document.createTextNode(`${c.weight} → `));
    const strong = document.createElement('strong');
    strong.textContent = `${pct.toFixed(1)}%`;
    el.appendChild(strong);
  });

  // KPI
  document.getElementById('kpi-criteria').textContent = state.criteria.length;
  document.getElementById('kpi-alternatives').textContent = state.alternatives.length;
  document.getElementById('kpi-total-weight').textContent = result.totalRawWeight;

  if (result.ranked.length > 0 && result.totalRawWeight > 0) {
    const win = result.ranked[0];
    document.getElementById('winner-name').textContent = win.name;
    document.getElementById('winner-score').textContent = `Skor SAW: ${win.totalScore.toFixed(3)}`;
  } else {
    document.getElementById('winner-name').textContent = '-';
    document.getElementById('winner-score').textContent = 'Skor SAW: 0.000';
  }

  setAlert(result.warnings.join(' '));
  renderRankingList(result.ranked);
  renderChart(result.ranked);
  renderDetailTable(result.ranked, result.normalizedWeights);
}

function renderRankingList(ranked) {
  const container = document.getElementById('ranking-list');
  container.innerHTML = '';

  ranked.forEach((row) => {
    const div = document.createElement('div');
    div.className = `rank-row ${row.rank === 1 ? 'top-1' : ''}`;

    const left = document.createElement('span');
    const badge = document.createElement('span');
    badge.className = 'rank-badge';
    badge.textContent = `#${row.rank}`;
    left.append(badge, document.createTextNode(row.name));

    const score = document.createElement('strong');
    score.textContent = row.totalScore.toFixed(4);

    div.append(left, score);
    container.appendChild(div);
  });
}

function renderChart(ranked) {
  const canvas = document.getElementById('chart-ranking');
  const labels = ranked.map((r) => r.name);
  const datasets = state.criteria.map((c, idx) => ({
    label: c.name || 'Kriteria',
    data: ranked.map((r) => Number((r.weighted[c.id] || 0).toFixed(4))),
    backgroundColor: PALETTE[idx % PALETTE.length],
    borderRadius: 3
  }));

  if (!chartInstance) {
    chartInstance = new Chart(canvas, {
      type: 'bar',
      data: { labels, datasets },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 150 },
        scales: {
          x: { stacked: true, min: 0, max: 1, title: { display: true, text: 'Skor Akhir SAW (maks. 1.0)' } },
          y: { stacked: true }
        },
        plugins: {
          legend: { position: 'bottom' }
        }
      }
    });
  } else {
    chartInstance.data.labels = labels;
    chartInstance.data.datasets = datasets;
    chartInstance.update();
  }
}

function renderDetailTable(ranked, normalizedWeights) {
  const thead = document.getElementById('detail-thead');
  const tbody = document.getElementById('detail-tbody');
  thead.innerHTML = '';
  tbody.innerHTML = '';

  const trHead = document.createElement('tr');
  ['Peringkat', 'Alternatif'].forEach((t) => {
    const th = document.createElement('th');
    th.textContent = t;
    trHead.appendChild(th);
  });
  state.criteria.forEach((c) => {
    const th = document.createElement('th');
    const wPct = ((normalizedWeights[c.id] || 0) * 100).toFixed(1);
    th.textContent = `${c.name} (r × ${wPct}%)`;
    trHead.appendChild(th);
  });
  const thTot = document.createElement('th');
  thTot.textContent = 'Total Skor (V)';
  trHead.appendChild(thTot);
  thead.appendChild(trHead);

  ranked.forEach((row) => {
    const tr = document.createElement('tr');
    const tdRank = document.createElement('td');
    tdRank.textContent = `#${row.rank}`;
    const tdName = document.createElement('td');
    tdName.textContent = row.name;
    tr.append(tdRank, tdName);

    state.criteria.forEach((c) => {
      const td = document.createElement('td');
      const rVal = (row.normalized[c.id] || 0).toFixed(3);
      const wVal = (row.weighted[c.id] || 0).toFixed(3);
      td.textContent = `${rVal} → ${wVal}`;
      tr.appendChild(td);
    });

    const tdTotal = document.createElement('td');
    const strong = document.createElement('strong');
    strong.textContent = row.totalScore.toFixed(4);
    tdTotal.appendChild(strong);
    tr.appendChild(tdTotal);

    tbody.appendChild(tr);
  });
}

// --- Event Handlers & Auth Modal ---
function openAuthModal(infoMsg = '') {
  const msgEl = document.getElementById('auth-message');
  if (infoMsg) {
    msgEl.textContent = infoMsg;
    msgEl.classList.remove('hidden');
  } else {
    msgEl.classList.add('hidden');
  }
  document.getElementById('auth-modal').classList.remove('hidden');
}

function bindEvents() {
  document.getElementById('project-title').addEventListener('input', (e) => {
    state.project.title = e.target.value;
    setStatus('Belum disimpan');
  });

  document.getElementById('project-desc').addEventListener('input', (e) => {
    state.project.description = e.target.value;
    setStatus('Belum disimpan');
  });

  document.getElementById('btn-new-project').addEventListener('click', () => {
    isReadOnly = false;
    state = createBlankProject();
    if (window.location.search.includes('share=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    renderAll();
    setStatus('Draf baru');
  });

  document.getElementById('btn-exit-share').addEventListener('click', () => {
    window.location.href = window.location.pathname;
  });

  document.getElementById('btn-save-project').addEventListener('click', async () => {
    if (isCloudConfigured) {
      await saveProjectToCloud();
    } else {
      saveCurrentLocal();
    }
  });

  document.getElementById('btn-delete-project').addEventListener('click', async () => {
    if (!confirm('Hapus proyek keputusan ini?')) return;
    if (isCloudConfigured && currentUser && state.savedInCloud) {
      const { error } = await sb.from('projects').delete().eq('id', state.project.id);
      if (error) { setAlert(`Gagal menghapus: ${error.message}`); return; }
      await loadCloudProjectsList();
    } else {
      const next = readLocalProjects().filter((x) => x.project.id !== state.project.id);
      writeLocalProjects(next);
      loadLocalOrSample();
    }
  });

  document.getElementById('btn-share-project').addEventListener('click', async () => {
    if (!isCloudConfigured) {
      setAlert('Untuk membuat link berbagi publik antar perangkat, hubungkan proyek ke Supabase di file js/config.js terlebih dahulu.');
      return;
    }
    if (!currentUser) {
      openAuthModal('Masuk ke akun Supabase dulu untuk mengaktifkan link berbagi publik.');
      return;
    }
    state.project.is_public = true;
    if (!state.project.share_code) {
      state.project.share_code = makeShareCode();
    }
    await saveProjectToCloud();
  });

  document.getElementById('btn-copy-share').addEventListener('click', async () => {
    const input = document.getElementById('share-url-input');
    try {
      await navigator.clipboard.writeText(input.value);
      setStatus('Link disalin!');
    } catch {
      input.select();
      document.execCommand('copy');
      setStatus('Link disalin!');
    }
  });

  document.getElementById('btn-disable-share').addEventListener('click', async () => {
    state.project.is_public = false;
    await saveProjectToCloud();
    setStatus('Link publik dimatikan');
  });

  document.getElementById('btn-add-criterion').addEventListener('click', () => {
    const newId = makeId();
    state.criteria.push({
      id: newId,
      name: `Kriteria ${state.criteria.length + 1}`,
      type: 'benefit',
      weight: 30,
      sort_order: state.criteria.length
    });
    state.alternatives.forEach((a) => {
      if (!state.scores[a.id]) state.scores[a.id] = {};
      state.scores[a.id][newId] = 5;
    });
    renderCriteriaList();
    renderMatrixTable();
    recalculateAndRenderResults();
    setStatus('Belum disimpan');
  });

  document.getElementById('btn-add-alternative').addEventListener('click', () => {
    const newId = makeId();
    state.alternatives.push({
      id: newId,
      name: `Alternatif ${state.alternatives.length + 1}`,
      notes: '',
      sort_order: state.alternatives.length
    });
    state.scores[newId] = {};
    state.criteria.forEach((c) => { state.scores[newId][c.id] = 5; });
    renderMatrixTable();
    recalculateAndRenderResults();
    setStatus('Belum disimpan');
  });

  document.getElementById('toggle-detail-btn').addEventListener('click', (e) => {
    const panel = document.getElementById('detail-panel');
    const isHidden = panel.classList.toggle('hidden');
    e.target.textContent = isHidden ? 'Tampilkan Detail' : 'Sembunyikan Detail';
  });

  // Auth Events
  document.getElementById('btn-open-auth').addEventListener('click', () => openAuthModal());
  document.getElementById('btn-close-auth').addEventListener('click', () => {
    document.getElementById('auth-modal').classList.add('hidden');
  });

  document.getElementById('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const msgEl = document.getElementById('auth-message');

    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) {
      msgEl.textContent = `Gagal masuk: ${error.message}`;
      msgEl.classList.remove('hidden');
      return;
    }
    document.getElementById('auth-modal').classList.add('hidden');
  });

  document.getElementById('btn-signup').addEventListener('click', async () => {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const msgEl = document.getElementById('auth-message');
    if (!email || password.length < 6) {
      msgEl.textContent = 'Isi email valid dan password minimal 6 karakter.';
      msgEl.classList.remove('hidden');
      return;
    }

    const { error } = await sb.auth.signUp({ email, password });
    if (error) {
      msgEl.textContent = `Gagal mendaftar: ${error.message}`;
      msgEl.classList.remove('hidden');
      return;
    }
    msgEl.textContent = 'Pendaftaran berhasil! Jika verifikasi email aktif, cek inbox email Anda sebelum masuk.';
    msgEl.classList.remove('hidden');
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await sb.auth.signOut();
  });
}