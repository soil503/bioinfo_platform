const ESEARCH = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi';
const ESUMMARY = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi';

const els = {
  input: document.getElementById('kwInput'),
  sort: document.getElementById('sortSelect'),
  btn: document.getElementById('searchBtn'),
  status: document.getElementById('litStatus'),
  list: document.getElementById('paperList')
};

// 简单延迟，避免超过 NCBI 限速（3 req/s）
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function searchPubMed(keyword, sort) {
  const params = new URLSearchParams({
    db: 'pubmed',
    term: keyword,
    retmax: '20',
    retmode: 'json',
    sort: sort || 'pub+date'
  });
  const data = await fetchJson(`${ESEARCH}?${params}`);
  return data.esearchresult?.idlist || [];
}

async function fetchSummaries(ids) {
  if (!ids.length) return [];
  await sleep(400); // 两次请求之间间隔，避免 429
  const params = new URLSearchParams({
    db: 'pubmed',
    id: ids.join(','),
    retmode: 'json'
  });
  const data = await fetchJson(`${ESUMMARY}?${params}`);
  const result = data.result || {};
  return ids.map(id => result[id]).filter(Boolean);
}

function renderPapers(papers) {
  els.list.innerHTML = '';
  if (!papers.length) {
    els.list.innerHTML = '<p style="color:#666;">未找到相关文献，请尝试其他关键词。</p>';
    return;
  }

  papers.forEach(p => {
    const authors = (p.authors || []).slice(0, 3).map(a => a.name).join(', ');
    const more = (p.authors || []).length > 3 ? ' 等' : '';
    const journal = p.fulljournalname || p.source || '';
    const year = (p.pubdate || '').slice(0, 4);
    const pmid = p.uid;
    const pmcId = (p.articleids || []).find(a => a.idtype === 'pmc')?.value;

    const card = document.createElement('div');
    card.className = 'paper-card';
    card.innerHTML = `
      <h3 class="paper-title">${p.title || '无标题'}</h3>
      <p class="paper-meta">
        <span>${authors}${more}</span>
        <span class="sep">·</span>
        <span>${journal}</span>
        <span class="sep">·</span>
        <span>${year}</span>
      </p>
      <div class="paper-links">
        <a href="https://pubmed.ncbi.nlm.nih.gov/${pmid}/" target="_blank" rel="noopener" class="link-pubmed">
          PubMed 页面
        </a>
        ${pmcId ? `<a href="https://www.ncbi.nlm.nih.gov/pmc/articles/${pmcId}/" target="_blank" rel="noopener" class="link-pmc">PMC 免费全文</a>` : ''}
      </div>
    `;
    els.list.appendChild(card);
  });
}

async function doSearch() {
  const kw = els.input.value.trim();
  if (!kw) {
    els.status.textContent = '请输入关键词';
    return;
  }

  els.btn.disabled = true;
  els.status.textContent = '正在检索 PubMed...';
  els.list.innerHTML = '';

  try {
    const ids = await searchPubMed(kw, els.sort.value);
    if (!ids.length) {
      els.status.textContent = '未找到匹配文献';
      return;
    }
    const papers = await fetchSummaries(ids);
    renderPapers(papers);
    els.status.textContent = `找到 ${ids.length} 篇文献（最多展示 20 篇）`;
  } catch (err) {
    els.status.textContent = `检索失败：${err.message}。请检查网络或稍后重试（NCBI 限速 3 次/秒）。`;
  } finally {
    els.btn.disabled = false;
  }
}

els.btn.addEventListener('click', doSearch);
els.input.addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(); });