const API_BASE = 'http://127.0.0.1:5000';

const els = {
  query: document.getElementById('queryFile'),
  subject: document.getElementById('subjectFile'),
  evalue: document.getElementById('evalue'),
  wordSize: document.getElementById('wordSize'),
  maxTargets: document.getElementById('maxTargets'),
  seg: document.getElementById('segFilter'),
  runBtn: document.getElementById('runBlastBtn'),
  status: document.getElementById('blastStatus'),
  summary: document.getElementById('blastSummary'),
  result: document.getElementById('blastResult'),
  tbody: document.getElementById('blastTbody')
};

els.runBtn.addEventListener('click', async () => {
  if (!els.query.files[0] || !els.subject.files[0]) {
    els.status.textContent = '请同时选择查询序列和参考库文件';
    return;
  }

  const formData = new FormData();
  formData.append('query', els.query.files[0]);
  formData.append('subject', els.subject.files[0]);
  formData.append('evalue', els.evalue.value);
  formData.append('word_size', els.wordSize.value);
  formData.append('max_target_seqs', els.maxTargets.value);
  formData.append('seg', els.seg.value);

  els.runBtn.disabled = true;
  els.status.textContent = '正在运行 makeblastdb + blastp，请稍候（可能需要几十秒）...';
  els.summary.classList.add('hidden');
  els.result.classList.add('hidden');

  try {
    const res = await fetch(`${API_BASE}/api/blast`, {
      method: 'POST',
      body: formData
    });
    const data = await res.json();

    if (!res.ok) {
      els.status.textContent = `错误：${data.error || '请求失败'}${data.detail ? ' — ' + data.detail : ''}`;
      return;
    }

    // 汇总
    document.getElementById('sumHits').textContent = data.summary.total_hits;
    document.getElementById('sumQueries').textContent = data.summary.unique_query;
    document.getElementById('sumSubjects').textContent = data.summary.unique_subject;
    document.getElementById('sumBest').textContent =
      data.summary.best_hit ? data.summary.best_hit.evalue : '-';

    // 表格
    els.tbody.innerHTML = '';
    data.hits.forEach(h => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${h.qseqid}</td>
        <td>${h.sseqid}</td>
        <td>${parseFloat(h.pident).toFixed(1)}</td>
        <td>${h.length}</td>
        <td>${h.evalue}</td>
        <td>${h.bitscore}</td>
      `;
      els.tbody.appendChild(tr);
    });

    els.summary.classList.remove('hidden');
    els.result.classList.remove('hidden');
    els.status.textContent = `比对完成，共 ${data.summary.total_hits} 条命中`;
  } catch (err) {
    els.status.textContent = `无法连接后端（${API_BASE}）。请确认 Flask 已启动且端口为 5000。`;
  } finally {
    els.runBtn.disabled = false;
  }
});