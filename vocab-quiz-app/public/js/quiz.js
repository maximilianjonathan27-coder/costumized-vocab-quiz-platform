document.addEventListener('DOMContentLoaded', () => {
  let currentSetId, currentWords = [], currentIndex = 0;
  let results = [], startTime, wordStartTime, studentName = '';

  const regDiv = document.getElementById('registration');
  const todoDiv = document.getElementById('todo-section');
  const nameInput = document.getElementById('student-name');
  const enterBtn = document.getElementById('enter-btn');

  enterBtn.addEventListener('click', async () => {
    studentName = nameInput.value.trim();
    if (!studentName) return alert('Please enter your name');
    // 隐藏输入，显示待办
    nameInput.style.display = 'none';
    enterBtn.style.display = 'none';
    todoDiv.style.display = 'block';
    todoDiv.innerHTML = '<p>Loading your tasks...</p>';

    try {
      const [setsRes, studentRes] = await Promise.all([
        fetch('/api/student/sets'),
        fetch(`/api/student/${encodeURIComponent(studentName)}`)
      ]);
      const sets = await setsRes.json();
      let completed = [];
      if (studentRes.ok) {
        const stu = await studentRes.json();
        completed = stu.completedSets || [];
      }
      const pending = sets.filter(s => !completed.includes(s.id));
      if (pending.length === 0) {
        todoDiv.innerHTML = '<p>🎉 All assigned quizzes completed!</p>';
      } else {
        todoDiv.innerHTML = '<ul class="list">' + pending.map(s =>
          `<li><button class="btn start-quiz-btn" data-id="${s.id}" data-name="${s.name}">${s.name} (${s.count} words)</button></li>`
        ).join('') + '</ul>';
        document.querySelectorAll('.start-quiz-btn').forEach(btn => {
          btn.addEventListener('click', () => startQuiz(btn.dataset.id, btn.dataset.name));
        });
      }
    } catch (err) {
      todoDiv.innerHTML = '<p>Error loading tasks. Please try again.</p>';
    }
  });

  async function startQuiz(setId, setName) {
    currentSetId = setId;
    try {
      const res = await fetch(`/api/student/sets/${setId}/words`);
      const data = await res.json();
      currentWords = data.words;
      results = [];
      currentIndex = 0;
      startTime = Date.now();
      document.getElementById('registration').style.display = 'none';
      document.getElementById('quiz-area').style.display = 'block';
      showWord();
    } catch (err) {
      alert('Failed to start quiz.');
    }
  }

  function showWord() {
    if (currentIndex >= currentWords.length) return finishQuiz();
    const word = currentWords[currentIndex];
    wordStartTime = Date.now();
    document.getElementById('step1').style.display = 'block';
    document.getElementById('step2').style.display = 'none';
    document.getElementById('step3').style.display = 'none';
    document.getElementById('quiz-progress').textContent = `Word ${currentIndex+1} / ${currentWords.length}`;

    const type = Math.random() < 0.5 ? 'word-to-def' : 'def-to-word';
    const prompt = document.getElementById('question-prompt');
    const choicesDiv = document.getElementById('choices');
    choicesDiv.innerHTML = '';

    if (type === 'word-to-def') {
      prompt.innerHTML = `What is the definition of <strong>${word.word}</strong>?`;
      let opts = [word.definition, ...(word.defDistractors || [])].sort(() => Math.random() - 0.5);
      opts.forEach(opt => {
        const btn = document.createElement('button');
        btn.className = 'choice-btn';
        btn.textContent = opt;
        btn.addEventListener('click', () => handleChoice(btn, opt === word.definition));
        choicesDiv.appendChild(btn);
      });
    } else {
      prompt.innerHTML = `Which word means: <strong>${word.definition}</strong>?`;
      let opts = [word.word, ...(word.wordDistractors || [])].sort(() => Math.random() - 0.5);
      opts.forEach(opt => {
        const btn = document.createElement('button');
        btn.className = 'choice-btn';
        btn.textContent = opt;
        btn.addEventListener('click', () => handleChoice(btn, opt === word.word));
        choicesDiv.appendChild(btn);
      });
    }
  }

  function handleChoice(btn, isCorrect) {
    const allBtns = document.querySelectorAll('#choices .choice-btn');
    allBtns.forEach(b => b.disabled = true);
    const stay = (Date.now() - wordStartTime) / 1000;
    if (isCorrect) {
      btn.classList.add('correct');
      document.getElementById('step1-feedback').textContent = '✓ Correct!';
    } else {
      btn.classList.add('wrong');
      document.getElementById('step1-feedback').textContent = '✗ Incorrect';
      // 高亮正确选项
      const correctText = currentWords[currentIndex].definition;
      allBtns.forEach(b => {
        if (b.textContent === correctText || b.textContent === currentWords[currentIndex].word) {
          b.classList.add('correct');
        }
      });
    }
    results[currentIndex] = { word: currentWords[currentIndex].word, definitionCorrect: isCorrect, wordStayTime: stay };
    setTimeout(showStep2, 1200);
  }

  function showStep2() {
    const word = currentWords[currentIndex];
    document.getElementById('step1').style.display = 'none';
    document.getElementById('step2').style.display = 'block';
    document.getElementById('review-word').textContent = word.word;
    document.getElementById('review-def').textContent = word.definition;
    document.getElementById('review-detail').innerHTML = `<p><strong>Detailed:</strong> ${word.detailedDefinition || word.definition}</p>`;
    document.getElementById('review-sentences').innerHTML = word.sentences.map(s => `<li>${s}</li>`).join('');
    enableWordClick();
    document.getElementById('next-to-step3').onclick = showStep3;
  }

  function enableWordClick() {
    document.querySelectorAll('#review-sentences li, #review-detail, #review-def').forEach(el => {
      el.style.cursor = 'pointer';
      el.addEventListener('click', async (e) => {
        const sel = window.getSelection().toString().trim();
        if (!sel || sel.split(' ').length > 1) return;
        const popup = document.getElementById('dict-popup');
        try {
          const res = await fetch(`/api/dictionary/${encodeURIComponent(sel)}`);
          if (!res.ok) throw new Error();
          const data = await res.json();
          const entry = data[0];
          popup.innerHTML = `<strong>${entry.word}</strong> (${entry.meanings[0].partOfSpeech})<br>
            <em>${entry.meanings[0].definitions[0].definition}</em><br>
            <small>${entry.meanings[0].definitions[0].example || ''}</small>`;
          popup.style.display = 'block';
          popup.style.left = e.clientX + 'px';
          popup.style.top = (e.clientY - 40) + 'px';
          setTimeout(() => popup.style.display = 'none', 4000);
        } catch {
          popup.innerHTML = 'Definition not found.';
          popup.style.display = 'block';
          setTimeout(() => popup.style.display = 'none', 2000);
        }
      });
    });
  }

  function showStep3() {
    const word = currentWords[currentIndex];
    document.getElementById('step2').style.display = 'none';
    document.getElementById('step3').style.display = 'block';
    document.getElementById('fill-sentence').innerHTML = word.fillBlank.replace('______', '<span style="border-bottom:2px dashed #5b7fa5;">______</span>');
    document.getElementById('fill-input').value = '';
    document.getElementById('step3-feedback').textContent = '';
    document.getElementById('submit-fill').onclick = () => {
      const ans = document.getElementById('fill-input').value.trim();
      const correct = word.fillAnswer || word.word;
      const ok = ans.toLowerCase() === correct.toLowerCase();
      document.getElementById('step3-feedback').textContent = ok ? '✓ Correct!' : `✗ Correct form: "${correct}"`;
      results[currentIndex].fillBlankCorrect = ok;
      document.getElementById('submit-fill').disabled = true;
      setTimeout(() => {
        currentIndex++;
        document.getElementById('submit-fill').disabled = false;
        showWord();
      }, 1500);
    };
  }

  async function finishQuiz() {
    document.getElementById('quiz-area').style.display = 'none';
    document.getElementById('quiz-complete').style.display = 'block';
    const totalSec = Math.round((Date.now() - startTime) / 1000);
    const totalQ = results.length * 2;
    const correct = results.reduce((s, r) => s + (r.definitionCorrect?1:0) + (r.fillBlankCorrect?1:0), 0);
    document.getElementById('final-accuracy').textContent = Math.round((correct / totalQ) * 100);
    try {
      await fetch('/api/quiz-result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentName, setId: currentSetId, results, totalTimeSec: totalSec })
      });
    } catch (e) { console.error('Failed to save result'); }
  }
});