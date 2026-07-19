const express = require('express');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const DATA_DIR = path.join(__dirname, 'data');
const SETS_FILE = path.join(DATA_DIR, 'vocab_sets.json');
const STUDENTS_FILE = path.join(DATA_DIR, 'students.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(SETS_FILE)) fs.writeFileSync(SETS_FILE, '[]');
if (!fs.existsSync(STUDENTS_FILE)) fs.writeFileSync(STUDENTS_FILE, '[]');
if (!fs.existsSync(SETTINGS_FILE)) {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify({
    apiKey: 'sk-05954a7b270e42d682b3b7446e5e865c',
    generationCount: 0,
    publishedSets: []
  }, null, 2));
}

const readJSON = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const writeJSON = (f, d) => fs.writeFileSync(f, JSON.stringify(d, null, 2));

// ----- 字典查询 -----
app.get('/api/dictionary/:word', async (req, res) => {
  try {
    const resp = await axios.get(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(req.params.word)}`,
      { timeout: 5000 }
    );
    res.json(resp.data);
  } catch {
    res.status(404).json({ error: 'Not found' });
  }
});

// ----- 题库 CRUD -----
app.get('/api/sets', (req, res) => {
  const sets = readJSON(SETS_FILE);
  res.json(sets.map(s => ({ id: s.id, name: s.name, count: s.words.length, createdAt: s.createdAt })));
});

app.get('/api/sets/:id', (req, res) => {
  const set = readJSON(SETS_FILE).find(s => s.id === req.params.id);
  if (!set) return res.status(404).json({ error: 'Not found' });
  res.json(set);
});

app.post('/api/sets/manual', (req, res) => {
  try {
    const { name, words } = req.body;
    if (!name || !Array.isArray(words) || words.length === 0)
      return res.status(400).json({ error: 'Invalid data' });
    const sets = readJSON(SETS_FILE);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    sets.push({ id, name, createdAt: new Date().toISOString(), words });
    writeJSON(SETS_FILE, sets);
    res.json({ id, name });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/sets/:id', (req, res) => {
  let sets = readJSON(SETS_FILE);
  const len = sets.length;
  sets = sets.filter(s => s.id !== req.params.id);
  if (sets.length === len) return res.status(404).json({ error: 'Not found' });
  writeJSON(SETS_FILE, sets);
  res.json({ success: true });
});

// ----- AI 批量生成（混淆性增强） -----
app.post('/api/sets/bulk-generate', async (req, res) => {
  try {
    const { name, words: rawWords } = req.body;
    if (!name || !Array.isArray(rawWords) || rawWords.length === 0)
      return res.status(400).json({ error: 'Invalid data' });

    const settings = readJSON(SETTINGS_FILE);
    if (!settings.apiKey) throw new Error('API key not configured');

    const prompt = `Generate a vocabulary quiz for these words: ${JSON.stringify(rawWords)}.
For each word, create a JSON object with:
- "word": the word itself
- "definition": a clear, simple English definition (max 10 words, basic vocabulary)
- "defDistractors": 3 incorrect definitions, each in simple English, of similar length (±2 words). They must sound plausible but be definitely wrong; avoid obvious keyword matches.
- "wordDistractors": 3 incorrect words that are similar in spelling, sound, or meaning, making it hard to guess. Use common words students might confuse.
- "sentences": 2 natural example sentences.
- "fillBlank": a sentence with a blank "______" and the word's base form in parentheses immediately after (e.g., "She ______ (go) to school."). The student must fill the blank with the correct grammatical form (tense, plural, etc.). Provide the correct answer as "fillAnswer".
- "detailedDefinition": a comprehensive dictionary-style definition with part of speech and usage note.

Return ONLY a JSON array, no extra text.`;

    const response = await axios.post('https://api.deepseek.com/v1/chat/completions', {
      model: 'deepseek-chat',
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.8,
      max_tokens: 8000
    }, {
      headers: { 'Authorization': `Bearer ${settings.apiKey}`, 'Content-Type': 'application/json' },
      timeout: 60000
    });

    let content = response.data.choices[0].message.content.trim();
    if (content.startsWith('```json')) content = content.slice(7, -3).trim();
    else if (content.startsWith('```')) content = content.slice(3, -3).trim();
    const generated = JSON.parse(content);
    if (!Array.isArray(generated)) throw new Error('Invalid AI response');

    const sets = readJSON(SETS_FILE);
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    sets.push({ id, name, createdAt: new Date().toISOString(), words: generated });
    writeJSON(SETS_FILE, sets);

    settings.generationCount += 1;
    writeJSON(SETTINGS_FILE, settings);
    res.json({ id, name, count: generated.length });
  } catch (e) {
    console.error(e);
    if (e.response?.status === 401) return res.status(401).json({ error: 'Invalid API key' });
    if (e.response?.status === 429) return res.status(429).json({ error: 'Quota exceeded' });
    if (e.code === 'ECONNABORTED') return res.status(504).json({ error: 'Timeout' });
    res.status(500).json({ error: e.message });
  }
});

// ----- 发布管理 -----
app.get('/api/settings/published', (req, res) => {
  const settings = readJSON(SETTINGS_FILE);
  res.json(settings.publishedSets || []);
});

app.put('/api/settings/publish/bulk', (req, res) => {
  const { publishedSets } = req.body;
  if (!Array.isArray(publishedSets)) return res.status(400).json({ error: 'Invalid' });
  const settings = readJSON(SETTINGS_FILE);
  settings.publishedSets = publishedSets;
  writeJSON(SETTINGS_FILE, settings);
  res.json({ success: true });
});

// ----- 学生端（注意路由顺序）-----
// 必须先定义 /student/sets，再定义 /student/:name
app.get('/api/student/sets', (req, res) => {
  const settings = readJSON(SETTINGS_FILE);
  const pubIds = settings.publishedSets || [];
  const all = readJSON(SETS_FILE);
  const published = all.filter(s => pubIds.includes(s.id));
  res.json(published.map(s => ({ id: s.id, name: s.name, count: s.words.length })));
});

app.get('/api/student/sets/:id/words', (req, res) => {
  const set = readJSON(SETS_FILE).find(s => s.id === req.params.id);
  if (!set) return res.status(404).json({ error: 'Not found' });
  const words = [...set.words];
  for (let i = words.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [words[i], words[j]] = [words[j], words[i]];
  }
  res.json({ id: set.id, name: set.name, words });
});

// 学生个人记录（用于获取已完成列表）
app.get('/api/student/:name', (req, res) => {
  const students = readJSON(STUDENTS_FILE);
  const student = students.find(s => s.nameLower === req.params.name.toLowerCase());
  if (!student) return res.status(404).json({ error: 'Student not found' });
  res.json(student);
});

// 学生列表（概览）
app.get('/api/students', (req, res) => {
  const students = readJSON(STUDENTS_FILE);
  res.json(students.map(s => ({
    name: s.name,
    accuracy: s.totalQuestions ? Math.round((s.totalCorrect / s.totalQuestions) * 100) : 0,
    totalTime: s.totalTime,
    completedQuizzes: s.completedQuizzes,
    masteredWords: s.masteredWords.length
  })));
});

// 提交测验结果
app.post('/api/quiz-result', (req, res) => {
  try {
    const { studentName, setId, results, totalTimeSec } = req.body;
    if (!studentName || !setId || !Array.isArray(results) || results.length === 0)
      return res.status(400).json({ error: 'Missing data' });

    let students = readJSON(STUDENTS_FILE);
    let student = students.find(s => s.nameLower === studentName.toLowerCase());
    if (!student) {
      student = {
        name: studentName,
        nameLower: studentName.toLowerCase(),
        totalQuestions: 0,
        totalCorrect: 0,
        totalTime: 0,
        completedQuizzes: 0,
        masteredWords: [],
        attemptedWords: [],
        quizHistory: [],
        completedSets: [],
        dailyStats: {}
      };
      students.push(student);
    }

    let correct = 0, defErrs = 0, fillErrs = 0;
    const newlyMastered = [];
    const today = new Date().toISOString().slice(0,10);
    if (!student.dailyStats) student.dailyStats = {};
    if (!student.dailyStats[today]) student.dailyStats[today] = { time:0, correct:0, total:0 };

    results.forEach(r => {
      if (r.definitionCorrect) correct++; else defErrs++;
      if (r.fillBlankCorrect) correct++; else fillErrs++;
      const wLower = r.word.toLowerCase();
      if (!student.attemptedWords.includes(wLower)) student.attemptedWords.push(wLower);
      if (r.definitionCorrect && r.fillBlankCorrect && !student.masteredWords.includes(wLower)) {
        student.masteredWords.push(wLower);
        newlyMastered.push(r.word);
      }
      if (r.wordStayTime) {
        student[`stay_${wLower}`] = (student[`stay_${wLower}`] || 0) + r.wordStayTime;
      }
    });

    student.totalQuestions += results.length * 2;
    student.totalCorrect += correct;
    student.totalTime += totalTimeSec;
    student.completedQuizzes += 1;
    student.dailyStats[today].time += totalTimeSec;
    student.dailyStats[today].correct += correct;
    student.dailyStats[today].total += results.length * 2;

    student.quizHistory.push({
      date: new Date().toISOString(),
      setId,
      accuracy: Math.round((correct / (results.length * 2)) * 100),
      definitionErrors: defErrs,
      fillBlankErrors: fillErrs,
      masteredGained: newlyMastered
    });

    if (!student.completedSets.includes(setId)) student.completedSets.push(setId);
    writeJSON(STUDENTS_FILE, students);
    res.json({ message: 'Saved', accuracy: student.quizHistory.slice(-1)[0].accuracy });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// ----- 家长报告 -----
app.get('/api/report/:name', (req, res) => {
  try {
    const students = readJSON(STUDENTS_FILE);
    const student = students.find(s => s.nameLower === req.params.name.toLowerCase());
    if (!student) return res.status(404).json({ error: 'Student not found' });

    const overallAccuracy = student.totalQuestions
      ? Math.round((student.totalCorrect / student.totalQuestions) * 100) : 0;
    const totalTime = student.totalTime;
    const completedQuizzes = student.completedQuizzes;
    const masteredCount = student.masteredWords.length;

    const stayKeys = Object.keys(student).filter(k => k.startsWith('stay_'));
    const avgStay = stayKeys.length ? (stayKeys.reduce((s,k) => s + student[k], 0) / stayKeys.length).toFixed(1) : '0.0';

    const dailyEntries = Object.entries(student.dailyStats || {}).sort();
    const recent = dailyEntries.slice(-14);
    const dailyLabels = recent.map(e => e[0]);
    const dailyAccuracy = recent.map(e => e[1].total ? Math.round((e[1].correct / e[1].total) * 100) : 0);

    const latest = student.quizHistory.length ? student.quizHistory[student.quizHistory.length-1] : null;
    const errorPie = latest
      ? { definitionErrors: latest.definitionErrors, fillBlankErrors: latest.fillBlankErrors }
      : { definitionErrors: 0, fillBlankErrors: 0 };

    const allSets = readJSON(SETS_FILE);
    const uniqueWords = new Set();
    allSets.forEach(s => s.words.forEach(w => uniqueWords.add(w.word.toLowerCase())));
    const totalUnique = uniqueWords.size;
    const fully = student.masteredWords.length;
    const need = student.attemptedWords.filter(w => !student.masteredWords.includes(w)).length;
    const weak = Math.max(0, totalUnique - fully - need);

    let advice = '';
    if (overallAccuracy < 60) advice += 'Focus on basic meanings. Use review cards after each question. ';
    else if (overallAccuracy < 80) advice += 'Good progress! Pay attention to grammar fill-in-the-blanks. ';
    else advice += 'Excellent! Keep challenging yourself. ';
    if (student.completedSets.length < 2) advice += 'Complete more quiz sets to build routine.';

    res.json({
      name: student.name,
      overallAccuracy, totalTime, completedQuizzes, masteredCount, avgStay,
      dailyLabels, dailyAccuracy, errorPie,
      mastery: { fullyMastered: fully, needConsolidation: need, weak },
      advice
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// 设置
app.get('/api/settings', (req, res) => res.json(readJSON(SETTINGS_FILE)));
app.put('/api/settings', (req, res) => {
  const { apiKey } = req.body;
  if (!apiKey) return res.status(400).json({ error: 'API key required' });
  const settings = readJSON(SETTINGS_FILE);
  settings.apiKey = apiKey;
  writeJSON(SETTINGS_FILE, settings);
  res.json({ message: 'Updated' });
});

app.get('/', (req, res) => res.redirect('/quiz'));
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));