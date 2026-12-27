"use strict";

const patterns = require("./patterns");

// 虚拟合唱团四个声部
const PARTS = [
  { code: "S", name: "女高音", midi: 72 },
  { code: "A", name: "女低音", midi: 67 },
  { code: "T", name: "男高音", midi: 60 },
  { code: "B", name: "男低音", midi: 48 }
];

// 力度层级：按挥拍幅度与基准幅度的比值划分
const DYNAMICS = [
  { level: "pp", label: "极弱", max: 0.6, gain: 0.3 },
  { level: "p", label: "弱", max: 0.8, gain: 0.45 },
  { level: "mp", label: "中弱", max: 1.0, gain: 0.6 },
  { level: "mf", label: "中强", max: 1.25, gain: 0.75 },
  { level: "f", label: "强", max: 1.5, gain: 0.9 },
  { level: "ff", label: "很强", max: Infinity, gain: 1.0 }
];
const REFERENCE_AMPLITUDE = 0.5;
const MIN_BPM = 40;
const MAX_BPM = 160;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function dynamicFor(amplitude) {
  const ratio = amplitude / REFERENCE_AMPLITUDE;
  const found = DYNAMICS.find(function (d) { return ratio < d.max; }) || DYNAMICS[DYNAMICS.length - 1];
  return { level: found.level, label: found.label, gain: found.gain, ratio: Math.round(ratio * 100) / 100 };
}

function dynamicIndex(level) {
  return DYNAMICS.findIndex(function (d) { return d.level === level; });
}

// 由击拍点时间序列估计有效速度：最近三个间隔加权平滑
function estimateBpm(intervals) {
  if (!intervals.length) return 0;
  const recent = intervals.slice(-3);
  let weightSum = 0;
  let value = 0;
  recent.forEach(function (interval, i) {
    const weight = i + 1;
    weightSum += weight;
    value += weight * interval;
  });
  const avg = value / weightSum;
  return clamp(60 / avg, MIN_BPM, MAX_BPM);
}

// 按指挥轨迹与左手指令模拟虚拟合唱团响应
function simulate(trace, options) {
  const opts = options || {};
  const commands = (opts.commands || []).slice().sort(function (a, b) { return a.t - b.t; });
  const turns = patterns.detectTurnPoints(trace, opts);
  let startIdx = turns.findIndex(function (b) { return b.kind === "down"; });
  if (startIdx < 0) startIdx = 0;
  const beats = turns.slice(startIdx);
  const beatEvents = beats.map(function (b, i) {
    return { t: b.t, type: "beat", beat: i + 1, amplitude: b.amplitude, x: b.x, y: b.y };
  });
  const cmdEvents = commands.map(function (c) {
    return { t: Number(c.t), type: "command", command: c.type, part: c.part || "", target: c.target || "" };
  });
  const events = beatEvents.concat(cmdEvents).sort(function (a, b) { return a.t - b.t; });

  const timeline = [];
  const intervals = [];
  const entries = [];
  const cutoffs = [];
  const dynamicsTrail = [];
  let activeParts = [];
  let currentBpm = 0;
  let hold = false;
  let lastBeatTime = null;
  let dynamicLevel = "mp";

  for (const ev of events) {
    if (ev.type === "beat") {
      if (lastBeatTime !== null) {
        const interval = ev.t - lastBeatTime;
        if (interval > 0.05 && interval < 5) intervals.push(interval);
      }
      lastBeatTime = ev.t;
      currentBpm = estimateBpm(intervals) || (opts.targetBpm || 0);
      const dyn = dynamicFor(ev.amplitude);
      dynamicLevel = dyn.level;
      dynamicsTrail.push({ t: ev.t, level: dyn.level, gain: dyn.gain, ratio: dyn.ratio });
      if (activeParts.length === 0 && entries.length === 0 && opts.autoEntry !== false) {
        activeParts = PARTS.map(function (p) { return p.code; });
        entries.push({ t: ev.t, parts: activeParts.slice(), type: "起拍" });
      }
      timeline.push({
        t: Math.round(ev.t * 1000) / 1000, kind: "beat", beat: ev.beat, bpm: Math.round(currentBpm * 10) / 10,
        dynamic: dynamicLevel, gain: dyn.gain, activeParts: activeParts.slice(), hold: hold
      });
    } else {
      const cmd = ev.command;
      if (cmd === "cue" && ev.part) {
        if (activeParts.indexOf(ev.part) < 0) {
          activeParts.push(ev.part);
          entries.push({ t: ev.t, parts: [ev.part], type: "声部进入" });
        }
      } else if (cmd === "cutoff") {
        if (ev.part) {
          activeParts = activeParts.filter(function (code) { return code !== ev.part; });
          cutoffs.push({ t: ev.t, parts: [ev.part], type: "分声部停止" });
        } else {
          const stopped = activeParts.slice();
          activeParts = [];
          cutoffs.push({ t: ev.t, parts: stopped, type: "收拍" });
        }
      } else if (cmd === "cresc" || cmd === "dim") {
        const idx = dynamicIndex(dynamicLevel);
        const next = clamp(idx + (cmd === "cresc" ? 1 : -1), 0, DYNAMICS.length - 1);
        dynamicLevel = DYNAMICS[next].level;
        const dyn = DYNAMICS[next];
        dynamicsTrail.push({ t: ev.t, level: dyn.level, gain: dyn.gain, ratio: Math.round(dyn.gain / 0.75 * 100) / 100 });
      } else if (cmd === "fermata") {
        hold = !hold;
      }
      timeline.push({
        t: Math.round(ev.t * 1000) / 1000, kind: "command", command: cmd, part: ev.part || "",
        bpm: Math.round(currentBpm * 10) / 10, dynamic: dynamicLevel, activeParts: activeParts.slice(), hold: hold
      });
    }
  }

  const bpmValues = timeline.filter(function (s) { return s.kind === "beat" && s.bpm > 0; }).map(function (s) { return s.bpm; });
  const levels = dynamicsTrail.map(function (d) { return dynamicIndex(d.level); });
  const minLevel = levels.length ? Math.min.apply(null, levels) : 0;
  const maxLevel = levels.length ? Math.max.apply(null, levels) : 0;
  let tempoFollows = false;
  if (bpmValues.length >= 4) {
    const first = bpmValues[0];
    const last = bpmValues[bpmValues.length - 1];
    tempoFollows = Math.abs(last - first) >= 2 || Math.abs(last - (opts.targetBpm || first)) <= 8;
  }
  return {
    beatCount: beats.length,
    avgBpm: bpmValues.length ? Math.round(bpmValues.reduce(function (s, v) { return s + v; }, 0) / bpmValues.length * 10) / 10 : 0,
    minBpm: bpmValues.length ? Math.min.apply(null, bpmValues) : 0,
    maxBpm: bpmValues.length ? Math.max.apply(null, bpmValues) : 0,
    startBpm: bpmValues.length ? bpmValues[0] : 0,
    endBpm: bpmValues.length ? bpmValues[bpmValues.length - 1] : 0,
    finalDynamic: dynamicLevel,
    dynamicRange: { min: DYNAMICS[minLevel].level, max: DYNAMICS[maxLevel].level, span: maxLevel - minLevel },
    entries: entries,
    cutoffs: cutoffs,
    hold: hold,
    tempoFollows: tempoFollows,
    dynamicsTrail: dynamicsTrail,
    timeline: timeline
  };
}

module.exports = {
  PARTS: PARTS,
  DYNAMICS: DYNAMICS,
  REFERENCE_AMPLITUDE: REFERENCE_AMPLITUDE,
  dynamicFor: dynamicFor,
  estimateBpm: estimateBpm,
  simulate: simulate
};
