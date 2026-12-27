"use strict";

const DIMENSIONS = [
  { key: "beat", label: "节拍准确性", weight: 0.2 },
  { key: "pattern", label: "拍型规范性", weight: 0.2 },
  { key: "stability", label: "动作稳定性", weight: 0.15 },
  { key: "bimanual", label: "双手协调性", weight: 0.15 },
  { key: "voice", label: "声部控制能力", weight: 0.15 },
  { key: "expression", label: "音乐表现", weight: 0.15 }
];

const DEFAULT_WEIGHTS = DIMENSIONS.reduce(function (acc, d) { acc[d.key] = d.weight; return acc; }, {});

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function normalizeWeights(weights) {
  const out = {};
  let sum = 0;
  DIMENSIONS.forEach(function (d) {
    const raw = weights && weights[d.key] !== undefined ? Number(weights[d.key]) : d.weight;
    const value = isFinite(raw) && raw >= 0 ? raw : d.weight;
    out[d.key] = value;
    sum += value;
  });
  if (sum <= 0) {
    return Object.assign({}, DEFAULT_WEIGHTS);
  }
  DIMENSIONS.forEach(function (d) { out[d.key] = Math.round(out[d.key] / sum * 10000) / 10000; });
  return out;
}

// 由一次训练记录计算六个维度得分
function computeDimensions(session) {
  const evaluation = session.evaluation || {};

  const beat = clamp(Math.round(evaluation.beatAccuracy === undefined ? 0 : evaluation.beatAccuracy), 0, 100);
  const pattern = clamp(Math.round(evaluation.score === undefined ? 0 : evaluation.score), 0, 100);
  const ampCv = evaluation.amplitudeCv || 0;
  const intervalCv = evaluation.intervalCv || 0;
  const stability = clamp(Math.round(100 - ampCv * 100 - intervalCv * 150), 0, 100);

  let bimanualScore = 60;
  if (session.bimanual && typeof session.bimanual.score === "number") {
    bimanualScore = clamp(Math.round(session.bimanual.score), 0, 100);
  }

  let voice = 50;
  let expression = 30;
  const choir = session.choir;
  if (choir) {
    const commands = session.commands || [];
    const dynamicCommands = commands.filter(function (c) { return c.type === "cresc" || c.type === "dim"; });
    const span = Math.min(5, dynamicCommands.length);
    const entryBonus = choir.entries && choir.entries.length > 1 ? 20 : 0;
    const cutoffBonus = choir.cutoffs && choir.cutoffs.length > 0 ? 20 : 0;
    voice = clamp(40 + span * 12 + entryBonus + cutoffBonus, 0, 100);
    expression = clamp(30 + span * 14 + (dynamicCommands.length > 0 ? 20 : 0), 0, 100);
  }

  return {
    beat: beat,
    pattern: pattern,
    stability: stability,
    bimanual: bimanualScore,
    voice: voice,
    expression: expression
  };
}

function gradeOf(total) {
  if (total >= 90) return "优秀";
  if (total >= 80) return "良好";
  if (total >= 70) return "中等";
  if (total >= 60) return "及格";
  return "待提高";
}

// 轨迹热力图：8×8网格统计停留频次
function buildHeatmap(trace, size) {
  const n = size || 8;
  const bounds = { xMin: -1.1, xMax: 1.1, yMin: -0.9, yMax: 1.1 };
  const grid = [];
  for (let r = 0; r < n; r++) grid.push(new Array(n).fill(0));
  let total = 0;
  let peak = { row: 0, col: 0, count: 0 };
  (trace || []).forEach(function (p) {
    if (p.x < bounds.xMin || p.x > bounds.xMax || p.y < bounds.yMin || p.y > bounds.yMax) return;
    const col = Math.min(n - 1, Math.floor((p.x - bounds.xMin) / (bounds.xMax - bounds.xMin) * n));
    const row = Math.min(n - 1, Math.floor((bounds.yMax - p.y) / (bounds.yMax - bounds.yMin) * n));
    grid[row][col] += 1;
    total += 1;
    if (grid[row][col] > peak.count) peak = { row: row, col: col, count: grid[row][col] };
  });
  return { size: n, bounds: bounds, grid: grid, peak: peak, total: total };
}

// 节拍偏差曲线数据
function buildDeviationCurve(evaluation) {
  const beats = (evaluation && evaluation.beats) || [];
  const curve = [];
  beats.forEach(function (b, i) {
    if (b.deviationMs !== undefined && b.deviationMs !== null) {
      curve.push({ beat: i + 1, t: b.t, deviationMs: b.deviationMs });
    }
  });
  return curve;
}

// 错误动作时间轴
function buildErrorTimeline(evaluation) {
  const errors = (evaluation && evaluation.errors) || [];
  return errors.map(function (err) {
    return { t: err.t || 0, beat: err.beat || 0, type: err.type, message: err.message, severity: err.severity || "中" };
  }).sort(function (a, b) { return a.t - b.t; });
}

// 生成六维评价与可视化复盘数据，支持教师调整权重与人工确认
function buildReview(session, weights, overrides) {
  const dims = computeDimensions(session);
  const applied = [];
  (overrides || []).forEach(function (item) {
    if (!item || !DIMENSIONS.some(function (d) { return d.key === item.dimension; })) return;
    const value = Number(item.value);
    if (!isFinite(value)) return;
    const clamped = clamp(Math.round(value), 0, 100);
    const before = dims[item.dimension];
    dims[item.dimension] = clamped;
    applied.push({ dimension: item.dimension, before: before, after: clamped, reason: item.reason || "教师人工确认" });
  });
  const normalized = normalizeWeights(weights);
  let weighted = 0;
  DIMENSIONS.forEach(function (d) { weighted += normalized[d.key] * dims[d.key]; });
  const total = Math.round(weighted);
  const radar = DIMENSIONS.map(function (d) {
    return { key: d.key, label: d.label, value: dims[d.key] };
  });
  return {
    dimensions: dims,
    total: total,
    grade: gradeOf(total),
    radar: radar,
    heatmap: buildHeatmap(session.trace || [], 8),
    deviationCurve: buildDeviationCurve(session.evaluation || {}),
    errorTimeline: buildErrorTimeline(session.evaluation || {}),
    weights: normalized,
    overrides: applied
  };
}

module.exports = {
  DIMENSIONS: DIMENSIONS,
  DEFAULT_WEIGHTS: DEFAULT_WEIGHTS,
  normalizeWeights: normalizeWeights,
  computeDimensions: computeDimensions,
  gradeOf: gradeOf,
  buildHeatmap: buildHeatmap,
  buildDeviationCurve: buildDeviationCurve,
  buildErrorTimeline: buildErrorTimeline,
  buildReview: buildReview
};
