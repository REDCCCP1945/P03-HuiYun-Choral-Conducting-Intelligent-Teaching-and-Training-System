"use strict";

const assert = require("assert");
const pose = require("../lib/pose");
const patterns = require("../lib/patterns");
const choir = require("../lib/choir");
const bimanual = require("../lib/bimanual");
const score = require("../lib/score");
const evaluate = require("../lib/evaluate");
const training = require("../lib/training");
const store = require("../lib/store");

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("PASS " + name);
  } catch (e) {
    console.error("FAIL " + name + ": " + e.message);
    process.exitCode = 1;
  }
}

check("T01 姿态标定计算肩宽臂长与中心", function () {
  const cal = pose.calibrate(pose.sampleFrame());
  assert.strictEqual(cal.shoulderWidth, 0.2);
  assert.strictEqual(cal.armLength, 0.298);
  assert.deepStrictEqual(cal.center, { x: 0.5, y: 0.34 });
  assert.ok(cal.range.xMin < cal.center.x && cal.range.xMax > cal.center.x);
});

check("T02 关键点平滑降低抖动", function () {
  const frames = [];
  for (let i = 0; i < 20; i++) {
    frames.push({ t: i * 0.02, keypoints: { right_wrist: { x: 0.5 + (i % 2 === 0 ? 0.02 : -0.02), y: 0.5 } } });
  }
  const smoothed = pose.smooth(frames, 0.3);
  const rawVar = frames.reduce(function (s, f) { return s + Math.pow(f.keypoints.right_wrist.x - 0.5, 2); }, 0);
  const smoothVar = smoothed.reduce(function (s, f) { return s + Math.pow(f.keypoints.right_wrist.x - 0.5, 2); }, 0);
  assert.strictEqual(smoothed.length, frames.length);
  assert.ok(smoothVar < rawVar);
});

check("T03 轨迹提取速度方向与幅度", function () {
  const cal = pose.calibrate(pose.sampleFrame());
  const frames = [];
  for (let i = 0; i <= 20; i++) {
    frames.push({ t: i * 0.05, keypoints: { right_wrist: { x: 0.5 + i * 0.01, y: 0.62 - i * 0.01 } } });
  }
  const trace = pose.extractTrajectory(frames, { calibration: cal });
  assert.strictEqual(trace.length, 21);
  assert.ok(trace[10].speed > 0);
  assert.ok(trace[10].amplitude > 0);
  assert.strictEqual(trace[0].x, 0);
  const summary = pose.summarize(trace);
  assert.ok(summary.pathLength > 0 && summary.maxSpeed > 0);
});

check("T04 拍型模板库包含二三四六拍", function () {
  const list = patterns.listPatterns();
  assert.strictEqual(list.length, 4);
  assert.deepStrictEqual(list.map(function (p) { return p.beats; }), [2, 3, 4, 6]);
  assert.throws(function () { patterns.getPattern("p9"); }, /不存在/);
});

check("T05 击拍点提取与转向点分类", function () {
  const trace = patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2 });
  const turns = patterns.detectTurnPoints(trace);
  assert.strictEqual(turns.length, 8);
  assert.strictEqual(turns[0].kind, "down");
  assert.strictEqual(turns[1].kind, "lateral");
  assert.strictEqual(turns[3].kind, "up");
  assert.ok(Math.abs(turns[0].x) < 1e-6 && Math.abs(turns[0].y + 0.5) < 1e-6);
});

check("T06 标准轨迹评估满分", function () {
  const trace = patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2 });
  const result = patterns.evaluatePattern(trace, "p4", { targetBpm: 80 });
  assert.strictEqual(result.beatCount, 8);
  assert.strictEqual(result.score, 100);
  assert.strictEqual(result.errors.length, 0);
  assert.strictEqual(result.bpm, 80);
  assert.ok(result.dtwDistance < 0.05);
  assert.strictEqual(result.beatAccuracy, 100);
  assert.ok(result.feedback[0].indexOf("动作规范") >= 0);
});

check("T07 第三拍幅度不足纠错指令", function () {
  const trace = patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2, beatScale: { 3: 0.45 } });
  const result = patterns.evaluatePattern(trace, "p4", { targetBpm: 80 });
  assert.ok(result.score < 100);
  assert.ok(result.errors.some(function (e) { return e.message === "第3拍向外展开幅度不足"; }));
  assert.ok(result.feedback.indexOf("第3拍向外展开幅度不足") >= 0);
});

check("T08 击拍位置偏高纠错指令", function () {
  const trace = patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2, beatShiftY: { 1: 0.35 } });
  const result = patterns.evaluatePattern(trace, "p4", { targetBpm: 80 });
  assert.ok(result.errors.some(function (e) { return e.message === "第1拍击拍位置偏高"; }));
});

check("T09 挥拍速度不稳检测", function () {
  const trace = patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2, intervalJitter: 0.3 });
  const result = patterns.evaluatePattern(trace, "p4", { targetBpm: 80 });
  assert.ok(result.intervalCv > 0.12);
  assert.ok(result.errors.some(function (e) { return e.message === "当前挥拍速度不稳定"; }));
});

check("T10 DTW距离随偏移增大", function () {
  const zero = patterns.dtw([{ x: 0, y: 0 }], [{ x: 0, y: 0 }]);
  const near = patterns.dtw([{ x: 0.1, y: 0 }], [{ x: 0, y: 0 }]);
  const far = patterns.dtw([{ x: 0.5, y: 0 }], [{ x: 0, y: 0 }]);
  assert.strictEqual(zero.normalized, 0);
  assert.ok(far.normalized > near.normalized);
});

check("T11 虚拟合唱团随击拍间隔变速", function () {
  const trace = patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2, intervals: [0.75, 0.75, 0.75, 0.6, 0.6, 0.6, 0.6, 0.6] });
  const result = choir.simulate(trace, { targetBpm: 80 });
  assert.strictEqual(result.beatCount, 8);
  assert.ok(Math.abs(result.startBpm - 80) <= 1);
  assert.ok(Math.abs(result.endBpm - 100) <= 1);
  assert.strictEqual(result.tempoFollows, true);
  assert.strictEqual(result.entries.length, 1);
});

check("T12 虚拟合唱团随幅度变化力度", function () {
  const soft = choir.simulate(patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2, beatScale: { 1: 0.4, 2: 0.4, 3: 0.4, 4: 0.4 } }));
  const loud = choir.simulate(patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2, beatScale: { 1: 1.3, 2: 1.3, 3: 1.3, 4: 1.3 } }));
  assert.strictEqual(soft.finalDynamic, "pp");
  assert.strictEqual(loud.finalDynamic, "f");
  assert.strictEqual(choir.dynamicFor(0.45).level, "mp");
});

check("T13 虚拟合唱团响应声部进入与收拍", function () {
  const trace = patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2 });
  const result = choir.simulate(trace, {
    targetBpm: 80,
    commands: [
      { t: 2.25, type: "cutoff", part: "S" },
      { t: 3.0, type: "cue", part: "S" },
      { t: 5.0, type: "cutoff" }
    ]
  });
  assert.strictEqual(result.entries.length, 2);
  assert.strictEqual(result.entries[1].parts[0], "S");
  assert.strictEqual(result.cutoffs.length, 2);
  const last = result.timeline[result.timeline.length - 1];
  assert.strictEqual(last.activeParts.length, 0);
});

check("T14 双手协调标准场景无问题", function () {
  const scenario = bimanual.buildScenario("p4", "standard", 80);
  const result = bimanual.analyze(scenario);
  assert.ok(result.correlation < 0.65);
  assert.strictEqual(result.completionRate, 1);
  assert.strictEqual(result.expectedCount, 3);
  assert.strictEqual(result.completedCount, 3);
  assert.strictEqual(result.issues.length, 0);
  assert.strictEqual(result.score, 100);
  assert.strictEqual(result.drills.length, 0);
});

check("T15 双手同步模仿诊断与训练任务", function () {
  const scenario = bimanual.buildScenario("p4", "sync", 80);
  const result = bimanual.analyze(scenario);
  assert.ok(result.correlation > 0.65);
  assert.ok(result.issues.some(function (i) { return i.code === "syncImitation"; }));
  assert.ok(result.drills.some(function (d) { return d.code === "syncImitation"; }));
  assert.ok(result.score < 100);
});

check("T16 左手提示滞后诊断", function () {
  const scenario = bimanual.buildScenario("p4", "lag", 80);
  const result = bimanual.analyze(scenario);
  assert.strictEqual(result.meanCueLagMs, 400);
  assert.ok(result.issues.some(function (i) { return i.code === "cueLag"; }));
  assert.strictEqual(result.completionRate, 1);
});

check("T17 左手指令未完成诊断", function () {
  const scenario = bimanual.buildScenario("p4", "incomplete", 80);
  const result = bimanual.analyze(scenario);
  assert.ok(result.completionRate < 1);
  assert.ok(result.issues.some(function (i) { return i.code === "incomplete"; }));
});

check("T18 MusicXML解析拍号速度声部与记号", function () {
  const xml = '<score-partwise><work><work-title>解析测试</work-title></work><part-list>' +
    '<score-part id="P1"><part-name>女高音</part-name></score-part>' +
    '<score-part id="P2"><part-name>男低音</part-name></score-part></part-list>' +
    '<part id="P1"><measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>' +
    '<direction><direction-type><dynamics><mf/></dynamics></direction-type></direction>' +
    '<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration></note>' +
    '<note><rest/><duration>2</duration></note>' +
    '<note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration><notations><fermata type="upright"/></notations></note></measure>' +
    '<measure number="2"><direction><direction-type><wedge type="crescendo"/></direction-type></direction>' +
    '<note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration></note></measure></part>' +
    '<part id="P2"><measure number="1"><attributes><divisions>2</divisions></attributes><note><rest/><duration>8</duration></note></measure>' +
    '<measure number="2"><note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration></note></measure></part>' +
    '<sound tempo="88"/></score-partwise>';
  const work = score.parseMusicXml(xml);
  assert.strictEqual(work.title, "解析测试");
  assert.strictEqual(work.meter, "4/4");
  assert.strictEqual(work.bpm, 88);
  assert.strictEqual(work.parts.length, 2);
  assert.strictEqual(work.parts[0].code, "S");
  assert.strictEqual(work.parts[0].measures[0].notes.length, 3);
  assert.strictEqual(work.parts[0].measures[0].notes[1].rest, true);
  assert.strictEqual(work.parts[0].measures[0].notes[2].fermata, true);
  assert.strictEqual(work.parts[0].measures[0].notes[0].midi, 76);
  assert.strictEqual(work.measures[0].dynamic, "mf");
  assert.strictEqual(work.measures[1].wedge, "crescendo");
  assert.ok(work.keyPositions.some(function (k) { return k.type === "partEntry" && k.measure === 2; }));
  assert.ok(work.keyPositions.some(function (k) { return k.type === "fermata" && k.measure === 1; }));
  assert.ok(work.keyPositions.some(function (k) { return k.type === "ending" && k.measure === 2; }));
});

check("T19 拒绝DOCTYPE与损坏MusicXML", function () {
  assert.throws(function () { score.parseMusicXml("<!DOCTYPE x><score-partwise></score-partwise>"); }, /DOCTYPE/);
  assert.throws(function () { score.parseMusicXml("<score-partwise><part-list></part-list></score-partwise>"); }, /声部/);
  assert.throws(function () { score.parseMusicXml(""); }, /为空/);
  assert.throws(function () { score.parseMusicXml("<score-partwise><part-list><score-part id=\"P1\"><part-name>女高音</part-name></score-part></part-list><part id=\"P1\"><measure number=\"1\"><note><rest/><duration>4</duration></note></measure></part></score-partwise>"); }, /没有任何音符/);
});

check("T20 种子总谱关键位置与分段任务", function () {
  const data = store.defaultData();
  const morning = data.works[0];
  const types = morning.keyPositions.map(function (k) { return k.type; });
  assert.ok(types.indexOf("pickup") >= 0);
  assert.ok(types.indexOf("partEntry") >= 0);
  assert.ok(types.indexOf("partAlternation") >= 0);
  assert.ok(types.indexOf("fermata") >= 0);
  assert.ok(types.indexOf("rhythmChange") >= 0);
  assert.ok(types.indexOf("dynamic") >= 0);
  assert.ok(types.indexOf("ending") >= 0);
  assert.strictEqual(morning.measures.length, 12);
  assert.ok(morning.tasks.length >= 3);
  morning.tasks.forEach(function (task) {
    assert.ok(task.cues.length > 0);
    assert.ok(task.measures.length >= 1);
  });
  const echo = data.works[1];
  assert.strictEqual(echo.meter, "3/4");
  assert.ok(echo.keyPositions.some(function (k) { return k.type === "partEntry" && k.measure === 3; }));
  assert.ok(echo.tasks.length >= 2);
});

check("T21 六维评价权重与人工确认", function () {
  const trace = patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2 });
  const evaluation = patterns.evaluatePattern(trace, "p4", { targetBpm: 80 });
  const session = {
    trace: trace,
    evaluation: evaluation,
    choir: choir.simulate(trace, { targetBpm: 80, commands: [{ t: 2.25, type: "cue", part: "T" }, { t: 5.0, type: "cutoff" }] }),
    bimanual: null
  };
  const review = evaluate.buildReview(session, null, []);
  assert.strictEqual(review.dimensions.beat, 100);
  assert.strictEqual(review.dimensions.pattern, 100);
  assert.strictEqual(review.dimensions.bimanual, 60);
  const weights = evaluate.normalizeWeights({ beat: 2, pattern: 2, stability: 1, bimanual: 1, voice: 1, expression: 1 });
  assert.strictEqual(Object.values(weights).reduce(function (s, v) { return s + v; }, 0), 1);
  const base = evaluate.buildReview(session, weights, []);
  const expectedTotal = Math.round(evaluate.DIMENSIONS.reduce(function (s, d) { return s + weights[d.key] * base.dimensions[d.key]; }, 0));
  assert.strictEqual(base.total, expectedTotal);
  const adjusted = evaluate.buildReview(session, weights, [{ dimension: "expression", value: 90, reason: "艺术风格确认" }]);
  assert.strictEqual(adjusted.dimensions.expression, 90);
  assert.ok(adjusted.total > base.total);
  assert.strictEqual(adjusted.overrides.length, 1);
  assert.ok(adjusted.heatmap.total > 0);
  assert.strictEqual(adjusted.radar.length, 6);
});

check("T22 实训班级作业提交与报告汇总", function () {
  const db = store.defaultData();
  const cls = training.createClass(db, { name: "测试班", studentsText: "张三\n李四\n王五" });
  assert.strictEqual(cls.students.length, 3);
  const assignment = training.createAssignment(db, { classId: cls.id, workId: "wk_01", title: "晨歌实训", stages: ["分段练习", "完整指挥"] });
  assert.strictEqual(assignment.id, "asg_02");
  const standard = patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2 });
  const weak = patterns.synthesizeTrace("p4", { bpm: 80, cycles: 2, beatScale: { 3: 0.45 } });
  function makeSession(id, trace) {
    const evaluation = patterns.evaluatePattern(trace, "p4", { targetBpm: 80 });
    return { id: id, durationSec: 12, evaluation: evaluation, trace: trace, choir: choir.simulate(trace, { targetBpm: 80 }), bimanual: null };
  }
  db.sessions.push(makeSession("ses_01", weak));
  db.sessions.push(makeSession("ses_02", standard));
  db.sessions.push(makeSession("ses_03", standard));
  const r1 = training.submitSession(db, { assignmentId: assignment.id, studentId: "stu_01", sessionId: "ses_01" });
  const r2 = training.submitSession(db, { assignmentId: assignment.id, studentId: "stu_01", sessionId: "ses_02" });
  training.submitSession(db, { assignmentId: assignment.id, studentId: "stu_02", sessionId: "ses_03" });
  assert.ok(r2.total > r1.total);
  const report = training.classReport(db, cls.id);
  assert.strictEqual(report.studentCount, 3);
  assert.strictEqual(report.submittedCount, 2);
  assert.strictEqual(report.completionRate, 0.667);
  assert.strictEqual(report.submissionCount, 3);
  const first = report.students.find(function (s) { return s.studentId === "stu_01"; });
  assert.strictEqual(first.submissions, 2);
  assert.strictEqual(first.totalDuration, 24);
  assert.ok(first.trend > 0);
  assert.ok(report.commonErrors.some(function (e) { return e.type === "amplitude" && e.count === 1; }));
  assert.strictEqual(report.weakDimensions.length, 6);
});

console.log("passed " + passed + "/22");
