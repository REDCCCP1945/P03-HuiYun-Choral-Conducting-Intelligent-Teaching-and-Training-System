"use strict";

const patterns = require("./patterns");

const COMMAND_VECTORS = {
  cue: { x: -0.35, y: 0.5 },
  cresc: { x: -0.65, y: 0.2 },
  dim: { x: -0.3, y: -0.35 },
  cutoff: { x: 0, y: -0.6 }
};

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = values.slice().sort(function (a, b) { return a - b; });
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// 皮尔逊相关系数
function pearson(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 2) return 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) { ma += a[i]; mb += b[i]; }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const xa = a[i] - ma;
    const xb = b[i] - mb;
    num += xa * xb;
    da += xa * xa;
    db += xb * xb;
  }
  if (da < 1e-9 || db < 1e-9) return 0;
  return num / Math.sqrt(da * db);
}

function sampleSeries(trace, start, end, dt) {
  const out = [];
  let cursor = 0;
  for (let t = start; t <= end + 1e-9; t += dt) {
    while (cursor < trace.length - 1 && trace[cursor + 1].t < t) cursor += 1;
    const a = trace[cursor];
    const b = trace[Math.min(trace.length - 1, cursor + 1)];
    const span = b.t - a.t;
    const f = span > 1e-6 ? Math.max(0, Math.min(1, (t - a.t) / span)) : 0;
    out.push({ t: t, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  return out;
}

function amplitudeAt(trace, t, halfWindow) {
  const w = halfWindow || 0.15;
  let max = 0;
  for (const p of trace) {
    if (p.t >= t - w && p.t <= t + w) {
      const amp = Math.hypot(p.x, p.y);
      if (amp > max) max = amp;
    }
  }
  return max;
}

// 由期望指令合成左手轨迹：基线摆动叠加指令手势脉冲
function buildLeftTrace(duration, expected, options) {
  const opts = options || {};
  const offset = Number(opts.offset || 0);
  const skipIndex = opts.skipIndex === undefined ? -1 : opts.skipIndex;
  const dt = 0.02;
  const trace = [];
  const pulses = [];
  expected.forEach(function (cmd, index) {
    if (index === skipIndex) return;
    const vec = COMMAND_VECTORS[cmd.type] || COMMAND_VECTORS.cue;
    pulses.push({ t: Number(cmd.t) + offset, vec: vec });
  });
  for (let t = 0; t <= duration + 1e-9; t += dt) {
    let x = -0.15 + 0.08 * Math.sin(2 * Math.PI * 0.4 * t);
    let y = 0.05 + 0.05 * Math.cos(2 * Math.PI * 0.3 * t);
    for (const pulse of pulses) {
      const dist = Math.abs(t - pulse.t);
      const w = Math.max(0, 1 - dist / 0.4);
      if (w > 0) {
        const smooth = w * w * (3 - 2 * w);
        x = x * (1 - smooth) + pulse.vec.x * smooth;
        y = y * (1 - smooth) + pulse.vec.y * smooth;
      }
    }
    trace.push({ t: round3(t), x: round3(x), y: round3(y) });
  }
  return trace;
}

// 构造三种典型双手协调场景，供界面演示与测试使用
function buildScenario(patternId, scenario, bpm) {
  const pattern = patterns.getPattern(patternId || "p4");
  const right = patterns.synthesizeTrace(pattern.id, { bpm: bpm || 80, cycles: 2 });
  const duration = right[right.length - 1].t;
  const beat = 60 / (bpm || 80);
  const expected = [
    { t: round3(beat * 2), type: "cue", target: "T" },
    { t: round3(beat * 4), type: "cresc", target: "" },
    { t: round3(beat * 6), type: "cutoff", target: "S" }
  ];
  if (scenario === "sync") {
    const left = right.map(function (p) { return { t: p.t, x: p.x, y: p.y }; });
    return { patternId: pattern.id, bpm: bpm || 80, right: right, left: left, expected: expected, recognized: [] };
  }
  if (scenario === "lag") {
    const left = buildLeftTrace(duration, expected, { offset: 0.4 });
    const recognized = expected.map(function (cmd) { return { t: round3(cmd.t + 0.4), type: cmd.type, target: cmd.target }; });
    return { patternId: pattern.id, bpm: bpm || 80, right: right, left: left, expected: expected, recognized: recognized };
  }
  if (scenario === "incomplete") {
    const left = buildLeftTrace(duration, expected, { skipIndex: 1 });
    const recognized = [{ t: expected[0].t, type: expected[0].type, target: expected[0].target }, { t: expected[2].t, type: expected[2].type, target: expected[2].target }];
    return { patternId: pattern.id, bpm: bpm || 80, right: right, left: left, expected: expected, recognized: recognized };
  }
  const left = buildLeftTrace(duration, expected, {});
  const recognized = expected.map(function (cmd) { return { t: cmd.t, type: cmd.type, target: cmd.target }; });
  return { patternId: pattern.id, bpm: bpm || 80, right: right, left: left, expected: expected, recognized: recognized };
}

// 诊断左右手协调：相关度、指令完成率、提示滞后、节拍中断与针对性训练任务
function analyze(input, options) {
  const opts = options || {};
  const corrThreshold = opts.corrThreshold === undefined ? 0.65 : opts.corrThreshold;
  const lagThreshold = opts.lagThresholdMs === undefined ? 250 : opts.lagThresholdMs;
  const tolerance = opts.toleranceMs === undefined ? 600 : opts.toleranceMs;
  const ampThreshold = opts.amplitudeThreshold === undefined ? 0.3 : opts.amplitudeThreshold;
  const right = input.right || [];
  const left = input.left || [];
  const expected = input.expected || [];
  const recognized = input.recognized || [];
  if (right.length < 5 || left.length < 5) throw new Error("双手轨迹帧数不足");

  // 右手节拍分析
  const turns = patterns.detectTurnPoints(right);
  let startIdx = turns.findIndex(function (b) { return b.kind === "down"; });
  if (startIdx < 0) startIdx = 0;
  const beats = turns.slice(startIdx);
  const intervals = [];
  for (let i = 1; i < beats.length; i++) intervals.push(beats[i].t - beats[i - 1].t);
  const med = median(intervals);
  const mean = intervals.length ? intervals.reduce(function (s, v) { return s + v; }, 0) / intervals.length : 0;
  const variance = intervals.length ? intervals.reduce(function (s, v) { return s + (v - mean) * (v - mean); }, 0) / intervals.length : 0;
  const beatCv = mean > 0 ? Math.sqrt(variance) / mean : 0;
  const interruptions = intervals.filter(function (v) { return med > 0 && v > 1.6 * med; }).length;
  const rightBpm = med > 0 ? Math.round(60 / med) : 0;

  // 左右手纵向速度相关度
  const start = Math.max(right[0].t, left[0].t);
  const end = Math.min(right[right.length - 1].t, left[left.length - 1].t);
  const dt = 0.02;
  const rSeries = sampleSeries(right, start, end, dt);
  const lSeries = sampleSeries(left, start, end, dt);
  const rVy = [];
  const lVy = [];
  for (let i = 1; i < rSeries.length - 1; i++) {
    rVy.push((rSeries[i + 1].y - rSeries[i - 1].y) / (2 * dt));
    lVy.push((lSeries[i + 1].y - lSeries[i - 1].y) / (2 * dt));
  }
  const correlation = round3(pearson(rVy, lVy));

  // 指令完成率与提示滞后
  const matched = [];
  let completed = 0;
  let cueCount = 0;
  let cueLagSum = 0;
  let lowAmpCount = 0;
  expected.forEach(function (exp) {
    let best = null;
    let bestDelta = Infinity;
    for (const rec of recognized) {
      if (rec.type !== exp.type) continue;
      if (exp.target && rec.target !== exp.target) continue;
      const delta = Math.abs(rec.t - exp.t);
      if (delta < bestDelta) { bestDelta = delta; best = rec; }
    }
    const matchedRec = best && bestDelta <= tolerance / 1000 ? best : null;
    const amp = matchedRec ? amplitudeAt(left, matchedRec.t, 0.15) : amplitudeAt(left, exp.t, 0.25);
    const done = !!matchedRec && amp >= ampThreshold;
    if (done) completed += 1;
    if (amp < ampThreshold) lowAmpCount += 1;
    let lagMs = null;
    if (matchedRec) {
      lagMs = Math.round((matchedRec.t - exp.t) * 1000);
      if (exp.type === "cue") {
        cueCount += 1;
        cueLagSum += Math.abs(lagMs);
      }
    }
    matched.push({ type: exp.type, target: exp.target || "", expectedT: exp.t, recognizedT: matchedRec ? matchedRec.t : null, lagMs: lagMs, amplitude: round3(amp), completed: done });
  });
  const completionRate = expected.length ? round3(completed / expected.length) : 1;
  const meanCueLagMs = cueCount ? Math.round(cueLagSum / cueCount) : 0;
  let leftMaxAmplitude = 0;
  for (const p of left) leftMaxAmplitude = Math.max(leftMaxAmplitude, Math.hypot(p.x, p.y));

  const issues = [];
  if (correlation > corrThreshold) {
    issues.push({ code: "syncImitation", label: "双手同步模仿", detail: "左右手纵向速度相关系数 r=" + correlation + "，超过阈值" + corrThreshold, severity: "高" });
  }
  if (meanCueLagMs > lagThreshold) {
    issues.push({ code: "cueLag", label: "左手提示滞后", detail: "声部提示平均滞后" + meanCueLagMs + "ms，超过阈值" + lagThreshold + "ms", severity: "中" });
  }
  if (interruptions > 0) {
    issues.push({ code: "beatInterruption", label: "右手节拍中断", detail: "检测到" + interruptions + "处击拍间隔超过中位数的1.6倍", severity: "高" });
  }
  if (completionRate < 1) {
    issues.push({ code: "incomplete", label: "左手指令未完成", detail: "指令完成" + completed + "/" + expected.length + "，完成率" + Math.round(completionRate * 100) + "%", severity: "中" });
  }
  if (lowAmpCount > 0) {
    issues.push({ code: "lowAmplitude", label: "左手动作幅度不足", detail: "有" + lowAmpCount + "项指令左手幅度低于" + ampThreshold + "臂长", severity: "中" });
  }
  if (beatCv > 0.12) {
    issues.push({ code: "unstableBeat", label: "右手节拍不稳", detail: "右手击拍间隔变异系数" + round3(beatCv) + "，超过0.12", severity: "中" });
  }

  let penalty = 0;
  if (correlation > corrThreshold) penalty += 20;
  if (meanCueLagMs > lagThreshold) penalty += Math.min(20, Math.round(meanCueLagMs / 20));
  if (interruptions > 0) penalty += 15 * Math.min(2, interruptions);
  penalty += Math.round((1 - completionRate) * 30);
  if (lowAmpCount > 0) penalty += 10;
  if (beatCv > 0.12) penalty += Math.min(15, Math.round(beatCv * 60));
  const score = Math.max(0, Math.min(100, 100 - penalty));

  return {
    score: score,
    correlation: correlation,
    corrThreshold: corrThreshold,
    completionRate: completionRate,
    expectedCount: expected.length,
    completedCount: completed,
    meanCueLagMs: meanCueLagMs,
    beatCount: beats.length,
    rightBpm: rightBpm,
    rightBeatCv: round3(beatCv),
    interruptions: interruptions,
    leftMaxAmplitude: round3(leftMaxAmplitude),
    matched: matched,
    issues: issues,
    drills: generateDrills(issues)
  };
}

// 根据诊断问题生成针对性训练任务
function generateDrills(issues) {
  const catalog = {
    syncImitation: { title: "左手独立提示练习", description: "右手保持稳定挥拍，左手仅在指定拍点完成声部进入提示，避免与右手同向同步摆动。", target: "左右手纵向速度相关系数≤0.65", minutes: 8 },
    cueLag: { title: "左手提前量练习", description: "在目标拍点前1拍启动左手提示动作，使声部进入与击拍点对齐。", target: "提示滞后≤250ms", minutes: 6 },
    beatInterruption: { title: "右手节拍保持练习", description: "左手完成提示动作期间，右手击拍间隔保持均匀，不因分心停顿。", target: "击拍间隔波动≤10%", minutes: 6 },
    incomplete: { title: "声部提示分解练习", description: "先单独练习左手进入、渐强与分声部停止手势，再与右手合练。", target: "指令完成率100%", minutes: 8 },
    lowAmplitude: { title: "左手动作幅度练习", description: "左手提示手势展开至臂长的0.4倍以上，保证虚拟合唱团与队员可清晰辨认。", target: "提示幅度≥0.4臂长", minutes: 5 },
    unstableBeat: { title: "稳定拍专项练习", description: "跟随节拍器完成四拍子与三拍子连续挥拍，保持击拍间隔均匀。", target: "击拍间隔变异系数≤0.10", minutes: 6 }
  };
  return issues.map(function (issue) {
    const item = catalog[issue.code] || { title: "综合协调练习", description: "按诊断结果重复练习受影响片段。", target: "消除诊断问题", minutes: 5 };
    return { code: issue.code, title: item.title, description: item.description, target: item.target, minutes: item.minutes };
  });
}

module.exports = {
  pearson: pearson,
  buildLeftTrace: buildLeftTrace,
  buildScenario: buildScenario,
  analyze: analyze,
  generateDrills: generateDrills
};
