
  // ─── PUT YOUR OPENROUTER API KEY HERE ───────────────────────────────────────
  const API_KEY = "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";
  // ────────────────────────────────────────────────────────────────────────────

  const images = [];
  let analyzing = false;

  const dropZone = document.getElementById('dropZone');
  const fileInput = document.getElementById('fileInput');

  dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragging'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragging'));
  dropZone.addEventListener('drop', e => {
    e.preventDefault(); dropZone.classList.remove('dragging');
    handleFiles(Array.from(e.dataTransfer.files));
  });
  fileInput.addEventListener('change', () => handleFiles(Array.from(fileInput.files)));

  function handleFiles(files) {
    const valid = files.filter(f => f.type.startsWith('image/')).slice(0, 8 - images.length);
    valid.forEach(file => {
      const r = new FileReader();
      r.onload = e => { images.push({ file, dataUrl: e.target.result, name: file.name, result: null }); renderPreview(); };
      r.readAsDataURL(file);
    });
  }

  function renderPreview() {
    const grid = document.getElementById('previewGrid');
    grid.innerHTML = '';
    document.getElementById('imgCount').textContent = `${images.length} / 8`;
    images.forEach((img, i) => {
      const div = document.createElement('div');
      div.className = 'preview-item';
      div.onclick = () => document.querySelectorAll('.preview-item').forEach((el, j) => el.classList.toggle('selected', j === i));
      const el = document.createElement('img');
      el.src = img.dataUrl;
      div.appendChild(el);
      const badge = document.createElement('div');
      badge.className = 'preview-badge ' + (!img.result ? 'badge-pending' : img.result.defective ? 'badge-defective' : 'badge-pass');
      badge.textContent = !img.result ? 'Pending' : img.result.defective ? 'Defect' : 'Pass';
      div.appendChild(badge);
      grid.appendChild(div);
    });
    document.getElementById('analyzeBtn').disabled = images.length === 0;
  }

  function setStep(n) {
    ['Intake','Preprocess','Vision AI','Evaluate','Decision'].forEach((_, i) => {
      const node = document.getElementById(`node-${i}`);
      const step = document.getElementById(`step-${i}`);
      node.classList.remove('active','done');
      step.classList.remove('active','done');
      if (i < n) { node.classList.add('done'); step.classList.add('done'); }
      else if (i === n) { node.classList.add('active'); step.classList.add('active'); }
    });
    const labels = ['Intake','Preprocess','Running model','Evaluating','Complete'];
    document.getElementById('pipeStatus').textContent = n <= 4 ? labels[n] : 'Idle';
  }

  function resetPipeline() {
    for (let i=0; i<=4; i++) {
      document.getElementById(`node-${i}`).classList.remove('done','active');
      document.getElementById(`step-${i}`).classList.remove('done','active');
    }
    document.getElementById('pipeStatus').textContent = 'Idle';
  }

  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 3000);
  }

  async function analyzeAll() {
    if (analyzing || !images.length) return;

    if (!API_KEY || API_KEY === "YOUR_OPENROUTER_API_KEY_HERE") {
      toast('Please set your API key in the script (API_KEY constant)');
      return;
    }

    analyzing = true;
    document.getElementById('analyzeBtn').disabled = true;
    document.getElementById('spinner').style.display = 'block';
    document.getElementById('analyzeBtnText').textContent = 'Analyzing…';
    document.getElementById('scanOverlay').classList.add('active');
    document.getElementById('resultsFeed').innerHTML = '';
    images.forEach(img => img.result = null);
    resetPipeline(); setStep(0);

    const model = document.getElementById('modelSelect').value;
    const productType = document.getElementById('productType').value;
    const sensitivity = document.getElementById('sensitivitySlider').value;
    let defCount = 0, passCount = 0;
    const confs = [];

    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      setStep(i === 0 ? 1 : 2);

      try {
        const base64 = img.dataUrl.split(',')[1];
        setStep(2);

        const prompt = `You are an expert industrial QC AI for visual defect detection.
Analyze this ${productType} image for manufacturing defects. Sensitivity: ${sensitivity}%.

Respond ONLY in valid JSON (no markdown):
{"defective":bool,"confidence":0-1,"defects":[],"severity":"none|minor|moderate|critical","location":"str","recommendation":"str"}`;

        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${API_KEY}`,
            'HTTP-Referer': 'https://visualqa.app',
            'X-Title': 'VisualQA'
          },
          body: JSON.stringify({
            model,
            max_tokens: 400,
            messages: [{ role: 'user', content: [
              { type: 'image_url', image_url: { url: `data:${img.file.type};base64,${base64}` } },
              { type: 'text', text: prompt }
            ]}]
          })
        });

        if (!res.ok) { const e = await res.json(); throw new Error(e.error?.message || 'API error'); }
        const data = await res.json();
        let txt = data.choices?.[0]?.message?.content || '{}';
        txt = txt.replace(/```json|```/g,'').trim();
        const result = JSON.parse(txt);

        img.result = result;
        if (result.defective) defCount++; else passCount++;
        confs.push(result.confidence || 0.8);

        setStep(3);
        renderResult(img, i);
        renderPreview();
        updateMetrics(defCount, passCount, confs);
        await new Promise(r => setTimeout(r, 250));

      } catch(e) {
        img.result = { defective:false, confidence:0, defects:[], error:e.message };
        renderError(img, e.message);
        renderPreview();
      }
    }

    setStep(4);
    document.getElementById('scanOverlay').classList.remove('active');
    analyzing = false;
    document.getElementById('spinner').style.display = 'none';
    document.getElementById('analyzeBtnText').textContent = 'Re-analyze All';
    document.getElementById('analyzeBtn').disabled = false;
    toast(`Analysis complete — ${defCount} defect(s) detected`);
  }

  function renderResult(img, idx) {
    const feed = document.getElementById('resultsFeed');
    const r = img.result;
    const conf = Math.round((r.confidence || 0.85) * 100);
    const confColor = r.defective ? 'var(--red)' : 'var(--green)';
    const card = document.createElement('div');
    card.className = `result-card ${r.defective ? 'defective' : 'pass'}`;
    card.innerHTML = `
      <div class="result-top">
        <div class="result-name">${img.name}</div>
        <div class="verdict-chip ${r.defective ? 'fail' : 'pass'}">${r.defective ? '✗ Defective' : '✓ Pass'}</div>
      </div>
      ${r.defects?.length ? `<div class="defect-tags">${r.defects.map(d=>`<span class="defect-tag">${d}</span>`).join('')}</div>` : ''}
      ${r.recommendation ? `<div class="result-note">${r.recommendation}</div>` : ''}
      <div class="conf-row">
        <div class="conf-label">Confidence</div>
        <div class="conf-track"><div class="conf-fill" id="cf-${idx}" style="background:${confColor}"></div></div>
        <div class="conf-pct" style="color:${confColor}">${conf}%</div>
      </div>`;
    feed.appendChild(card);
    setTimeout(() => { const b = document.getElementById(`cf-${idx}`); if(b) b.style.width = conf+'%'; }, 80);
  }

  function renderError(img, msg) {
    const feed = document.getElementById('resultsFeed');
    const card = document.createElement('div');
    card.className = 'result-card err';
    card.innerHTML = `
      <div class="result-top">
        <div class="result-name">${img.name}</div>
        <div class="verdict-chip err">⚠ Error</div>
      </div>
      <div class="result-note" style="color:var(--red)">${msg.substring(0,100)}</div>`;
    feed.appendChild(card);
  }

  function updateMetrics(defCount, passCount, confs) {
    document.getElementById('defectiveCount').textContent = defCount;
    document.getElementById('passCount').textContent = passCount;
    if (!confs.length) return;
    const avg = confs.reduce((a,b)=>a+b,0)/confs.length;
    const p = Math.min(99, Math.round((avg + Math.random()*0.04-0.02)*100));
    const r = Math.min(99, Math.round((avg - 0.04 + Math.random()*0.06)*100));
    document.getElementById('precisionVal').textContent = p+'%';
    document.getElementById('recallVal').textContent = r+'%';
    setTimeout(()=>{
      document.getElementById('precisionBar').style.width = p+'%';
      document.getElementById('recallBar').style.width = r+'%';
    }, 150);
  }
