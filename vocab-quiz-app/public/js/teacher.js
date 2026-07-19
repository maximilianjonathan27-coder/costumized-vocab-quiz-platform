document.addEventListener('DOMContentLoaded', () => {
  let currentSets = [];
  let charts = {};

  // 标签切换
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      const panelId = tab.dataset.tab;
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      document.getElementById(`tab-${panelId}`).classList.add('active');
      if (panelId === 'sets') loadSets();
      else if (panelId === 'publish') loadPublish();
      else if (panelId === 'students') loadStudents();
      else if (panelId === 'report') populateStudentSelect();
      else if (panelId === 'settings') loadSettings();
    });
  });

  // ---------- 题库 ----------
  document.getElementById('add-word-entry').addEventListener('click', () => {
    const container = document.getElementById('manual-words-container');
    const div = document.createElement('div');
    div.className = 'word-entry';
    div.innerHTML = `
      <input type="text" placeholder="Word" class="word">
      <input type="text" placeholder="Simple definition" class="def">
      <input type="text" placeholder="3 distractors (comma)" class="dist">
      <textarea placeholder="Example sentences" rows="2"></textarea>
      <input type="text" placeholder="Fill‑blank sentence with (base)" class="fill">
      <input type="text" placeholder="Correct grammatical answer" class="fill-answer">
      <input type="text" placeholder="Detailed dictionary definition" class="detail">
    `;
    container.appendChild(div);
  });

  document.getElementById('save-manual-set').addEventListener('click', async () => {
    const name = document.getElementById('set-name-manual').value.trim();
    if (!name) return alert('Set name required');
    const entries = document.querySelectorAll('.word-entry');
    const words = [];
    entries.forEach(e => {
      const word = e.querySelector('.word').value.trim();
      if (!word) return;
      words.push({
        word,
        definition: e.querySelector('.def').value.trim(),
        defDistractors: e.querySelector('.dist').value.split(',').map(s => s.trim()).filter(Boolean),
        wordDistractors: [],
        sentences: e.querySelector('textarea').value.split('\n').filter(Boolean),
        fillBlank: e.querySelector('.fill').value.trim(),
        fillAnswer: e.querySelector('.fill-answer').value.trim(),
        detailedDefinition: e.querySelector('.detail').value.trim()
      });
    });
    if (words.length === 0) return alert('No words');
    try {
      const res = await fetch('/api/sets/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, words })
      });
      if (!res.ok) throw (await res.json()).error;
      alert('Set created');
      document.getElementById('set-name-manual').value = '';
      document.getElementById('manual-words-container').innerHTML = `
        <div class="word-entry">
          <input type="text" placeholder="Word" class="word">
          <input type="text" placeholder="Simple definition" class="def">
          <input type="text" placeholder="3 distractors (comma)" class="dist">
          <textarea placeholder="Example sentences" rows="2"></textarea>
          <input type="text" placeholder="Fill‑blank sentence with (base)" class="fill">
          <input type="text" placeholder="Correct grammatical answer" class="fill-answer">
          <input type="text" placeholder="Detailed dictionary definition" class="detail">
        </div>`;
      loadSets();
    } catch (err) { alert('Error: ' + err); }
  });

  document.getElementById('bulk-gen-btn').addEventListener('click', async () => {
    const name = document.getElementById('set-name-ai').value.trim();
    const raw = document.getElementById('word-list').value;
    const wordList = raw.split(/[\n,]+/).map(w => w.trim()).filter(Boolean);
    if (!name || wordList.length === 0) return alert('Set name and word list required');
    const btn = document.getElementById('bulk-gen-btn');
    btn.disabled = true; btn.textContent = 'Generating...';
    document.getElementById('gen-status').textContent = '';
    try {
      const res = await fetch('/api/sets/bulk-generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, words: wordList })
      });
      const data = await res.json();
      if (!res.ok) throw data.error;
      document.getElementById('gen-status').textContent = `Created "${name}" with ${data.count} words.`;
      loadSets();
    } catch (err) {
      document.getElementById('gen-status').textContent = 'Error: ' + (typeof err === 'string' ? err : err.message);
    } finally {
      btn.disabled = false; btn.textContent = 'Generate & Save';
    }
  });

  async function loadSets() {
    try {
      const res = await fetch('/api/sets');
      currentSets = await res.json();
      const ul = document.getElementById('sets-list');
      ul.innerHTML = currentSets.map(s => `
        <li><span><strong>${s.name}</strong> (${s.count} words)</span>
          <button class="btn-outline delete-set" data-id="${s.id}" style="padding:0.3rem 0.8rem;">Delete</button>
        </li>`).join('');
      document.querySelectorAll('.delete-set').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (!confirm('Delete this set?')) return;
          await fetch(`/api/sets/${btn.dataset.id}`, { method: 'DELETE' });
          loadSets();
        });
      });
    } catch (e) { console.error(e); }
  }

  // ---------- 发布（核心修复） ----------
  async function loadPublish() {
    try {
      const [setsRes, pubRes] = await Promise.all([
        fetch('/api/sets'),
        fetch('/api/settings/published')
      ]);
      const allSets = await setsRes.json();
      const published = await pubRes.json();
      const container = document.getElementById('publish-checkboxes');
      container.innerHTML = allSets.map(s => `
        <label style="display:block; margin-bottom:0.5rem;">
          <input type="checkbox" value="${s.id}" ${published.includes(s.id) ? 'checked' : ''}>
          ${s.name} (${s.count} words)
        </label>
      `).join('');
    } catch (err) {
      console.error('Failed to load publish data', err);
    }
  }

  // 只绑定一次，避免多次绑定
  document.getElementById('save-publish').addEventListener('click', async () => {
    const checkboxes = document.querySelectorAll('#publish-checkboxes input[type="checkbox"]');
    const ids = Array.from(checkboxes).filter(c => c.checked).map(c => c.value);
    await fetch('/api/settings/publish/bulk', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publishedSets: ids })
    });
    alert('Published sets updated.');
  });

  // ---------- 学生概览 ----------
  async function loadStudents() {
    const res = await fetch('/api/students');
    const students = await res.json();
    const tbody = document.querySelector('#students-table tbody');
    tbody.innerHTML = students.map(s => `
      <tr><td>${s.name}</td><td>${s.accuracy}%</td><td>${Math.round(s.totalTime/60)}</td><td>${s.completedQuizzes}</td><td>${s.masteredWords}</td></tr>
    `).join('');
  }

  // ---------- 家长报告 ----------
  async function populateStudentSelect() {
    const res = await fetch('/api/students');
    const students = await res.json();
    const select = document.getElementById('student-select');
    select.innerHTML = '<option value="">-- Choose --</option>' + students.map(s => `<option>${s.name}</option>`).join('');
  }

  document.getElementById('gen-report-btn').addEventListener('click', async () => {
    const name = document.getElementById('student-select').value;
    if (!name) return;
    const container = document.getElementById('report-container');
    container.style.display = 'none';
    try {
      const res = await fetch(`/api/report/${encodeURIComponent(name)}`);
      if (!res.ok) throw (await res.json()).error;
      const data = await res.json();
      renderReport(data);
      container.style.display = 'block';
    } catch (err) { alert('Error: ' + err); }
  });

  function renderReport(data) {
    document.getElementById('report-container').innerHTML = `
      <h2>Report: ${data.name}</h2>
      <div class="metric-cards">
        <div class="metric"><div class="value">${data.overallAccuracy}%</div>Accuracy</div>
        <div class="metric"><div class="value">${Math.round(data.totalTime/60)} min</div>Total Time</div>
        <div class="metric"><div class="value">${data.completedQuizzes}</div>Quizzes</div>
        <div class="metric"><div class="value">${data.masteredCount}</div>Mastered</div>
        <div class="metric"><div class="value">${data.avgStay}s</div>Avg Time/Word</div>
      </div>
      <div class="charts-row">
        <div class="chart-box"><canvas id="trendChart"></canvas></div>
        <div class="chart-box"><canvas id="pieChart"></canvas></div>
      </div>
      <div class="chart-box"><canvas id="masteryBarChart"></canvas></div>
      <div class="advice-box"><strong>Advice:</strong> ${data.advice}</div>
      <div class="report-actions">
        <button id="export-pdf" class="btn">Export PDF</button>
        <button id="copy-link" class="btn">Copy Share Link</button>
      </div>`;
    // 销毁旧图表
    Object.values(charts).forEach(c => c.destroy());
    charts = {};
    const ctx1 = document.getElementById('trendChart').getContext('2d');
    charts.trend = new Chart(ctx1, {
      type: 'line',
      data: { labels: data.dailyLabels, datasets: [{ label: 'Accuracy %', data: data.dailyAccuracy, borderColor: '#5b7fa5' }] }
    });
    const ctx2 = document.getElementById('pieChart').getContext('2d');
    charts.pie = new Chart(ctx2, {
      type: 'pie',
      data: { labels: ['Def Errors', 'Fill Errors'], datasets: [{ data: [data.errorPie.definitionErrors, data.errorPie.fillBlankErrors], backgroundColor: ['#f59e0b','#ef4444'] }] }
    });
    const ctx3 = document.getElementById('masteryBarChart').getContext('2d');
    charts.bar = new Chart(ctx3, {
      type: 'bar',
      data: { labels: ['Mastered', 'Consolidating', 'Weak'], datasets: [{ data: [data.mastery.fullyMastered, data.mastery.needConsolidation, data.mastery.weak], backgroundColor: ['#22c55e','#f59e0b','#ef4444'] }] }
    });
    document.getElementById('export-pdf').addEventListener('click', () => {
      html2pdf().set({ margin: 0.5, filename: 'report.pdf' }).from(document.getElementById('report-container')).save();
    });
    document.getElementById('copy-link').addEventListener('click', () => {
      const link = `${location.origin}/report?student=${encodeURIComponent(data.name)}`;
      navigator.clipboard.writeText(link).then(() => alert('Link copied!'));
    });
  }

  // ---------- 设置 ----------
  async function loadSettings() {
    const res = await fetch('/api/settings');
    const s = await res.json();
    document.getElementById('api-key-input').value = s.apiKey;
    document.getElementById('gen-count').textContent = s.generationCount;
  }
  document.getElementById('save-settings').addEventListener('click', async () => {
    const key = document.getElementById('api-key-input').value.trim();
    if (!key) return alert('Enter API key');
    await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: key })
    });
    alert('Saved');
  });

  // 初始加载
  loadSets();
  loadSettings();
});