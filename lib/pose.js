"use strict";

// 人体关键点名称，用于标定与轨迹提取
const KEYPOINTS = ["nose", "left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist", "left_hip", "right_hip"];

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// 由一帧标准姿态计算肩宽、臂长、身体中心与自然活动范围
function calibrate(frame) {
  if (!frame) throw new Error("缺少标定帧");
  const kp = frame.keypoints || frame;
  const need = ["left_shoulder", "right_shoulder", "left_elbow", "right_elbow", "left_wrist", "right_wrist"];
  for (const name of need) {
    if (!kp[name] || !isFinite(kp[name].x) || !isFinite(kp[name].y)) throw new Error("关键点不完整：" + name);
  }
  const shoulderWidth = round3(dist(kp.left_shoulder, kp.right_shoulder));
  const leftArm = dist(kp.left_shoulder, kp.left_elbow) + dist(kp.left_elbow, kp.left_wrist);
  const rightArm = dist(kp.right_shoulder, kp.right_elbow) + dist(kp.right_elbow, kp.right_wrist);
  const armLength = round3((leftArm + rightArm) / 2);
  if (shoulderWidth < 0.05 || shoulderWidth > 0.8) throw new Error("肩宽超出合理范围");
  if (armLength < 0.08 || armLength > 1.2) throw new Error("臂长超出合理范围");
  const center = {
    x: round3((kp.left_shoulder.x + kp.right_shoulder.x) / 2),
    y: round3((kp.left_shoulder.y + kp.right_shoulder.y) / 2)
  };
  const reach = round3(armLength * 1.6);
  const range = {
    xMin: round3(clamp(center.x - reach, 0, 1)),
    xMax: round3(clamp(center.x + reach, 0, 1)),
    yMin: round3(clamp(center.y - reach, 0, 1)),
    yMax: round3(clamp(center.y + reach, 0, 1))
  };
  return {
    shoulderWidth: shoulderWidth,
    armLength: armLength,
    center: center,
    reach: reach,
    range: range,
    keypointCount: Object.keys(kp).length
  };
}

// 指数滑动平均平滑，抑制画面抖动
function smooth(frames, alpha) {
  if (!Array.isArray(frames) || frames.length === 0) throw new Error("关键点序列为空");
  const a = alpha === undefined ? 0.35 : alpha;
  const out = [];
  let prev = null;
  for (const frame of frames) {
    const kp = frame.keypoints || frame;
    const next = {};
    for (const name of Object.keys(kp)) {
      const point = kp[name];
      if (!point) continue;
      if (!prev || !prev[name]) next[name] = { x: point.x, y: point.y };
      else next[name] = { x: round3(a * point.x + (1 - a) * prev[name].x), y: round3(a * point.y + (1 - a) * prev[name].y) };
    }
    out.push({ t: frame.t, keypoints: next });
    prev = next;
  }
  return out;
}

// 提取单手轨迹，坐标转换为以身体中心为原点、臂长为单位的相对坐标（y向上为正）
function extractTrajectory(frames, options) {
  if (!Array.isArray(frames) || frames.length < 2) throw new Error("轨迹帧数不足");
  const opts = options || {};
  const hand = opts.hand === "left" ? "left" : "right";
  const wristKey = hand + "_wrist";
  const calibration = opts.calibration || calibrate({ keypoints: frames[0].keypoints || frames[0] });
  const center = calibration.center;
  const arm = calibration.armLength;
  const trace = [];
  for (const frame of frames) {
    const kp = frame.keypoints || frame;
    const wrist = kp[wristKey];
    if (!wrist) throw new Error("缺少手腕关键点：" + wristKey);
    trace.push({
      t: round3(frame.t),
      x: round3((wrist.x - center.x) / arm),
      y: round3((center.y - wrist.y) / arm)
    });
  }
  return withKinematics(trace);
}

// 计算速度、加速度、运动方向与动作幅度
function withKinematics(trace) {
  const out = [];
  for (let i = 0; i < trace.length; i++) {
    const cur = trace[i];
    const prev = i > 0 ? trace[i - 1] : cur;
    const dt = Math.max(0.001, cur.t - prev.t);
    const vx = (cur.x - prev.x) / dt;
    const vy = (cur.y - prev.y) / dt;
    const speed = Math.hypot(vx, vy);
    let accel = 0;
    if (i > 1) {
      const prev2 = trace[i - 2];
      const dt2 = Math.max(0.001, prev.t - prev2.t);
      const pvx = (prev.x - prev2.x) / dt2;
      const pvy = (prev.y - prev2.y) / dt2;
      accel = Math.hypot(vx - pvx, vy - pvy) / dt;
    }
    out.push({
      t: cur.t,
      x: cur.x,
      y: cur.y,
      vx: round3(vx),
      vy: round3(vy),
      speed: round3(speed),
      accel: round3(accel),
      dir: round3(Math.atan2(vy, vx) * 180 / Math.PI),
      amplitude: round3(Math.hypot(cur.x, cur.y))
    });
  }
  return out;
}

// 轨迹统计摘要
function summarize(trace) {
  if (!trace || trace.length === 0) return null;
  let pathLength = 0;
  let maxSpeed = 0;
  let maxAccel = 0;
  let maxAmplitude = 0;
  const amps = [];
  for (let i = 0; i < trace.length; i++) {
    if (i > 0) pathLength += Math.hypot(trace[i].x - trace[i - 1].x, trace[i].y - trace[i - 1].y);
    maxSpeed = Math.max(maxSpeed, trace[i].speed || 0);
    maxAccel = Math.max(maxAccel, trace[i].accel || 0);
    const amp = trace[i].amplitude === undefined ? Math.hypot(trace[i].x, trace[i].y) : trace[i].amplitude;
    maxAmplitude = Math.max(maxAmplitude, amp);
    amps.push(amp);
  }
  const meanAmp = amps.reduce(function (s, v) { return s + v; }, 0) / amps.length;
  const variance = amps.reduce(function (s, v) { return s + (v - meanAmp) * (v - meanAmp); }, 0) / amps.length;
  const ampCv = meanAmp > 0 ? Math.sqrt(variance) / meanAmp : 0;
  return {
    frames: trace.length,
    duration: round3(trace[trace.length - 1].t - trace[0].t),
    pathLength: round3(pathLength),
    maxSpeed: round3(maxSpeed),
    maxAccel: round3(maxAccel),
    maxAmplitude: round3(maxAmplitude),
    meanAmplitude: round3(meanAmp),
    amplitudeCv: round3(ampCv)
  };
}

// 生成标定用合成姿态帧（归一化坐标）
function sampleFrame() {
  return {
    keypoints: {
      nose: { x: 0.5, y: 0.22 },
      left_shoulder: { x: 0.4, y: 0.34 },
      right_shoulder: { x: 0.6, y: 0.34 },
      left_elbow: { x: 0.34, y: 0.48 },
      right_elbow: { x: 0.66, y: 0.48 },
      left_wrist: { x: 0.3, y: 0.62 },
      right_wrist: { x: 0.7, y: 0.62 },
      left_hip: { x: 0.43, y: 0.62 },
      right_hip: { x: 0.57, y: 0.62 }
    }
  };
}

module.exports = {
  KEYPOINTS: KEYPOINTS,
  calibrate: calibrate,
  smooth: smooth,
  extractTrajectory: extractTrajectory,
  withKinematics: withKinematics,
  summarize: summarize,
  sampleFrame: sampleFrame
};
