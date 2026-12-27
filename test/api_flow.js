"use strict";

const assert = require("assert");
const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

const PORT = 4198;
const BASE = "http://127.0.0.1:" + PORT;
const DATA = path.join(__dirname, "..", "data", "db.json");

async function req(method, p, body) {
  const res = await fetch(BASE + p, {
    method: method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  if (!res.ok) throw new Error(method + " " + p + " -> " + res.status + " " + (data.error || ""));
  return data;
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

async function main() {
  if (fs.existsSync(DATA)) fs.unlinkSync(DATA);
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: Object.assign({}, process.env, { PORT: String(PORT) }),
    stdio: "ignore"
  });
  let passed = 0;
  try {
    for (let i = 0; i < 40; i++) {
      try { await req("GET", "/api/health"); break; } catch (e) { await sleep(150); }
    }
    const health = await req("GET", "/api/health");
    assert.strictEqual(health.ok, true);
    assert.strictEqual(health.name, "挥韵");
    assert.strictEqual(health.version, "V1.0");
    passed += 1;

    const state = await req("GET", "/api/state");
    assert.strictEqual(state.works.length, 2);
    assert.strictEqual(state.classes[0].students.length, 12);
    assert.strictEqual(state.assignments.length, 1);
    passed += 1;

    const sample = await req("GET", "/api/pose/sample");
    const cal = await req("POST", "/api/pose/calibrate", { frame: sample });
    assert.strictEqual(cal.armLength, 0.298);
    assert.strictEqual(cal.shoulderWidth, 0.2);
    passed += 1;

    const patternList = await req("GET", "/api/patterns");
    assert.strictEqual(patternList.patterns.length, 4);
    passed += 1;

    const std = await req("POST", "/api/patterns/synthesize", { patternId: "p4", bpm: 80, cycles: 2, mode: "standard" });
    assert.ok(std.trace.length > 100);
    const weak = await req("POST", "/api/patterns/synthesize", { patternId: "p4", bpm: 80, cycles: 2, mode: "weakBeat3" });
    passed += 1;

    const first = await req("POST", "/api/patterns/evaluate", { patternId: "p4", bpm: 80, trace: std.trace, save: true, studentId: "stu_01", studentName: "学生01" });
    assert.strictEqual(first.session.id, "ses_01");
    assert.strictEqual(first.session.evaluation.score, 100);
    assert.ok(first.review.total > 0 && first.review.radar.length === 6);
    passed += 1;

    const second = await req("POST", "/api/patterns/evaluate", { patternId: "p4", bpm: 80, trace: weak.trace, save: true, studentId: "stu_02", studentName: "学生02" });
    assert.strictEqual(second.session.id, "ses_02");
    assert.ok(second.session.evaluation.errors.some(function (e) { return e.message === "第3拍向外展开幅度不足"; }));
    assert.ok(second.session.evaluation.score < 100);
    passed += 1;

    const choir = await req("POST", "/api/choir/simulate", {
      trace: std.trace, bpm: 80,
      commands: [{ t: 2.25, type: "cutoff", part: "S" }, { t: 3.0, type: "cue", part: "S" }, { t: 5.0, type: "cutoff" }]
    });
    assert.strictEqual(choir.entries.length, 2);
    assert.strictEqual(choir.cutoffs.length, 2);
    passed += 1;

    const bi = await req("POST", "/api/bimanual/analyze", { patternId: "p4", bpm: 80, scenario: "sync" });
    assert.ok(bi.result.correlation > 0.65);
    assert.ok(bi.result.drills.some(function (d) { return d.code === "syncImitation"; }));
    passed += 1;

    const work = await req("GET", "/api/works/wk_01");
    assert.strictEqual(work.measures.length, 12);
    assert.ok(work.keyPositions.length >= 7);
    assert.ok(work.tasks.length >= 3);
    passed += 1;

    const sampleXml = await req("GET", "/api/sample-xml");
    const imported = await req("POST", "/api/works/import", { xml: sampleXml.xml });
    assert.strictEqual(imported.title, "导入示例（二声部合成谱）");
    assert.strictEqual(imported.parts.length, 2);
    assert.strictEqual(imported.id, "wk_03");
    const bad = await fetch(BASE + "/api/works/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ xml: "<!DOCTYPE x><score-partwise></score-partwise>" }) });
    assert.strictEqual(bad.status, 400);
    passed += 1;

    const cls = await req("POST", "/api/classes", { name: "指挥实训测试班", studentsText: "张三\n李四" });
    assert.strictEqual(cls.students.length, 2);
    const assignment = await req("POST", "/api/assignments", { classId: cls.id, workId: "wk_01", title: "晨歌分段实训", stages: ["分段练习", "完整指挥"] });
    assert.strictEqual(assignment.id, "asg_02");
    passed += 1;

    const sub1 = await req("POST", "/api/submissions", { assignmentId: assignment.id, studentId: "stu_01", sessionId: "ses_01" });
    const sub2 = await req("POST", "/api/submissions", { assignmentId: assignment.id, studentId: "stu_02", sessionId: "ses_02" });
    assert.ok(sub1.total > sub2.total);
    const report = await req("GET", "/api/report?classId=" + cls.id);
    assert.strictEqual(report.studentCount, 2);
    assert.strictEqual(report.submittedCount, 2);
    assert.strictEqual(report.completionRate, 1);
    assert.ok(report.commonErrors.length >= 1);
    passed += 1;

    const reviewed = await req("POST", "/api/sessions/ses_02/review", {
      weights: { beat: 0.2, pattern: 0.2, stability: 0.15, bimanual: 0.15, voice: 0.15, expression: 0.15 },
      override: { dimension: "expression", value: 88, reason: "教师确认艺术处理" }
    });
    assert.strictEqual(reviewed.review.dimensions.expression, 88);
    assert.strictEqual(reviewed.review.overrides.length, 1);
    passed += 1;

    const html = await fetch(BASE + "/").then(function (r) { return r.text(); });
    assert.ok(html.indexOf("挥韵") >= 0);
    const js = await fetch(BASE + "/js/app.js").then(function (r) { return r.text(); });
    assert.ok(js.indexOf("renderReview") >= 0);
    passed += 1;

    console.log("api flow passed " + passed);
  } finally {
    child.kill();
    await sleep(200);
    if (fs.existsSync(DATA)) fs.unlinkSync(DATA);
  }
}

main().catch(function (e) { console.error("FAIL", e.message); process.exitCode = 1; });
