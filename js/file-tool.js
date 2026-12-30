/* ========== 工具函数 ========== */
function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file, 'UTF-8');
  });
}

function downloadText(content, filename) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/* ========== 文件解析 ========== */
// 返回 { type, records, columns }
// records: [{ key, raw }]
function parseFile(text, filename) {
  const lines = text.split(/\r?\n/).filter(l => l.trim() !== '');
  if (lines.length === 0) return { type: 'empty', records: [], columns: [] };

  // 1. FASTA
  if (lines[0].startsWith('>')) {
    const records = [];
    let current = null;
    text.split(/\r?\n/).forEach(line => {
      const t = line.trim();
      if (!t) return;
      if (t.startsWith('>')) {
        if (current) records.push(current);
        const header = t.slice(1).trim();
        const spaceIdx = header.indexOf(' ');
        current = {
          key: spaceIdx === -1 ? header : header.slice(0, spaceIdx),
          raw: '>' + header
        };
      } else if (current) {
        current.raw += '\n' + t;
      }
    });
    if (current) records.push(current);
    return { type: 'fasta', records, columns: [] };
  }

  // 2. 表格类（含制表符或逗号）
  const sample = lines.slice(0, 5).join('\n');
  const isTab = sample.includes('\t');
  const isCsv = !isTab && sample.includes(',');
  if (isTab || isCsv) {
    const sep = isTab ? '\t' : ',';
    const header = lines[0].split(sep).map(h => h.trim());
    const records = lines.slice(1).map(line => {
      const cells = line.split(sep);
      return { key: (cells[0] || '').trim(), raw: line, cells };
    }).filter(r => r.key !== '');
    return { type: 'table', records, columns: header, sep };
  }

  // 3. 普通列表：每行一个 ID（取首个空白分隔字段）
  const records = lines.map(line => {
    const first = line.trim().split(/\s+/)[0];
    return { key: first, raw: line.trim() };
  }).filter(r => r.key);
  return { type: 'list', records, columns: [] };
}

/* ========== 状态 ========== */
const state = {
  A: null, // { text, parsed, file }
  B: null
};

const els = {
  fileA: document.getElementById('fileA'),
  fileB: document.getElementById('fileB'),
  metaA: document.getElementById('metaA'),
  metaB: document.getElementById('metaB'),
  keyA: document.getElementById('keyA'),
  keyB: document.getElementById('keyB'),
  compareBtn: document.getElementById('compareBtn'),
  resetBtn: document.getElementById('resetBtn'),
  statusMsg: document.getElementById('statusMsg'),
  summaryCard: document.getElementById('summaryCard'),
  resultSection: document.getElementById('resultSection')
};

/* ========== 上传处理 ========== */
async function handleFile(side, file) {
  if (!file) return;
  els.statusMsg.textContent = `正在读取 ${file.name} ...`;
  try {
    const text = await readFileAsText(file);
    const parsed = parseFile(text, file.name);
    state[side] = { text, parsed, file };

    const metaEl = side === 'A' ? els.metaA : els.metaB;
    const keyEl = side === 'A' ? els.keyA : els.keyB;

    const typeLabel = {
      fasta: 'FASTA 序列文件',
      table: '表格文件',
      list: 'ID 列表',
      empty: '空文件'
    }[parsed.type] || parsed.type;

    metaEl.textContent = `✅ ${file.name} · ${typeLabel} · ${parsed.records.length} 条记录`;

    // 表格文件填充列选择
    keyEl.innerHTML = '';
    if (parsed.type === 'table' && parsed.columns.length > 0) {
      keyEl.disabled = false;
      parsed.columns.forEach((col, i) => {
        const opt = document.createElement('option');
        opt.value = i;
        opt.textContent = `第 ${i + 1} 列：${col || '(空)'}`;
        keyEl.appendChild(opt);
      });
    } else {
      keyEl.disabled = true;
      const opt = document.createElement('option');
      opt.textContent = '自动（FASTA 用 ID / 列表用首字段）';
      keyEl.appendChild(opt);
    }

    els.statusMsg.textContent = `${file.name} 解析完成`;
    updateCompareBtn();
  } catch (err) {
    els.statusMsg.textContent = `读取失败：${err.message}`;
  }
}

function updateCompareBtn() {
  els.compareBtn.disabled = !(state.A && state.B);
}

/* ========== 比对 ========== */
function getKeySet(side) {
  const data = state[side];
  if (!data) return new Set();
  const parsed = data.parsed;
  const keyEl = side === 'A' ? els.keyA : els.keyB;

  if (parsed.type === 'table' && !keyEl.disabled) {
    const colIdx = parseInt(keyEl.value, 10) || 0;
    // 重新按选中的列提取 key
    return new Set(parsed.records.map(r => (r.cells[colIdx] || '').trim()).filter(Boolean));
  }
  return new Set(parsed.records.map(r => r.key));
}

function getRecordsMap(side) {
  const data = state[side];
  const map = new Map();
  if (!data) return map;
  const parsed = data.parsed;
  const keyEl = side === 'A' ? els.keyA : els.keyB;

  if (parsed.type === 'table' && !keyEl.disabled) {
    const colIdx = parseInt(keyEl.value, 10) || 0;
    parsed.records.forEach(r => {
      const k = (r.cells[colIdx] || '').trim();
      if (k) map.set(k, r.raw);
    });
  } else {
    parsed.records.forEach(r => map.set(r.key, r.raw));
  }
  return map;
}

function compare() {
  if (!state.A || !state.B) return;

  const setA = getKeySet('A');
  const setB = getKeySet('B');
  const mapA = getRecordsMap('A');
  const mapB = getRecordsMap('B');

  const onlyA = [...setA].filter(k => !setB.has(k));
  const onlyB = [...setB].filter(k => !setA.has(k));
  const both = [...setA].filter(k => setB.has(k));

  // 渲染
  document.getElementById('outOnlyA').value = onlyA.map(k => mapA.get(k) || k).join('\n');
  document.getElementById('outOnlyB').value = onlyB.map(k => mapB.get(k) || k).join('\n');
  document.getElementById('outBoth').value = both.map(k => mapA.get(k) || k).join('\n');

  document.getElementById('countOnlyA').textContent = onlyA.length;
  document.getElementById('countOnlyB').textContent = onlyB.length;
  document.getElementById('countBoth').textContent = both.length;

  document.getElementById('statTotalA').textContent = setA.size;
  document.getElementById('statTotalB').textContent = setB.size;
  document.getElementById('statOnlyA').textContent = onlyA.length;
  document.getElementById('statOnlyB').textContent = onlyB.length;
  document.getElementById('statBoth').textContent = both.length;
  const union = new Set([...setA, ...setB]).size;
  document.getElementById('statDiffRate').textContent =
    union === 0 ? '0%' : Math.round(((onlyA.length + onlyB.length) / union) * 100) + '%';

  els.summaryCard.classList.remove('hidden');
  els.resultSection.classList.remove('hidden');
  els.statusMsg.textContent = '比对完成';
}

/* ========== 事件绑定 ========== */
els.fileA.addEventListener('change', e => handleFile('A', e.target.files[0]));
els.fileB.addEventListener('change', e => handleFile('B', e.target.files[0]));
els.compareBtn.addEventListener('click', compare);

els.resetBtn.addEventListener('click', () => {
  state.A = null; state.B = null;
  els.fileA.value = ''; els.fileB.value = '';
  els.metaA.textContent = '尚未选择文件';
  els.metaB.textContent = '尚未选择文件';
  els.keyA.innerHTML = '<option>自动</option>'; els.keyA.disabled = true;
  els.keyB.innerHTML = '<option>自动</option>'; els.keyB.disabled = true;
  els.summaryCard.classList.add('hidden');
  els.resultSection.classList.add('hidden');
  els.statusMsg.textContent = '';
  updateCompareBtn();
});

// 导出按钮
document.querySelectorAll('[data-export]').forEach(btn => {
  btn.addEventListener('click', () => {
    const which = btn.dataset.export;
    const map = { onlyA: 'outOnlyA', onlyB: 'outOnlyB', both: 'outBoth' };
    const id = map[which];
    const content = document.getElementById(id).value;
    if (!content) return;
    const ts = new Date().toISOString().slice(0, 10);
    downloadText(content, `${which}_${ts}.txt`);
  });
});