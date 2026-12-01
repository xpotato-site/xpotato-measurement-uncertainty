const limit = 1e12;
const decimalPattern = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:[eE]([+-]?\d+))?$/u;

export class InputError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

function decimal(input, field, label) {
  const text = String(input ?? '').trim().replaceAll('−', '-');
  const match = decimalPattern.exec(text);
  if (!match) throw new InputError(field, `${label}には十進数を入力してください。`);
  const exponent = Number(match[2] ?? 0);
  if (exponent < -324 || exponent > 308) throw new InputError(field, `${label}の指数は −324〜308 で指定してください。`);
  const value = Number(text);
  if (!Number.isFinite(value) || Math.abs(value) > limit) throw new InputError(field, `${label}の絶対値は 10¹² 以下にしてください。`);
  if (value === 0 && /[1-9]/u.test(match[1])) throw new InputError(field, `${label}が小さすぎて数値として保持できません。`);
  return value === 0 ? 0 : value;
}

export function parseReadings(input) {
  const fields = String(input ?? '').split(',');
  const values = [];
  for (const field of fields) {
    if (!field.trim()) throw new InputError('readings', '空の項目があります。測定値とコンマの位置を確認してください。');
    for (const token of field.trim().split(/\s+/u)) {
      if (values.length === 200) throw new InputError('readings', '測定値は200個までです。');
      values.push(decimal(token, 'readings', `${values.length + 1}個目の測定値`));
    }
  }
  if (values.length < 2) throw new InputError('readings', '測定値を2個以上入力してください。');
  return values;
}

function compensatedSum(values) {
  let sum = 0;
  let correction = 0;
  for (const value of values) {
    const next = sum + value;
    correction += Math.abs(sum) >= Math.abs(value) ? (sum - next) + value : (value - next) + sum;
    sum = next;
  }
  return sum + correction;
}

export function calculate({ readings, typeB = false, resolution = '', coverageFactor = '2' }) {
  const values = parseReadings(readings);
  const n = values.length;
  const k = decimal(coverageFactor, 'coverage-factor', '包含係数 k');
  if (k < 0.1 || k > 10) throw new InputError('coverage-factor', '包含係数 k は 0.1〜10 で指定してください。');
  let d, ub;
  if (typeB) {
    d = decimal(resolution, 'resolution', '最小刻み d');
    if (d <= 0) throw new InputError('resolution', '最小刻み d には正の値を入力してください。');
    ub = d / Math.sqrt(12);
    if (ub === 0) throw new InputError('resolution', '分解能成分が小さすぎます。単位を変えてください。');
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  // 同符号で近接する値は共通部分を引いてから足す。符号が混在するときはゼロを原点とする。
  const origin = min > 0 ? min : max < 0 ? max : 0;
  const mean = origin + compensatedSum(values.map(x => x - origin)) / n;
  // 無次元の座標で中心化する。小さな偏差を直接二乗せず、図にも同じ座標を使う。
  const fractions = values.map(x => span === 0 ? 0.5 : (x - min) / span);
  const meanFraction = compensatedSum(fractions) / n;
  const norm = Math.hypot(...fractions.map(f => f - meanFraction));
  const s = span * (norm / Math.sqrt(n - 1));
  const ua = s / Math.sqrt(n);
  if (span > 0 && ua === 0) throw new InputError('readings', '平均のばらつきが小さすぎます。単位を変えてください。');
  const uc = typeB ? Math.hypot(ua, ub) : ua;
  const expanded = k * uc;
  if (uc > 0 && expanded === 0) throw new InputError('coverage-factor', '拡張不確かさが小さすぎます。測定値と最小刻みの単位を変えてください。');
  return { values, n, mean, s, ua, d, ub, uc, k, expanded, min, max, fractions, meanFraction };
}

function decimalParts(value) {
  const [mantissa, exponent] = Math.abs(value).toExponential().split('e');
  return { digits: mantissa.replace('.', ''), order: Number(exponent) };
}

// 倍精度値の最短十進表記から四捨五入する。keep は最大15桁で、整数演算は正確。
function roundedDigits(digits, keep) {
  if (keep < 0) return '0';
  const whole = Number(digits.slice(0, keep).padEnd(keep, '0'));
  return String(whole + (Number(digits[keep] ?? '0') >= 5 ? 1 : 0));
}

function atPlace(digits, place, negative = false) {
  const sign = negative && digits !== '0' ? '-' : '';
  const order = place + digits.length - 1;
  if (place > 0 || order < -4 || order >= 9 || (place === 0 && digits.length > 1 && digits.endsWith('0'))) {
    const tail = digits.length > 1 ? '.' + digits.slice(1) : '';
    return `${sign}${digits[0]}${tail}e${order >= 0 ? '+' : ''}${order}`;
  }
  if (place === 0) return sign + digits;
  const cut = digits.length + place;
  if (cut <= 0) return sign + '0.' + '0'.repeat(-cut) + digits;
  return sign + digits.slice(0, cut) + '.' + digits.slice(cut);
}

export function formatEstimate(mean, expanded) {
  if (expanded === 0) return { meanText: String(mean), expandedText: '0', note: 'U が 0 のため丸める位は定まりません。平均値は計算値の最短十進表記です。' };
  const u = decimalParts(expanded);
  let place = u.order - 1;
  let digits = roundedDigits(u.digits, 2);
  if (digits === '100') { digits = '10'; place += 1; }
  const expandedText = atPlace(digits, place);
  const m = decimalParts(mean);
  const keep = m.order - place + 1;
  if (mean !== 0 && keep > 15) {
    return { meanText: mean.toExponential(), expandedText, note: 'U は有効数字2桁です。同じ位まで平均値を示すと15桁を超えるため、平均値は倍精度の最短指数表記です。' };
  }
  const meanText = atPlace(mean === 0 ? '0' : roundedDigits(m.digits, keep), place, mean < 0);
  return { meanText, expandedText, note: 'U は有効数字2桁に四捨五入し、平均値はその末位にそろえました。' };
}

export function makeReport(r, unit = '') {
  const { meanText, expandedText, note } = formatEstimate(r.mean, r.expanded);
  const pair = `${meanText} ± ${expandedText}`;
  const symbol = unit.trim();
  const line = symbol ? `(${pair}) ${symbol}` : pair;
  const model = r.ub === undefined ? 'タイプAのみ' : 'タイプAと独立なタイプB';
  const component = r.ub === undefined
    ? '分解能成分は未評価です。測定器の不確かさをゼロと判定したものではありません。uc = uA。'
    : `最小刻み d = ${r.d} を全幅とする一様分布（±d/2）を仮定。繰り返しに含まれずタイプAと独立で、結果に共通の成分 uB = d/√12 = ${r.ub} を一度だけ加えました。uc = √(uA² + uB²)。`;
  const equalNote = r.s === 0 ? '読み取った測定値はすべて同じです。s = 0 でも完全な精度は示せず、未評価の成分が残ります。' : '';
  const text = [line, `${model}。U = k·uc、k = ${r.k}。${note}`, '同一の測定量・単位・条件で得た独立な繰り返しを仮定。', `計算値（報告用の丸め前） n = ${r.n}、x̄ = ${r.mean}、s（分母 n−1）= ${r.s}、uA = s/√n = ${r.ua}。`, component, `uc = ${r.uc}、U = ${r.expanded}。`, equalNote, '包含確率は検証していません。偏りとその補正、相関、その他の要因は未評価です。'].filter(Boolean).join('\n');
  return { line, model, note, equalNote, text };
}
