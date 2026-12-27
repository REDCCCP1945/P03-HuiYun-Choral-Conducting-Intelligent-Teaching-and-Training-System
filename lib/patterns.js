"use strict";

// 标准指挥拍型模板：坐标以身体中心为原点、臂长为单位，y向上为正
const PATTERNS = [
  {
    id: "p2", name: "二拍子", meter: "2/4", beats: 2, level: "基础",
    description: "第一拍向下击拍，第二拍向上反弹，适合进行曲与二拍子练习曲。",
    points: [
      { beat: 1, x: 0, y: -0.5, label: "下", action: "向下击拍", feedback: "向下击拍" },
      { beat: 2, x: 0, y: 0.5, label: "上", action: "向上反弹", feedback: "向上反弹" }
    ]
  },
  {
    id: "p3", name: "三拍子", meter: "3/4", beats: 3, level: "基础",
    description: "第一拍向下，第二拍向外展开，第三拍向上收起，适合圆舞曲。",
    points: [
      { beat: 1, x: 0, y: -0.5, label: "下", action: "向下击拍", feedback: "向下击拍" },
      { beat: 2, x: 0.55, y: 0.02, label: "外", action: "向外展开", feedback: "向外展开" },
      { beat: 3, x: 0, y: 0.55, label: "上", action: "向上收起", feedback: "向上收起" }
    ]
  },
  {
    id: "p4", name: "四拍子", meter: "4/4", beats: 4, level: "基础",
    description: "第一拍向下，第二拍向内，第三拍向外，第四拍向上，适合合唱作品常用拍型。",
    points: [
      { beat: 1, x: 0, y: -0.5, label: "下", action: "向下击拍", feedback: "向下击拍" },
      { beat: 2, x: -0.5, y: -0.05, label: "内", action: "向内收拢", feedback: "向内收拢" },
      { beat: 3, x: 0.5, y: -0.1, label: "外", action: "向外展开", feedback: "向外展开" },
      { beat: 4, x: 0, y: 0.55, label: "上", action: "向上收起", feedback: "向上收起" }
    ]
  },
  {
    id: "p6", name: "六拍子", meter: "6/8", beats: 6, level: "进阶",
    description: "第一拍向下，第二拍向内，第三拍向内上方，第四拍向下，第五拍向外，第六拍向上。",
    points: [
      { beat: 1, x: 0, y: -0.5, label: "下", action: "向下击拍", feedback: "向下击拍" },
      { beat: 2, x: -0.42, y: 0.0, label: "内", action: "向内收拢", feedback: "向内收拢" },
      { beat: 3, x: -0.25, y: 0.45, label: "内上", action: "向内上方提起", feedback: "向内上方提起" },
      { beat: 4, x: 0, y: -0.45, label: "下", action: "向下击拍", feedback: "向下击拍" },
      { beat: 5, x: 0.42, y: 0.05, label: "外", action: "向外展开", feedback: "向外展开" },
      { beat: 6, x: 0, y: 0.55, label: "上", action: "向上收起", feedback: "向上收起" }
    ]
  }
];

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function listPatterns() {
  return PATTERNS.map(function (p) {
    return { id: p.id, name: p.name, meter: p.meter, beats: p.beats, level: p.level, description: p.description, points: p.points };
  });
}

function getPattern(id) {
  const found = PATTERNS.find(function (p) { return p.id === id; });
  if (!found) throw new Error("拍型模板不存在：" + id);
  return found;
}

// 伪随机数生成器，保证含错轨迹可复现
function lcg(seed) {
  let state = seed % 2147483647;
  if (state <= 0) state += 2147483646;
  return function () {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

// 按模板合成挥拍轨迹（相对坐标），支持逐拍幅度缩放、位置偏移与节拍间隔抖动
function synthesizeTrace(patternId, options) {
  const pattern = getPattern(patternId);
  const opts = options || {};
  const bpm = Number(opts.bpm || 80);
  const cycles = Number(opts.cycles || 2);
  const beatScale = opts.beatScale || {};
  const beatShiftY = opts.beatShiftY || {};
  const beatShiftX = opts.beatShiftX || {};
  const intervalJitter = Number(opts.intervalJitter || 0);
  const positionNoise = Number(opts.positionNoise || 0);
  const dt = 0.02;
  const totalBeats = pattern.beats * cycles;
  const rand = lcg(opts.seed || 20261227);

  // 逐拍时长
  const durations = [];
  for (let i = 0; i < totalBeats; i++) {
    const base = 60 / bpm;
    const jitter = intervalJitter > 0 ? 1 + intervalJitter * (i % 2 === 0 ? 1 : -1) : 1;
    durations.push(opts.intervals && opts.intervals[i] ? opts.intervals[i] : base * jitter);
  }

  // 逐拍目标点
  const nodes = [];
  for (let i = 0; i < totalBeats; i++) {
    const tpl = pattern.points[i % pattern.beats];
    const scale = beatScale[tpl.beat] === undefined ? 1 : beatScale[tpl.beat];
    const shiftY = beatShiftY[tpl.beat] || 0;
    const shiftX = beatShiftX[tpl.beat] || 0;
    nodes.push({ x: tpl.x * scale + shiftX, y: tpl.y * scale + shiftY, beat: tpl.beat });
  }
  const startPoint = { x: 0, y: 0.68 };
  const trace = [];
  let t = 0;
  let prev = startPoint;
  for (let i = 0; i < totalBeats; i++) {
    const target = nodes[i];
    const dur = durations[i];
    const steps = Math.max(4, Math.round(dur / dt));
    for (let s = 0; s < steps; s++) {
      const f = s / steps;
      const noiseX = positionNoise > 0 ? (rand() - 0.5) * 2 * positionNoise : 0;
      const noiseY = positionNoise > 0 ? (rand() - 0.5) * 2 * positionNoise : 0;
      trace.push({
        t: round3(t + f * dur),
        x: round3(prev.x + (target.x - prev.x) * f + noiseX),
        y: round3(prev.y + (target.y - prev.y) * f + noiseY)
      });
    }
    t += dur;
    trace.push({ t: round3(t), x: round3(target.x), y: round3(target.y) });
    prev = target;
  }
  // 收尾向下一拍起点回落，形成最后一个转向点
  const tailSteps = 10;
  const tailDur = 0.3;
  const nextPoint = pattern.points[0];
  for (let s = 1; s <= tailSteps; s++) {
    const f = s / tailSteps * 0.25;
    trace.push({
      t: round3(t + f * tailDur * 4),
      x: round3(prev.x + (nextPoint.x - prev.x) * f),
      y: round3(prev.y + (nextPoint.y - prev.y) * f)
    });
  }
  return trace;
}

// 检测轨迹中的转向点（击拍点、反弹点与侧向转折点）
function detectTurnPoints(trace, options) {
  const opts = options || {};
  const minAngle = opts.minAngle || 45;
  const minSpeed = opts.minSpeed === undefined ? 0.15 : opts.minSpeed;
  const window = opts.window || 2;
  const minGap = opts.minGap || 3;
  if (!Array.isArray(trace) || trace.length < window * 2 + 1) return [];
  const candidates = [];
  for (let i = window; i < trace.length - window; i++) {
    const a = trace[i - window];
    const b = trace[i];
    const c = trace[i + window];
    const v1 = { x: b.x - a.x, y: b.y - a.y };
    const v2 = { x: c.x - b.x, y: c.y - b.y };
    const s1 = Math.hypot(v1.x, v1.y);
    const s2 = Math.hypot(v2.x, v2.y);
    if (s1 < 1e-6 || s2 < 1e-6) continue;
    const speed1 = s1 / Math.max(0.001, b.t - a.t);
    const speed2 = s2 / Math.max(0.001, c.t - b.t);
    if (speed1 < minSpeed && speed2 < minSpeed) continue;
    const cos = (v1.x * v2.x + v1.y * v2.y) / (s1 * s2);
    const angle = Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
    if (angle >= minAngle) candidates.push({ index: i, t: b.t, x: b.x, y: b.y, angle: angle, vBefore: v1, vAfter: v2 });
  }
  // 非极大值抑制：相邻窗口内保留转角最大者
  const merged = [];
  for (const cand of candidates) {
    const last = merged[merged.length - 1];
    if (last && cand.index - last.index <= minGap) {
      if (cand.angle > last.angle) merged[merged.length - 1] = cand;
    } else {
      merged.push(cand);
    }
  }
  return merged.map(function (p) {
    let kind = "lateral";
    if (p.vBefore.y < 0 && p.vAfter.y > 0 && p.y <= -0.2) kind = "down";
    else if (p.vBefore.y > 0 && p.vAfter.y < 0 && p.y >= 0.2) kind = "up";
    return {
      index: p.index, t: p.t, x: round3(p.x), y: round3(p.y), kind: kind,
      angle: round3(p.angle), amplitude: round3(Math.hypot(p.x, p.y))
    };
  });
}

// 动态时间规整距离，用于衡量实际击拍序列与标准模板的匹配程度
function dtw(seqA, seqB) {
  const n = seqA.length;
  const m = seqB.length;
  if (n === 0 || m === 0) return { distance: Infinity, normalized: Infinity, path: [] };
  const dp = [];
  for (let i = 0; i <= n; i++) {
    dp.push(new Array(m + 1).fill(Infinity));
  }
  dp[0][0] = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = Math.hypot(seqA[i - 1].x - seqB[j - 1].x, seqA[i - 1].y - seqB[j - 1].y);
      dp[i][j] = cost + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  const path = [];
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    path.push({ actual: i - 1, template: j - 1 });
    const diag = dp[i - 1][j - 1];
    const up = dp[i - 1][j];
    const left = dp[i][j - 1];
    if (diag <= up && diag <= left) { i -= 1; j -= 1; }
    else if (up <= left) { i -= 1; }
    else { j -= 1; }
  }
  path.reverse();
  return { distance: round3(dp[n][m]), normalized: round3(dp[n][m] / Math.max(n, m)), path: path };
}

function angleBetween(v1, v2) {
  const s1 = Math.hypot(v1.x, v1.y);
  const s2 = Math.hypot(v2.x, v2.y);
  if (s1 < 1e-6 || s2 < 1e-6) return 0;
  const cos = (v1.x * v2.x + v1.y * v2.y) / (s1 * s2);
  return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
}

// 评估一次挥拍轨迹：击拍点、位置、幅度、方向、节拍间隔与纠错指令
function evaluatePattern(trace, patternId, options) {
  const pattern = getPattern(patternId);
  const opts = options || {};
  const targetBpm = Number(opts.targetBpm || 0);
  const allBeats = detectTurnPoints(trace, opts);
  // 以第一个向下击拍点为拍型起点
  let startIdx = allBeats.findIndex(function (b) { return b.kind === "down"; });
  if (startIdx < 0) startIdx = 0;
  const aligned = allBeats.slice(startIdx);
  const errors = [];
  const beats = [];
  const N = pattern.beats;

  if (aligned.length === 0) {
    return {
      patternId: pattern.id, patternName: pattern.name, beatCount: 0, cycles: 0, beats: [],
      errors: [{ beat: 0, type: "missing", message: "未能识别击拍点，请检查轨迹是否完整", severity: "高", t: 0 }],
      feedback: ["未能识别击拍点，请检查轨迹是否完整"],
      score: 0, dtwDistance: 1, intervalCv: 0, meanInterval: 0, bpm: 0,
      beatAccuracy: 0, maxAmplitude: 0, amplitudeCv: 0
    };
  }

  // 逐拍比对模板
  for (let i = 0; i < aligned.length; i++) {
    const actual = aligned[i];
    const tpl = pattern.points[i % N];
    const tplPrev = i === 0 ? { x: 0, y: 0.68 } : pattern.points[(i - 1) % N];
    const prevActual = i === 0 ? { x: 0, y: 0.68 } : aligned[i - 1];
    const beatNo = tpl.beat;
    const interval = i > 0 ? actual.t - aligned[i - 1].t : null;
    const tplAmp = Math.hypot(tpl.x, tpl.y);
    const actualAmp = actual.amplitude;
    const offset = Math.hypot(actual.x - tpl.x, actual.y - tpl.y);

    if (offset > 0.32) {
      let message = "第" + beatNo + "拍击拍位置偏移";
      if (tpl.y < -0.2 && actual.y > tpl.y + 0.15) message = "第" + beatNo + "拍击拍位置偏高";
      errors.push({ beat: beatNo, type: "position", message: message, severity: offset > 0.45 ? "高" : "中", t: actual.t, value: round3(offset) });
    }
    if (actualAmp < tplAmp * 0.65) {
      errors.push({ beat: beatNo, type: "amplitude", message: "第" + beatNo + "拍" + tpl.feedback + "幅度不足", severity: "中", t: actual.t, value: round3(actualAmp / tplAmp) });
    } else if (actualAmp > tplAmp * 1.6) {
      errors.push({ beat: beatNo, type: "amplitude", message: "第" + beatNo + "拍" + tpl.feedback + "幅度过大", severity: "中", t: actual.t, value: round3(actualAmp / tplAmp) });
    }
    if (i > 0) {
      const dirAngle = angleBetween({ x: actual.x - prevActual.x, y: actual.y - prevActual.y }, { x: tpl.x - tplPrev.x, y: tpl.y - tplPrev.y });
      if (dirAngle > 50) {
        errors.push({ beat: beatNo, type: "direction", message: "第" + beatNo + "拍挥拍方向错误", severity: "高", t: actual.t, value: round3(dirAngle) });
      }
    }
    beats.push({
      beat: beatNo, t: round3(actual.t), x: actual.x, y: actual.y, kind: actual.kind,
      interval: interval === null ? null : round3(interval),
      amplitude: round3(actualAmp),
      offset: round3(offset)
    });
  }

  if (aligned.length < N) {
    errors.push({ beat: 0, type: "missing", message: "拍点模糊：未识别到完整一轮拍型", severity: "高", t: aligned[0].t, value: aligned.length });
  }

  // 节拍间隔分析
  const intervals = beats.map(function (b) { return b.interval; }).filter(function (v) { return v !== null; });
  const meanInterval = intervals.length ? intervals.reduce(function (s, v) { return s + v; }, 0) / intervals.length : 0;
  const variance = intervals.length ? intervals.reduce(function (s, v) { return s + (v - meanInterval) * (v - meanInterval); }, 0) / intervals.length : 0;
  const intervalCv = meanInterval > 0 ? Math.sqrt(variance) / meanInterval : 0;
  if (intervals.length >= 2 && intervalCv > 0.12) {
    errors.push({ beat: 0, type: "tempo", message: "当前挥拍速度不稳定", severity: intervalCv > 0.25 ? "高" : "中", t: beats[0].t, value: round3(intervalCv) });
  }
  if (intervals.length >= 2) {
    for (let i = 1; i < beats.length; i++) {
      const interval = beats[i].interval;
      if (interval === null) continue;
      if (Math.abs(interval - meanInterval) > 0.2 * meanInterval) {
        errors.push({ beat: beats[i].beat, type: "tempo", message: "第" + beats[i].beat + "拍节拍间隔不均", severity: "中", t: beats[i].t, value: round3(interval - meanInterval) });
      }
      if (interval > 1.75 * meanInterval) {
        errors.push({ beat: beats[i].beat, type: "missing", message: "第" + beats[i].beat + "拍前存在漏拍或停顿", severity: "高", t: beats[i].t, value: round3(interval) });
      }
    }
  }

  // 与模板逐拍位置做DTW匹配
  const templateSeq = [];
  for (let i = 0; i < aligned.length; i++) templateSeq.push(pattern.points[i % N]);
  const dtwResult = dtw(aligned.map(function (b) { return { x: b.x, y: b.y }; }), templateSeq);

  // 节拍准确度：相对目标BPM的偏差
  let beatAccuracy = 100;
  if (targetBpm > 0 && intervals.length > 0) {
    const targetInterval = 60 / targetBpm;
    const meanAbsMs = intervals.reduce(function (s, v) { return s + Math.abs(v - targetInterval) * 1000; }, 0) / intervals.length;
    beatAccuracy = Math.max(0, Math.min(100, Math.round(100 - meanAbsMs / 8)));
    beats.forEach(function (b, i) {
      if (i > 0 && b.interval !== null) b.deviationMs = Math.round((b.interval - targetInterval) * 1000);
    });
  } else if (intervals.length > 0) {
    beatAccuracy = Math.max(0, Math.min(100, Math.round(100 - intervalCv * 200)));
  }

  // 扣分
  let penalty = 0;
  for (const err of errors) {
    if (err.type === "position") penalty += err.severity === "高" ? 12 : 8;
    else if (err.type === "amplitude") penalty += 10;
    else if (err.type === "direction") penalty += 15;
    else if (err.type === "tempo" && err.beat === 0) penalty += Math.min(25, Math.round(intervalCv * 100));
    else if (err.type === "tempo") penalty += 8;
    else if (err.type === "missing") penalty += 25;
  }
  const score = Math.max(0, Math.min(100, 100 - penalty));

  const amps = beats.map(function (b) { return b.amplitude; });
  const meanAmp = amps.reduce(function (s, v) { return s + v; }, 0) / amps.length;
  const ampVar = amps.reduce(function (s, v) { return s + (v - meanAmp) * (v - meanAmp); }, 0) / amps.length;
  const amplitudeCv = meanAmp > 0 ? Math.sqrt(ampVar) / meanAmp : 0;

  const feedback = [];
  errors.forEach(function (err) {
    if (feedback.indexOf(err.message) < 0) feedback.push(err.message);
  });
  if (feedback.length === 0) feedback.push("动作规范，击拍点清晰，保持当前节奏");

  return {
    patternId: pattern.id,
    patternName: pattern.name,
    beatCount: aligned.length,
    cycles: round3(aligned.length / N),
    beats: beats,
    errors: errors,
    feedback: feedback,
    score: score,
    dtwDistance: dtwResult.normalized,
    intervalCv: round3(intervalCv),
    meanInterval: round3(meanInterval),
    bpm: meanInterval > 0 ? Math.round(60 / meanInterval) : 0,
    beatAccuracy: beatAccuracy,
    maxAmplitude: round3(Math.max.apply(null, amps)),
    amplitudeCv: round3(amplitudeCv)
  };
}

module.exports = {
  PATTERNS: PATTERNS,
  listPatterns: listPatterns,
  getPattern: getPattern,
  synthesizeTrace: synthesizeTrace,
  detectTurnPoints: detectTurnPoints,
  dtw: dtw,
  evaluatePattern: evaluatePattern
};
