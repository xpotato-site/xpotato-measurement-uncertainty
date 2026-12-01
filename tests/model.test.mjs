import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, formatEstimate, InputError, makeReport, parseReadings } from '../src/model.mjs';

const sample = { readings: '9.98, 10.00, 10.02' };
function near(actual, expected, tolerance = 1e-12) {
  assert.ok(Math.abs(actual - expected) <= Math.abs(expected) * tolerance, `${actual} ≉ ${expected}`);
}
function invalid(field, run) {
  assert.throws(run, error => error instanceof InputError && error.field === field);
}

test('空白・改行・コンマ、符号、指数、ゼロを読める', () => {
  assert.deepEqual(parseReadings(' −1.5e−2,\r\n +.5\t-0  2. '), [-0.015, 0.5, 0, 2]);
  assert.deepEqual(parseReadings('-1e12 1e12'), [-1e12, 1e12]);
  assert.equal(parseReadings(Array(200).fill('1').join(' ')).length, 200);
});

test('空欄・欠損・不正な数値・範囲外を拒む', () => {
  for (const text of ['', '1', ',1 2', '1 2,', '1,,2', '1, \n ,2', '1 2mm', '0x0 2', '0foo 2', '1e 2', '1.2.3 4', 'NaN 1', 'Infinity 0', '1e309 2', '1e13 2', '-.1e-324 2', '0e999 2', Array(201).fill('0').join(',')]) {
    invalid('readings', () => parseReadings(text));
  }
});

test('初期例ではタイプAのみ。無効化した d は読まない', () => {
  const r = calculate({ ...sample, resolution: '未入力' });
  assert.equal(r.n, 3);
  assert.equal(r.mean, 10);
  near(r.s, 0.02);
  near(r.ua, 0.011547005383792516);
  assert.equal(r.ub, undefined);
  assert.equal(r.uc, r.ua);
  assert.equal(r.expanded, 2 * r.ua);
  assert.equal(makeReport(r, 'mm').line, '(10.000 ± 0.023) mm');
});

test('独立な一様分布の全幅から合成する', () => {
  const r = calculate({ ...sample, typeB: true, resolution: '.01' });
  near(r.ub, 0.002886751345948129);
  near(r.uc, 0.011902380714238084);
  near(r.expanded, 0.02380476142847617);
  const report = makeReport(r, 'mm');
  assert.equal(report.line, '(10.000 ± 0.024) mm');
  for (const term of ['±d/2', '共通', '独立', '未評価', 'k = 2', 'd = 0.01']) assert.ok(report.text.includes(term));
});

test('10¹² 付近で平均の丸めが s に混入しない', () => {
  const high = 1e12;
  const step = 2 ** -13;
  for (const sign of [1, -1]) {
    const r = calculate({ readings: `${sign * high} ${sign * (high - step)}` });
    assert.equal(r.mean, sign * high);
    near(r.s, step / Math.sqrt(2));
    near(r.ua, step / 2);
    assert.equal(r.meanFraction, 0.5);
    assert.deepEqual([...r.fractions].sort(), [0, 1]);
  }
});

test('符号の相殺と小さい尺度を扱う', () => {
  near(calculate({ readings: '1e12 1e-30 -1e12' }).mean, 1e-30 / 3);
  const r = calculate({ readings: '-3e-250 -2e-250 -1e-250' });
  near(r.s, 1e-250);
  near(r.mean, -2e-250);
  assert.deepEqual(r.fractions.map(x => Math.round(2 * x)), [0, 1, 2]);
});

test('同値だけなら uA = 0。共通の分解能成分は回数で縮まない', () => {
  const r = calculate({ readings: '-4 -4 -4' });
  assert.equal(r.s, 0);
  assert.equal(r.expanded, 0);
  assert.deepEqual(r.fractions, [0.5, 0.5, 0.5]);
  assert.ok(makeReport(r).equalNote.includes('未評価'));
  for (const n of [2, 200]) {
    const withB = calculate({ readings: Array(n).fill('0').join(' '), typeB: true, resolution: '1', coverageFactor: '1' });
    assert.equal(withB.expanded, 1 / Math.sqrt(12));
  }
});

test('d と k の上下限および表現できない成分', () => {
  for (const resolution of ['', '0', '−1', '1e13', 'abc', '5e-324']) invalid('resolution', () => calculate({ ...sample, typeB: true, resolution }));
  for (const coverageFactor of ['', '0', '.099', '10.01', 'Infinity']) invalid('coverage-factor', () => calculate({ ...sample, coverageFactor }));
  for (const k of [0.1, 10]) assert.equal(calculate({ ...sample, coverageFactor: k }).k, k);
  assert.equal(calculate({ ...sample, typeB: true, resolution: '1e12' }).d, 1e12);
});

test('U の有効数字2桁、繰り上がり、負数、指数表記', () => {
  for (const [mean, u, mText, uText] of [[10, 0.02380476, '10.000', '0.024'], [147, 99.9, '1.5e+2', '1.0e+2'], [-0.005, 0.1, '-0.01', '0.10'], [1.23e-210, 2.4e-212, '1.230e-210', '2.4e-212'], [0, 0, '0', '0']]) {
    const report = formatEstimate(mean, u);
    assert.equal(report.meanText, mText);
    assert.equal(report.expandedText, uText);
  }
});

test('尺度が離れたとき平均値の桁を作り足さない', () => {
  const report = formatEstimate(1e12, 2e-12);
  assert.equal(report.meanText, '1e+12');
  assert.equal(report.expandedText, '2.0e-12');
  assert.match(report.note, /倍精度/u);
});
