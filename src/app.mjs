import { calculate, InputError, makeReport } from './model.mjs';

const byId = id => document.getElementById(id);
const results = byId('results');
const status = byId('status');
const report = byId('report');
const points = byId('points');
const ns = byId('scatter').namespaceURI;
const numericKeys = ['n', 'mean', 's', 'ua', 'ub', 'uc', 'expanded'];

function drawPlot(r, unit) {
  const y = fraction => 108 - 92 * fraction;
  const meanY = String(y(r.meanFraction));
  byId('mean-line').setAttribute('y1', meanY);
  byId('mean-line').setAttribute('y2', meanY);
  const dots = document.createDocumentFragment();
  r.values.forEach((value, index) => {
    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('cx', String(18 + 284 * index / (r.n - 1)));
    circle.setAttribute('cy', String(y(r.fractions[index])));
    circle.setAttribute('r', r.n > 60 ? '1.9' : '3.4');
    circle.setAttribute('data-point', String(index + 1));
    const title = document.createElementNS(ns, 'title');
    title.textContent = `${index + 1}回目　${value} ${unit}`.trim();
    circle.append(title);
    dots.append(circle);
  });
  points.replaceChildren(dots);
  byId('last-index').textContent = r.n;
  const range = r.min === r.max ? `全点 ${r.min}` : `最小 ${r.min}、最大 ${r.max}`;
  const caption = `点は各回の測定値、破線は平均値です。縦軸は測定値${unit ? `（${unit}）` : ''}。${range}。`;
  byId('plot-caption').textContent = caption;
  byId('plot-desc').textContent = `横軸は1回目から${r.n}回目までの測定順です。${caption}`;
}

function showStatistics(r, unit) {
  const rows = [['測定回数 n', `${r.n} 回`], ['平均値 x̄', r.mean], ['標本標準偏差 s', r.s], ['平均の標準不確かさ uA = s/√n', r.ua]];
  if (r.ub !== undefined) rows.push(['分解能成分 uB = d/√12', r.ub]);
  rows.push(['結果の標準不確かさ uc', r.uc], ['拡張不確かさ U = k·uc', r.expanded]);
  byId('raw-caption').textContent = `報告用の丸め前の値です。s の分母は n−1 です。${unit ? `測定回数以外の単位は ${unit} です。` : '単位の指定はありません。'}`;
  byId('statistics').replaceChildren(...rows.map(([label, value]) => {
    const row = document.createElement('div');
    const term = document.createElement('dt');
    const number = document.createElement('dd');
    term.textContent = label;
    number.textContent = String(value);
    row.append(term, number);
    return row;
  }));
}

function render() {
  const typeB = byId('type-b').checked;
  byId('resolution').disabled = !typeB;
  const unit = byId('unit').value.trim();
  byId('copy-status').textContent = '';
  for (const field of ['readings', 'resolution', 'coverage-factor']) byId(field).removeAttribute('aria-invalid');
  let r;
  try {
    r = calculate({ readings: byId('readings').value, typeB, resolution: byId('resolution').value, coverageFactor: byId('coverage-factor').value });
  } catch (error) {
    results.hidden = true;
    for (const key of numericKeys) delete results.dataset[key];
    points.replaceChildren();
    report.value = '';
    if (!(error instanceof InputError)) throw error;
    byId(error.field).setAttribute('aria-invalid', 'true');
    status.classList.add('error');
    status.textContent = error.message;
    return;
  }
  const output = makeReport(r, unit);
  for (const key of numericKeys) {
    if (r[key] === undefined) delete results.dataset[key];
    else results.dataset[key] = String(r[key]);
  }
  byId('estimate-line').textContent = output.line;
  byId('model-label').textContent = `${output.model}　k = ${r.k}`;
  byId('rounding').textContent = output.note;
  byId('equal-note').textContent = output.equalNote;
  byId('equal-note').hidden = !output.equalNote;
  report.value = output.text;
  showStatistics(r, unit);
  drawPlot(r, unit);
  results.hidden = false;
  status.classList.remove('error');
  status.textContent = `${r.n}個の測定値で計算しました。${typeB ? '分解能成分を含みます。' : '分解能成分は未評価です。'}`;
}

byId('controls').addEventListener('input', render);
byId('controls').addEventListener('change', render);
byId('copy').addEventListener('click', async () => {
  const text = report.value;
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    if (report.value === text) byId('copy-status').textContent = 'コピーしました。';
  } catch {
    if (report.value !== text) return;
    report.focus();
    report.select();
    byId('copy-status').textContent = '報告文を選択しました。端末のコピー操作を使ってください。';
  }
});
render();
