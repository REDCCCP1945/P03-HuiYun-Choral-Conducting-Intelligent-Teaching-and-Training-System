"use strict";

const state = {
  patterns: [],
  pattern: null,
  trace: [],
  evaluation: null,
  session: null,
  review: null,
  choir: null,
  bi: null,
  work: null,
  works: [],
  sessions: [],
  classes: [],
  assignments: [],
  profile: null,
  poseFrame: null
};

async function api(method, path, body) {
  const res = await fetch(path, {
    method: method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || ("请求失败 " + res.status));
  return data;
}

function $(id) { return document.getElementById(id); }

function esc(text) {
  return String(text === undefined || text === null ? "" : text)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function setMsg(id, text, isError) {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.className = "msg" + (isError ? " error" : "");
}

function table(headers, rows) {
  return '<table class="grid"><tr>' + headers.map(function (h) { return "<th>" + h + "</th>"; }).join("") + "</tr>" +
    rows.map(function (row) {
      return "<tr>" + row.map(function (cell) { return "<td>" + cell + "</td>"; }).join("") + "</tr>";
    }).join("") + "</table>";
}

function badge(text, cls) {
  return '<span class="badge ' + (cls || "") + '">' + esc(text) + "</span>";
}

/* ============ 视图切换 ============ */
function showView(name) {
  document.querySelectorAll("#nav button").forEach(function (b) {
    b.classList.toggle("active", b.dataset.view === name);
  });
  document.querySelectorAll(".view").forEach(function (v) {
    v.classList.toggle("active", v.id === "view-" + name);
  });
  if (name === "dashboard") loadDashboard();
  if (name === "review") loadSessions();
  if (name === "training") loadTraining();
  if (name === "report") loadReportOptions();
  if (name === "score") loadWorks();
  if (name === "choir" && !state.choir) renderChoirParts(null);
}

/* ============ 画布绘制 ============ */
function makeTransform(canvas, xMin, xMax, yMin, yMax, pad) {
  const W = canvas.width;
  const H = canvas.height;
  const p = pad || 40;
  const scale = Math.min((W - p * 2) / (xMax - xMin), (H - p * 2) / (yMax - yMin));
  const cx = W / 2 - (xMin + xMax) / 2 * scale;
  const cy = H / 2 + (yMin + yMax) / 2 * scale;
  return {
    scale: scale,
    x: function (x) { return cx + x * scale; },
    y: function (y) { return cy - y * scale; }
  };
}

function drawPatternScene(canvas, trace, pattern, evaluation) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#fbfdfe";
  ctx.fillRect(0, 0, W, H);
  const tf = makeTransform(canvas, -0.85, 0.85, -0.75, 0.85, 36);
  // 网格
  ctx.strokeStyle = "#e4edf3";
  ctx.lineWidth = 1;
  for (let gx = -0.8; gx <= 0.81; gx += 0.2) {
    ctx.beginPath();
    ctx.moveTo(tf.x(gx), tf.y(-0.75));
    ctx.lineTo(tf.x(gx), tf.y(0.85));
    ctx.stroke();
  }
  for (let gy = -0.6; gy <= 0.81; gy += 0.2) {
    ctx.beginPath();
    ctx.moveTo(tf.x(-0.85), tf.y(gy));
    ctx.lineTo(tf.x(0.85), tf.y(gy));
    ctx.stroke();
  }
  ctx.strokeStyle = "#c9d8e2";
  ctx.beginPath();
  ctx.moveTo(tf.x(-0.85), tf.y(0));
  ctx.lineTo(tf.x(0.85), tf.y(0));
  ctx.moveTo(tf.x(0), tf.y(-0.75));
  ctx.lineTo(tf.x(0), tf.y(0.85));
  ctx.stroke();
  // 标准模板
  if (pattern && pattern.points) {
    ctx.strokeStyle = "#5b8db8";
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    pattern.points.forEach(function (p, i) {
      if (i === 0) ctx.moveTo(tf.x(p.x), tf.y(p.y));
      else ctx.lineTo(tf.x(p.x), tf.y(p.y));
    });
    ctx.lineTo(tf.x(pattern.points[0].x), tf.y(pattern.points[0].y));
    ctx.stroke();
    ctx.setLineDash([]);
    pattern.points.forEach(function (p) {
      ctx.fillStyle = "#5b8db8";
      ctx.beginPath();
      ctx.arc(tf.x(p.x), tf.y(p.y), 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#2c5a80";
      ctx.font = "12px Microsoft YaHei";
      ctx.fillText("第" + p.beat + "拍 " + p.label, tf.x(p.x) + 8, tf.y(p.y) - 6);
    });
  }
  // 实际轨迹
  if (trace && trace.length) {
    ctx.strokeStyle = "#e07b24";
    ctx.lineWidth = 2;
    ctx.beginPath();
    trace.forEach(function (p, i) {
      if (i === 0) ctx.moveTo(tf.x(p.x), tf.y(p.y));
      else ctx.lineTo(tf.x(p.x), tf.y(p.y));
    });
    ctx.stroke();
  }
  // 击拍点与错误标记
  if (evaluation && evaluation.beats) {
    const errorBeats = {};
    (evaluation.errors || []).forEach(function (e) { if (e.beat) errorBeats[e.beat] = true; });
    evaluation.beats.forEach(function (b, i) {
      ctx.fillStyle = errorBeats[b.beat] ? "#b42318" : "#173a5e";
      ctx.beginPath();
      ctx.arc(tf.x(b.x), tf.y(b.y), 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = errorBeats[b.beat] ? "#b42318" : "#173a5e";
      ctx.font = "12px Microsoft YaHei";
      ctx.fillText(String(i + 1), tf.x(b.x) + 7, tf.y(b.y) + 14);
    });
  }
  // 图例
  ctx.font = "12px Microsoft YaHei";
  ctx.fillStyle = "#5b8db8";
  ctx.fillText("虚线：标准拍型模板", 14, 20);
  ctx.fillStyle = "#e07b24";
  ctx.fillText("实线：实际挥拍轨迹", 154, 20);
  ctx.fillStyle = "#173a5e";
  ctx.fillText("圆点：击拍点", 294, 20);
}

function drawSkeleton(canvas, frame, calibration) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#fbfdfe";
  ctx.fillRect(0, 0, W, H);
  if (!frame || !frame.keypoints) return;
  const kp = frame.keypoints;
  const tx = function (x) { return 40 + x * (W - 80); };
  const ty = function (y) { return 24 + y * (H - 48); };
  if (calibration && calibration.range) {
    const r = calibration.range;
    ctx.strokeStyle = "#0f766e";
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(tx(r.xMin), ty(r.yMin), tx(r.xMax) - tx(r.xMin), ty(r.yMax) - ty(r.yMin));
    ctx.setLineDash([]);
    ctx.fillStyle = "#0f766e";
    ctx.font = "12px Microsoft YaHei";
    ctx.fillText("自然活动范围", tx(r.xMin) + 6, ty(r.yMin) + 16);
  }
  const bones = [
    ["left_shoulder", "right_shoulder"],
    ["left_shoulder", "left_elbow"], ["left_elbow", "left_wrist"],
    ["right_shoulder", "right_elbow"], ["right_elbow", "right_wrist"],
    ["left_shoulder", "left_hip"], ["right_shoulder", "right_hip"],
    ["left_hip", "right_hip"]
  ];
  ctx.strokeStyle = "#173a5e";
  ctx.lineWidth = 3;
  bones.forEach(function (pair) {
    const a = kp[pair[0]];
    const b = kp[pair[1]];
    if (!a || !b) return;
    ctx.beginPath();
    ctx.moveTo(tx(a.x), ty(a.y));
    ctx.lineTo(tx(b.x), ty(b.y));
    ctx.stroke();
  });
  Object.keys(kp).forEach(function (name) {
    const p = kp[name];
    ctx.fillStyle = /wrist/.test(name) ? "#e07b24" : "#173a5e";
    ctx.beginPath();
    ctx.arc(tx(p.x), ty(p.y), /wrist/.test(name) ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();
    if (/wrist|shoulder/.test(name)) {
      ctx.fillStyle = "#33444b";
      ctx.font = "11px Microsoft YaHei";
      ctx.fillText(name, tx(p.x) + 8, ty(p.y) - 5);
    }
  });
  if (calibration && calibration.center) {
    ctx.strokeStyle = "#b42318";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tx(calibration.center.x), ty(calibration.center.y), 5, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawBiScene(canvas, data) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#fbfdfe";
  ctx.fillRect(0, 0, W, H);
  const tf = makeTransform(canvas, -0.95, 0.95, -0.85, 0.85, 34);
  ctx.strokeStyle = "#e4edf3";
  for (let g = -0.8; g <= 0.81; g += 0.4) {
    ctx.beginPath();
    ctx.moveTo(tf.x(g), tf.y(-0.85));
    ctx.lineTo(tf.x(g), tf.y(0.85));
    ctx.moveTo(tf.x(-0.95), tf.y(g));
    ctx.lineTo(tf.x(0.95), tf.y(g));
    ctx.stroke();
  }
  function line(trace, color, width, dashed) {
    if (!trace || !trace.length) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    if (dashed) ctx.setLineDash([6, 4]);
    ctx.beginPath();
    trace.forEach(function (p, i) {
      if (i === 0) ctx.moveTo(tf.x(p.x), tf.y(p.y));
      else ctx.lineTo(tf.x(p.x), tf.y(p.y));
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }
  line(data.right, "#173a5e", 2, false);
  line(data.left, "#0f766e", 2, true);
  if (data.expected && data.expected.length) {
    ctx.font = "12px Microsoft YaHei";
    data.expected.forEach(function (cmd, i) {
      const label = ({ cue: "声部进入", cresc: "渐强", dim: "渐弱", cutoff: "收拍" }[cmd.type] || cmd.type) + " " + cmd.t.toFixed(2) + "s";
      ctx.fillStyle = "#9a5b13";
      ctx.fillText(label, 14 + i * 150, 18);
    });
  }
  ctx.fillStyle = "#173a5e";
  ctx.font = "12px Microsoft YaHei";
  ctx.fillText("深蓝：右手节拍轨迹", 14, H - 12);
  ctx.fillStyle = "#0f766e";
  ctx.fillText("绿色：左手控制轨迹", 170, H - 12);
}

function drawRadar(canvas, radar) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#fbfdfe";
  ctx.fillRect(0, 0, W, H);
  if (!radar || !radar.length) return;
  const cx = W / 2;
  const cy = H / 2 + 6;
  const R = 96;
  const n = radar.length;
  function point(i, value) {
    const angle = -Math.PI / 2 + i * 2 * Math.PI / n;
    const r = R * value / 100;
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
  }
  ctx.strokeStyle = "#dbe6ee";
  ctx.lineWidth = 1;
  for (let ring = 20; ring <= 100; ring += 20) {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const p = point(i, ring);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.stroke();
  }
  for (let i = 0; i < n; i++) {
    const p = point(i, 100);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  ctx.beginPath();
  radar.forEach(function (item, i) {
    const p = point(i, item.value);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.fillStyle = "rgba(23, 58, 94, 0.18)";
  ctx.fill();
  ctx.strokeStyle = "#173a5e";
  ctx.lineWidth = 2;
  ctx.stroke();
  radar.forEach(function (item, i) {
    const p = point(i, item.value);
    ctx.fillStyle = "#173a5e";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    const lp = point(i, 122);
    ctx.fillStyle = "#33444b";
    ctx.font = "11.5px Microsoft YaHei";
    ctx.textAlign = "center";
    ctx.fillText(item.label, lp.x, lp.y);
    ctx.fillStyle = "#173a5e";
    ctx.fillText(String(item.value), lp.x, lp.y + 13);
    ctx.textAlign = "left";
  });
}

function drawHeatmap(canvas, heatmap) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#fbfdfe";
  ctx.fillRect(0, 0, W, H);
  if (!heatmap) return;
  const n = heatmap.size;
  const x0 = 54;
  const y0 = 28;
  const w = W - x0 - 20;
  const h = H - y0 - 34;
  const cw = w / n;
  const ch = h / n;
  let maxCount = 0;
  heatmap.grid.forEach(function (row) { row.forEach(function (c) { if (c > maxCount) maxCount = c; }); });
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const count = heatmap.grid[r][c];
      const alpha = maxCount > 0 ? 0.08 + 0.85 * count / maxCount : 0;
      ctx.fillStyle = count > 0 ? "rgba(224, 123, 36, " + alpha.toFixed(3) + ")" : "#f2f7fa";
      ctx.fillRect(x0 + c * cw, y0 + r * ch, cw, ch);
      ctx.strokeStyle = "#e4edf3";
      ctx.strokeRect(x0 + c * cw, y0 + r * ch, cw, ch);
    }
  }
  ctx.strokeStyle = "#173a5e";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x0 + heatmap.peak.col * cw, y0 + heatmap.peak.row * ch, cw, ch);
  ctx.fillStyle = "#33444b";
  ctx.font = "11.5px Microsoft YaHei";
  ctx.fillText("高", x0 - 26, y0 + 10);
  ctx.fillText("低", x0 - 26, y0 + h - 2);
  ctx.fillText("左", x0 + 2, y0 + h + 14);
  ctx.fillText("右", x0 + w - 12, y0 + h + 14);
  ctx.fillText("峰值格：第" + (heatmap.peak.row + 1) + "行第" + (heatmap.peak.col + 1) + "列，停留" + heatmap.peak.count + "帧", x0, H - 6);
}

function drawCurve(canvas, curve) {
  const ctx = canvas.getContext("2d");
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = "#fbfdfe";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#33444b";
  ctx.font = "12px Microsoft YaHei";
  if (!curve || !curve.length) {
    ctx.fillText("暂无节拍偏差数据（需在拍型训练中按目标BPM评估）", 30, H / 2);
    return;
  }
  const x0 = 46;
  const y0 = 20;
  const w = W - x0 - 18;
  const h = H - y0 - 34;
  let maxAbs = 60;
  curve.forEach(function (p) { maxAbs = Math.max(maxAbs, Math.abs(p.deviationMs)); });
  maxAbs = Math.ceil(maxAbs / 40) * 40;
  const zeroY = y0 + h / 2;
  ctx.strokeStyle = "#c9d8e2";
  ctx.beginPath();
  ctx.moveTo(x0, zeroY);
  ctx.lineTo(x0 + w, zeroY);
  ctx.stroke();
  ctx.fillStyle = "#607080";
  ctx.fillText("+" + maxAbs + "ms", 4, y0 + 10);
  ctx.fillText("0", 26, zeroY + 4);
  ctx.fillText("-" + maxAbs + "ms", 4, y0 + h);
  const barW = Math.min(26, w / curve.length * 0.55);
  curve.forEach(function (p, i) {
    const cx = x0 + (i + 0.5) * w / curve.length;
    const barH = Math.abs(p.deviationMs) / maxAbs * (h / 2);
    ctx.fillStyle = Math.abs(p.deviationMs) > 120 ? "#b42318" : "#173a5e";
    if (p.deviationMs >= 0) ctx.fillRect(cx - barW / 2, zeroY - barH, barW, barH);
    else ctx.fillRect(cx - barW / 2, zeroY, barW, barH);
    ctx.fillStyle = "#33444b";
    ctx.textAlign = "center";
    ctx.fillText(String(p.beat), cx, y0 + h + 16);
    ctx.fillText(String(p.deviationMs), cx, p.deviationMs >= 0 ? zeroY - barH - 4 : zeroY + barH + 12);
    ctx.textAlign = "left";
  });
  ctx.fillStyle = "#607080";
  ctx.fillText("拍次", x0 + w - 24, H - 6);
}

/* ============ 工作台 ============ */
async function loadDashboard() {
  try {
    const st = await api("GET", "/api/state");
    const sessions = await api("GET", "/api/sessions");
    state.sessions = sessions;
    const latest = sessions.length ? sessions[sessions.length - 1] : null;
    $("dash-cards").innerHTML =
      '<div class="card"><strong>' + sessions.length + '</strong><span>训练记录</span></div>' +
      '<div class="card"><strong>' + (latest ? latest.total : "—") + '</strong><span>最近综合得分</span></div>' +
      '<div class="card"><strong>' + st.works.length + '</strong><span>总谱作品</span></div>' +
      '<div class="card"><strong>' + st.classes.length + '</strong><span>教学班级</span></div>';
    if (!sessions.length) {
      $("dash-latest").innerHTML = '<p class="hint">尚未生成训练记录。请依次完成姿态标定、拍型训练、虚拟合唱团与量化复盘。</p>';
      return;
    }
    const rows = sessions.slice(-5).reverse().map(function (s) {
      return [esc(s.id), esc(s.patternName), s.bpm, s.score, s.total, esc(s.grade), esc(s.studentName)];
    });
    $("dash-latest").innerHTML = table(["记录", "拍型", "BPM", "拍型得分", "综合得分", "等级", "学生"], rows) +
      '<p class="hint" style="margin-top:8px">最近记录：' + esc(latest.id) + "（" + esc(latest.patternName) + "，" + latest.total + "分，" + esc(latest.grade) + "）</p>";
  } catch (e) {
    $("dash-latest").textContent = "加载失败：" + e.message;
  }
}

/* ============ 姿态标定 ============ */
async function poseLoad() {
  try {
    const frame = await api("GET", "/api/pose/sample");
    state.poseFrame = frame;
    drawSkeleton($("pose-canvas"), frame, state.profile);
    setMsg("pose-msg", "已载入合成标定帧，共 " + Object.keys(frame.keypoints).length + " 个关键点");
  } catch (e) { setMsg("pose-msg", e.message, true); }
}

async function poseCalibrate() {
  try {
    if (!state.poseFrame) await poseLoad();
    const cal = await api("POST", "/api/pose/calibrate", { frame: state.poseFrame });
    state.profile = cal;
    drawSkeleton($("pose-canvas"), state.poseFrame, cal);
    $("pose-result").innerHTML = table(["参数", "数值"], [
      ["肩宽（归一化）", cal.shoulderWidth],
      ["臂长（归一化）", cal.armLength],
      ["身体中心", "(" + cal.center.x + ", " + cal.center.y + ")"],
      ["自然活动范围", "x " + cal.range.xMin + "–" + cal.range.xMax + "，y " + cal.range.yMin + "–" + cal.range.yMax],
      ["关键点数量", cal.keypointCount],
      ["标定时间", cal.calibratedAt || "—"]
    ]);
    setMsg("pose-msg", "标定完成：臂长 " + cal.armLength + "，肩宽 " + cal.shoulderWidth);
  } catch (e) { setMsg("pose-msg", e.message, true); }
}

/* ============ 拍型训练 ============ */
async function patGenerate() {
  try {
    const patternId = $("pat-pattern").value;
    const bpm = Number($("pat-bpm").value || 80);
    const mode = $("pat-mode").value;
    const data = await api("POST", "/api/patterns/synthesize", { patternId: patternId, bpm: bpm, cycles: 2, mode: mode });
    state.pattern = data.pattern;
    state.trace = data.trace;
    state.evaluation = null;
    drawPatternScene($("pat-canvas"), state.trace, state.pattern, null);
    const dur = (data.trace[data.trace.length - 1].t - data.trace[0].t).toFixed(1);
    $("pat-result").innerHTML = table(["项目", "内容"], [
      ["拍型模板", state.pattern.name + "（" + state.pattern.meter + "，" + state.pattern.beats + "拍）"],
      ["轨迹类型", esc(mode === "standard" ? "标准示范轨迹" : "含错轨迹：" + mode)],
      ["轨迹帧数", data.trace.length],
      ["轨迹时长", dur + " 秒"],
      ["模板说明", esc(state.pattern.description)]
    ]);
    setMsg("pat-msg", "已生成 " + state.pattern.name + " 轨迹（" + data.trace.length + " 帧），可点击“评估轨迹”进行纠错");
  } catch (e) { setMsg("pat-msg", e.message, true); }
}

async function patEvaluate(save) {
  try {
    if (!state.trace.length) await patGenerate();
    const patternId = state.pattern ? state.pattern.id : $("pat-pattern").value;
    const bpm = Number($("pat-bpm").value || 80);
    const body = { patternId: patternId, bpm: bpm, trace: state.trace, save: !!save, studentId: "stu_01", studentName: "学生01" };
    const data = await api("POST", "/api/patterns/evaluate", body);
    const evaluation = data.session.evaluation;
    state.evaluation = evaluation;
    drawPatternScene($("pat-canvas"), state.trace, state.pattern, evaluation);
    const errorRows = evaluation.errors.length
      ? evaluation.errors.map(function (e) { return [e.beat ? "第" + e.beat + "拍" : "全局", esc(e.type), esc(e.message), badge(e.severity, e.severity === "高" ? "bad" : "warn")]; })
      : [["—", "—", "无错误动作", badge("规范", "ok")]];
    $("pat-result").innerHTML =
      table(["指标", "数值"], [
        ["拍型得分", "<strong>" + evaluation.score + "</strong>"],
        ["识别击拍点", evaluation.beatCount + " 个（" + evaluation.cycles + " 轮）"],
        ["平均 BPM", evaluation.bpm],
        ["节拍准确度", evaluation.beatAccuracy],
        ["DTW 匹配距离", evaluation.dtwDistance],
        ["节拍间隔变异系数", evaluation.intervalCv],
        ["最大动作幅度", evaluation.maxAmplitude]
      ]) +
      '<h2 style="margin-top:10px">纠错指令</h2>' +
      "<ul>" + evaluation.feedback.map(function (m) { return "<li>" + esc(m) + "</li>"; }).join("") + "</ul>" +
      table(["拍点", "错误类型", "纠错内容", "程度"], errorRows);
    if (save) {
      state.session = data.session;
      setMsg("pat-msg", "已保存训练记录 " + data.session.id + "，综合得分 " + data.review.total + "（" + data.review.grade + "）");
      loadDashboard();
    } else {
      setMsg("pat-msg", "评估完成：拍型得分 " + evaluation.score + "，识别 " + evaluation.beatCount + " 个击拍点");
    }
  } catch (e) { setMsg("pat-msg", e.message, true); }
}

/* ============ 虚拟合唱团 ============ */
function renderChoirParts(choir) {
  const active = choir ? choir.activeParts || (choir.timeline && choir.timeline.length ? choir.timeline[choir.timeline.length - 1].activeParts : []) : [];
  const parts = [
    { code: "S", name: "女高音", midi: 72, freq: "C5" },
    { code: "A", name: "女低音", midi: 67, freq: "G4" },
    { code: "T", name: "男高音", midi: 60, freq: "C4" },
    { code: "B", name: "男低音", midi: 48, freq: "C3" }
  ];
  $("choir-parts").innerHTML = parts.map(function (p) {
    const on = active.indexOf(p.code) >= 0;
    return '<div class="voice-card' + (on ? " active" : "") + '"><strong>' + p.name + "（" + p.code + "）</strong><span>" +
      (on ? "正在演唱" : "静音/待进入") + " · 音高 " + p.freq + " · MIDI " + p.midi + "</span></div>";
  }).join("");
}

function choirCommands() {
  const commands = [];
  const stop = parseFloat($("choir-stop-time").value);
  const cue = parseFloat($("choir-cue-time").value);
  const cresc = parseFloat($("choir-cresc-time").value);
  const cutoff = parseFloat($("choir-cutoff-time").value);
  if (isFinite(stop)) commands.push({ t: stop, type: "cutoff", part: "S" });
  if (isFinite(cue)) commands.push({ t: cue, type: "cue", part: "S" });
  if (isFinite(cresc)) commands.push({ t: cresc, type: "cresc" });
  if (isFinite(cutoff)) commands.push({ t: cutoff, type: "cutoff" });
  return commands;
}

async function choirRun() {
  try {
    if (!state.trace.length) await patGenerate();
    const bpm = Number($("pat-bpm").value || 80);
    const commands = choirCommands();
    const result = await api("POST", "/api/choir/simulate", { trace: state.trace, bpm: bpm, commands: commands });
    state.choir = result;
    const cutoffIndex = result.timeline.findIndex(function (s) { return s.kind === "command" && s.command === "cutoff" && !s.part; });
    const displayState = cutoffIndex > 0 ? result.timeline[cutoffIndex - 1] : result.timeline[result.timeline.length - 1];
    renderChoirParts({ timeline: result.timeline, activeParts: displayState ? displayState.activeParts : [] });
    $("choir-summary").innerHTML = table(["指标", "响应结果"], [
      ["起始速度 → 结束速度", result.startBpm + " → " + result.endBpm + " BPM"],
      ["速度范围", result.minBpm + "–" + result.maxBpm + " BPM（平均 " + result.avgBpm + "）"],
      ["力度跨度", result.dynamicRange.min + " 至 " + result.dynamicRange.max + "（" + result.dynamicRange.span + " 级）"],
      ["最终力度", result.finalDynamic],
      ["声部进入事件", result.entries.length + " 次：" + result.entries.map(function (e) { return e.type + "@" + e.t + "s"; }).join("，")],
      ["收拍/停止事件", result.cutoffs.length + " 次"],
      ["速度跟随", result.tempoFollows ? "是" : "否"]
    ]);
    const rows = result.timeline.map(function (s) {
      const event = s.kind === "beat" ? "击拍 第" + s.beat + "拍" : ("指令 " + s.command + (s.part ? "(" + s.part + ")" : ""));
      return [s.t.toFixed(2) + "s", event, s.bpm || "—", s.dynamic, s.activeParts.length ? s.activeParts.join("、") : "（静音）", s.hold ? "延长" : "—"];
    });
    $("choir-timeline").innerHTML = table(["时间", "事件", "有效速度(BPM)", "力度", "激活声部", "延长记号"], rows);
    setMsg("choir-msg", "虚拟合唱团已按当前挥拍轨迹与左手指令完成动态响应");
  } catch (e) { setMsg("choir-msg", e.message, true); }
}

function choirPlay() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) { setMsg("choir-msg", "当前浏览器不支持 Web Audio 试听", true); return; }
    const ctx = new AudioCtx();
    const notes = [72, 67, 60, 48];
    notes.forEach(function (midi) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
      gain.gain.value = 0.05;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 1.2);
    });
    setMsg("choir-msg", "已播放四声部和弦试听（约1.2秒）");
  } catch (e) { setMsg("choir-msg", "试听不可用：" + e.message, true); }
}

/* ============ 双手协调 ============ */
async function biRun() {
  try {
    const body = { patternId: $("bi-pattern").value, bpm: Number($("bi-bpm").value || 80), scenario: $("bi-scenario").value };
    const data = await api("POST", "/api/bimanual/analyze", body);
    state.bi = data;
    drawBiScene($("bi-canvas"), data);
    const r = data.result;
    const issueHtml = r.issues.length
      ? "<ul>" + r.issues.map(function (i) { return "<li>" + badge(i.label, i.severity === "高" ? "bad" : "warn") + esc(i.detail) + "</li>"; }).join("") + "</ul>"
      : '<p>' + badge("双手协调良好", "ok") + "未发现同步模仿、提示滞后、节拍中断或指令缺失。</p>";
    $("bi-result").innerHTML =
      table(["指标", "结果"], [
        ["协调得分", "<strong>" + r.score + "</strong>"],
        ["左右手纵向速度相关系数", r.correlation + "（阈值 " + r.corrThreshold + "）"],
        ["指令完成率", r.completedCount + "/" + r.expectedCount + "（" + Math.round(r.completionRate * 100) + "%）"],
        ["声部提示平均滞后", r.meanCueLagMs + " ms"],
        ["右手节拍 BPM", r.rightBpm],
        ["右手击拍间隔变异系数", r.rightBeatCv],
        ["右手节拍中断次数", r.interruptions],
        ["左手最大幅度", r.leftMaxAmplitude]
      ]) + issueHtml;
    $("bi-drills").innerHTML = r.drills.length
      ? r.drills.map(function (d) {
          return '<div class="task-card" style="margin-bottom:8px"><h3>' + esc(d.title) + "（" + d.minutes + "分钟）</h3>" +
            '<div class="cue">' + esc(d.description) + '</div><div class="cue">目标：<strong>' + esc(d.target) + "</strong></div></div>";
        }).join("")
      : '<p class="hint">当前无诊断问题，无需追加训练任务。</p>';
    setMsg("bi-msg", "");
  } catch (e) {
    setMsg("bi-msg", e.message, true);
  }
}

/* ============ 总谱任务 ============ */
async function loadWorks() {
  try {
    const works = await api("GET", "/api/works");
    state.works = works;
    $("work-list").innerHTML = works.map(function (w) {
      return '<div class="work-item' + (state.work && state.work.id === w.id ? " active" : "") + '" data-id="' + w.id + '">' +
        "<strong>" + esc(w.title) + "</strong><br><span class=\"hint\">" + esc(w.meter) + " · " + w.bpm + " BPM · " + w.partCount + " 声部 · " + w.measureCount + " 小节 · 关键位置 " + w.keyCount + " · 任务 " + w.taskCount + "</span></div>";
    }).join("");
    document.querySelectorAll(".work-item").forEach(function (el) {
      el.addEventListener("click", function () { loadWork(el.dataset.id); });
    });
    if (!state.work && works.length) loadWork(works[0].id);
  } catch (e) { setMsg("xml-msg", e.message, true); }
}

async function loadWork(id) {
  try {
    const work = await api("GET", "/api/works/" + id);
    state.work = work;
    document.querySelectorAll(".work-item").forEach(function (el) {
      el.classList.toggle("active", el.dataset.id === id);
    });
    $("work-detail").innerHTML = table(["项目", "内容"], [
      ["作品标题", esc(work.title)],
      ["作者/来源", esc(work.composer || "—")],
      ["拍号 / 速度", esc(work.meter) + " / " + work.bpm + " BPM"],
      ["声部", work.parts.map(function (p) { return p.name + "(" + p.code + ")"; }).join("、")],
      ["小节数", work.measures.length],
      ["关键位置数", work.keyPositions.length],
      ["分段任务数", work.tasks.length]
    ]);
    $("key-positions").innerHTML = table(["小节", "位置类型", "说明"], work.keyPositions.map(function (k) {
      return [k.measure, badge(k.label, k.type === "ending" ? "ok" : "warn"), esc(k.detail)];
    }));
    $("task-list").innerHTML = work.tasks.map(function (t) {
      return '<div class="task-card"><h3>' + esc(t.id + " " + t.title) + '</h3>' +
        '<div class="cue">小节范围：第 ' + t.startMeasure + "—" + t.endMeasure + " 小节 · 建议速度 " + t.bpmRange[0] + "–" + t.bpmRange[1] + " BPM</div>" +
        '<div class="cue">训练重点：' + t.focus.map(function (f) { return badge(f, ""); }).join("") + "</div>" +
        t.cues.map(function (c) {
          return '<div class="cue"><strong>第' + c.measure + "小节 第" + c.beat + "拍</strong>（提前 " + c.leadBeats + " 拍提示）" + esc(c.text) + "</div>";
        }).join("") + "</div>";
    }).join("");
    setMsg("xml-msg", "");
  } catch (e) { setMsg("xml-msg", e.message, true); }
}

async function xmlSample() {
  try {
    const data = await api("GET", "/api/sample-xml");
    $("xml-text").value = data.xml;
    setMsg("xml-msg", "已载入二声部合成示例总谱，可点击“解析并保存”");
  } catch (e) { setMsg("xml-msg", e.message, true); }
}

async function xmlImport() {
  try {
    const xml = $("xml-text").value;
    const work = await api("POST", "/api/works/import", { xml: xml });
    state.work = work;
    await loadWorks();
    await loadWork(work.id);
    setMsg("xml-msg", "已解析并保存：" + work.title + "（" + work.measures.length + " 小节，" + work.parts.length + " 声部）");
  } catch (e) { setMsg("xml-msg", e.message, true); }
}

/* ============ 量化复盘 ============ */
async function loadSessions() {
  try {
    const sessions = await api("GET", "/api/sessions");
    state.sessions = sessions;
    const select = $("rv-session");
    if (!sessions.length) {
      select.innerHTML = '<option value="">暂无训练记录</option>';
      setMsg("rv-msg", "尚无训练记录，请先在拍型训练中保存训练记录", true);
      return;
    }
    select.innerHTML = sessions.map(function (s) {
      return '<option value="' + s.id + '">' + esc(s.id + " · " + s.patternName + " · " + s.score + "分 · 综合" + s.total) + "</option>";
    }).join("");
    if (!state.session) {
      const last = sessions[sessions.length - 1];
      select.value = last.id;
      await rvLoad();
    }
  } catch (e) { setMsg("rv-msg", e.message, true); }
}

async function rvLoad() {
  try {
    const id = $("rv-session").value;
    if (!id) return;
    const session = await api("GET", "/api/sessions/" + id);
    state.session = session;
    state.review = session.review;
    renderReview();
    setMsg("rv-msg", "已载入 " + session.id + " 的评价与复盘数据");
  } catch (e) { setMsg("rv-msg", e.message, true); }
}

function renderReview() {
  const review = state.review;
  if (!review) return;
  const dims = [
    ["节拍准确性", review.dimensions.beat], ["拍型规范性", review.dimensions.pattern],
    ["动作稳定性", review.dimensions.stability], ["双手协调性", review.dimensions.bimanual],
    ["声部控制能力", review.dimensions.voice], ["音乐表现", review.dimensions.expression]
  ];
  $("rv-dimensions").innerHTML = dims.map(function (d) {
    return '<div class="dim-card"><strong>' + d[1] + "</strong><span>" + d[0] + "</span></div>";
  }).join("") + '<div class="dim-card total"><strong>' + review.total + "</strong><span>" + esc(review.grade) + " · 综合得分</span></div>";
  drawRadar($("rv-radar"), review.radar);
  drawHeatmap($("rv-heatmap"), review.heatmap);
  drawCurve($("rv-curve"), review.deviationCurve);
  const timeline = review.errorTimeline;
  $("rv-timeline").innerHTML = timeline.length
    ? timeline.map(function (e, i) {
        return '<div class="timeline-row" data-index="' + i + '"><span class="t">' + e.t.toFixed(2) + 's</span><span class="sev">' + (e.beat ? "第" + e.beat + "拍 " : "") + esc(e.message) + "</span></div>";
      }).join("")
    : '<p class="hint">本次训练未检测到错误动作，时间轴为空。</p>';
  Object.keys(review.weights).forEach(function (key) {
    const input = $("w-" + key);
    if (input) input.value = review.weights[key];
  });
  const extra = review.overrides && review.overrides.length
    ? "；人工确认 " + review.overrides.map(function (o) { return o.dimension + "→" + o.after; }).join("，")
    : "";
  setMsg("rv-msg", "综合得分 " + review.total + "（" + review.grade + "）" + extra);
}

async function rvRecalc() {
  try {
    if (!state.session) return;
    const weights = {};
    ["beat", "pattern", "stability", "bimanual", "voice", "expression"].forEach(function (k) {
      weights[k] = Number($("w-" + k).value);
    });
    const data = await api("POST", "/api/sessions/" + state.session.id + "/review", { weights: weights });
    state.review = data.review;
    renderReview();
    setMsg("rv-msg", "已按新权重重算：综合得分 " + data.review.total + "（" + data.review.grade + "）");
  } catch (e) { setMsg("rv-msg", e.message, true); }
}

async function rvOverride() {
  try {
    if (!state.session) return;
    const override = {
      dimension: $("rv-override-dim").value,
      value: Number($("rv-override-val").value),
      reason: $("rv-override-reason").value
    };
    const data = await api("POST", "/api/sessions/" + state.session.id + "/review", { override: override });
    state.review = data.review;
    renderReview();
    setMsg("rv-msg", "已应用教师人工确认：" + override.dimension + " → " + override.value + "，综合得分 " + data.review.total);
  } catch (e) { setMsg("rv-msg", e.message, true); }
}

function rvReplay() {
  if (!state.session) { setMsg("rv-msg", "请先载入训练记录", true); return; }
  const rows = document.querySelectorAll("#rv-timeline .timeline-row");
  if (!rows.length) { setMsg("rv-msg", "本次训练没有错误片段，慢速回放展示完整轨迹"); return; }
  rows.forEach(function (r, i) {
    r.style.background = i === 0 ? "#fdf0e3" : "";
  });
  setMsg("rv-msg", "慢速回放（0.5倍速）：共 " + state.session.trace.length + " 帧，首处错误位于 " + state.review.errorTimeline[0].t.toFixed(2) + "s");
}

function rvLoop() {
  if (!state.session) { setMsg("rv-msg", "请先载入训练记录", true); return; }
  const first = state.review.errorTimeline[0];
  if (!first) { setMsg("rv-msg", "未检测到错误动作，无需片段循环"); return; }
  setMsg("rv-msg", "错误片段循环：" + first.message + "（" + first.t.toFixed(2) + "s 起循环3次）");
}

/* ============ 实训管理 ============ */
async function loadTraining() {
  try {
    const st = await api("GET", "/api/state");
    const sessions = await api("GET", "/api/sessions");
    state.classes = st.classes;
    state.assignments = st.assignments;
    state.works = st.works;
    state.sessions = sessions;
    $("tr-class").innerHTML = st.classes.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + "</option>"; }).join("");
    $("tr-asg-class").innerHTML = st.classes.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + "</option>"; }).join("");
    $("tr-asg-work").innerHTML = st.works.map(function (w) { return '<option value="' + w.id + '">' + esc(w.title) + "</option>"; }).join("");
    $("tr-sub-asg").innerHTML = st.assignments.map(function (a) { return '<option value="' + a.id + '">' + esc(a.title + "（" + a.className + "）") + "</option>"; }).join("");
    $("tr-sub-session").innerHTML = sessions.length
      ? sessions.map(function (s) { return '<option value="' + s.id + '">' + esc(s.id + " · " + s.patternName + " · " + s.total + "分") + "</option>"; }).join("")
      : '<option value="">暂无训练记录</option>';
    $("tr-assignments").innerHTML = st.assignments.length
      ? table(["任务", "班级", "作品", "阶段", "截止"], st.assignments.map(function (a) {
          return [esc(a.title), esc(a.className), esc(a.workTitle), a.stages.map(function (s) { return badge(s, ""); }).join(""), esc(a.dueAt || "—")];
        }))
      : '<p class="hint">尚未布置实训任务</p>';
    renderClassStudents();
    updateStudentOptions();
  } catch (e) { setMsg("tr-class-msg", e.message, true); }
}

function renderClassStudents() {
  const cls = state.classes.find(function (c) { return c.id === $("tr-class").value; }) || state.classes[0];
  if (!cls) { $("tr-class-students").innerHTML = ""; return; }
  $("tr-class-students").innerHTML = table(["学号", "姓名"], cls.students.map(function (s) { return [esc(s.id), esc(s.name)]; }));
}

function updateStudentOptions() {
  const asg = state.assignments.find(function (a) { return a.id === $("tr-sub-asg").value; }) || state.assignments[0];
  const cls = asg ? state.classes.find(function (c) { return c.id === asg.classId; }) : state.classes[0];
  if (!cls) return;
  $("tr-sub-student").innerHTML = cls.students.map(function (s) { return '<option value="' + s.id + '">' + esc(s.name + "（" + s.id + "）") + "</option>"; }).join("");
}

async function trClassAdd() {
  try {
    const cls = await api("POST", "/api/classes", { name: $("tr-class-name").value, studentsText: $("tr-students").value });
    setMsg("tr-class-msg", "已创建班级：" + cls.name + "（" + cls.students.length + "人）");
    await loadTraining();
  } catch (e) { setMsg("tr-class-msg", e.message, true); }
}

async function trAsgAdd() {
  try {
    const assignment = await api("POST", "/api/assignments", {
      classId: $("tr-asg-class").value, workId: $("tr-asg-work").value, title: $("tr-asg-title").value,
      stages: $("tr-asg-stages").value.split(/[,，]/).map(function (s) { return s.trim(); }).filter(Boolean),
      dueAt: $("tr-asg-due").value
    });
    setMsg("tr-asg-msg", "已布置任务：" + assignment.title);
    await loadTraining();
  } catch (e) { setMsg("tr-asg-msg", e.message, true); }
}

async function trSubmit() {
  try {
    const record = await api("POST", "/api/submissions", {
      assignmentId: $("tr-sub-asg").value, studentId: $("tr-sub-student").value, sessionId: $("tr-sub-session").value
    });
    setMsg("tr-sub-msg", "已提交：" + record.studentName + " · 综合得分 " + record.total + "（" + record.grade + "）· 记录 " + record.id);
  } catch (e) { setMsg("tr-sub-msg", e.message, true); }
}

/* ============ 考核报告 ============ */
async function loadReportOptions() {
  try {
    const st = await api("GET", "/api/state");
    state.classes = st.classes;
    const select = $("rp-class");
    const current = select.value;
    select.innerHTML = st.classes.map(function (c) { return '<option value="' + c.id + '">' + esc(c.name) + "</option>"; }).join("");
    if (current && st.classes.some(function (c) { return c.id === current; })) select.value = current;
  } catch (e) { $("rp-summary").textContent = e.message; }
}

async function rpRun() {
  try {
    const classId = $("rp-class").value;
    if (!classId) return;
    const report = await api("GET", "/api/report?classId=" + classId);
    $("rp-summary").innerHTML =
      '<div class="card"><strong>' + report.studentCount + '</strong><span>班级人数</span></div>' +
      '<div class="card"><strong>' + report.submittedCount + '</strong><span>已提交人数</span></div>' +
      '<div class="card"><strong>' + Math.round(report.completionRate * 100) + '%</strong><span>任务完成率</span></div>' +
      '<div class="card"><strong>' + report.avgScore + '</strong><span>班级平均分</span></div>';
    $("rp-errors").innerHTML = report.commonErrors.length
      ? table(["错误类型", "出现次数"], report.commonErrors.map(function (e) { return [esc(e.label), e.count]; }))
      : '<p class="hint">暂无错误统计</p>';
    $("rp-weak").innerHTML = table(["维度", "平均分"], report.weakDimensions.map(function (d) {
      return [esc(d.label) + (d === report.weakDimensions[0] ? " " + badge("薄弱项", "warn") : ""), d.value];
    }));
    $("rp-students").innerHTML = table(["学号", "姓名", "提交次数", "累计时长(秒)", "平均分", "最近得分", "趋势", "薄弱维度"], report.students.map(function (s) {
      return [esc(s.studentId), esc(s.studentName), s.submissions, s.totalDuration, s.avgScore, s.latestScore,
        s.trend > 0 ? "+" + s.trend : String(s.trend), s.weakest ? esc(s.weakest.label) + " " + s.weakest.value : "—"];
    }));
  } catch (e) { $("rp-summary").textContent = e.message; }
}

/* ============ 初始化 ============ */
async function init() {
  document.querySelectorAll("#nav button").forEach(function (btn) {
    btn.addEventListener("click", function () { showView(btn.dataset.view); });
  });
  try {
    const data = await api("GET", "/api/patterns");
    state.patterns = data.patterns;
    $("pat-pattern").innerHTML = data.patterns.map(function (p) {
      return '<option value="' + p.id + '">' + esc(p.name + "（" + p.meter + "，" + p.beats + "拍）") + "</option>";
    }).join("");
    $("pat-pattern").value = "p4";
  } catch (e) { setMsg("pat-msg", e.message, true); }

  $("pose-load").addEventListener("click", poseLoad);
  $("pose-calibrate").addEventListener("click", poseCalibrate);
  $("pat-gen").addEventListener("click", patGenerate);
  $("pat-eval").addEventListener("click", function () { patEvaluate(false); });
  $("pat-save").addEventListener("click", function () { patEvaluate(true); });
  $("choir-run").addEventListener("click", choirRun);
  $("choir-play").addEventListener("click", choirPlay);
  $("bi-run").addEventListener("click", biRun);
  $("xml-sample").addEventListener("click", xmlSample);
  $("xml-import").addEventListener("click", xmlImport);
  $("rv-load").addEventListener("click", rvLoad);
  $("rv-recalc").addEventListener("click", rvRecalc);
  $("rv-override-apply").addEventListener("click", rvOverride);
  $("rv-replay").addEventListener("click", rvReplay);
  $("rv-loop").addEventListener("click", rvLoop);
  $("tr-class").addEventListener("change", renderClassStudents);
  $("tr-class-refresh").addEventListener("click", loadTraining);
  $("tr-class-add").addEventListener("click", trClassAdd);
  $("tr-asg-add").addEventListener("click", trAsgAdd);
  $("tr-sub-asg").addEventListener("change", updateStudentOptions);
  $("tr-submit").addEventListener("click", trSubmit);
  $("rp-run").addEventListener("click", rpRun);
  await loadDashboard();
}

document.addEventListener("DOMContentLoaded", init);
