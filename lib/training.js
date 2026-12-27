"use strict";

const evaluate = require("./evaluate");

const ERROR_LABELS = {
  position: "击拍位置偏移",
  amplitude: "动作幅度失衡",
  direction: "挥拍方向错误",
  tempo: "节拍间隔不均",
  missing: "拍点模糊或漏拍"
};

const STAGE_DEFAULT = ["分段练习", "双手协调", "完整指挥"];

function nextId(prefix, list) {
  let max = 0;
  (list || []).forEach(function (item) {
    const match = new RegExp("^" + prefix + "_(\\d+)$").exec(item.id || "");
    if (match) max = Math.max(max, Number(match[1]));
  });
  const next = max + 1;
  return prefix + "_" + (next < 10 ? "0" + next : String(next));
}

// 建立教学班级与学生名单
function createClass(db, body) {
  if (!body.name || !String(body.name).trim()) throw new Error("班级名称不能为空");
  const lines = String(body.studentsText || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
  if (lines.length === 0) throw new Error("学生名单不能为空");
  if (lines.length > 80) throw new Error("班级人数不能超过80");
  const students = lines.map(function (line, index) {
    const no = index + 1 < 10 ? "0" + (index + 1) : String(index + 1);
    return { id: "stu_" + no, name: line };
  });
  const cls = { id: nextId("cls", db.classes), name: String(body.name).trim(), students: students, createdAt: new Date().toISOString() };
  db.classes.push(cls);
  return cls;
}

// 布置分阶段实训任务
function createAssignment(db, body) {
  const cls = db.classes.find(function (c) { return c.id === body.classId; });
  if (!cls) throw new Error("班级不存在");
  const work = db.works.find(function (w) { return w.id === body.workId; });
  if (!work) throw new Error("作品不存在");
  if (!body.title || !String(body.title).trim()) throw new Error("任务标题不能为空");
  const stages = Array.isArray(body.stages) && body.stages.length ? body.stages : STAGE_DEFAULT.slice();
  const assignment = {
    id: nextId("asg", db.assignments),
    classId: cls.id,
    className: cls.name,
    workId: work.id,
    workTitle: work.title,
    title: String(body.title).trim(),
    stages: stages,
    dueAt: body.dueAt || "",
    createdAt: new Date().toISOString()
  };
  db.assignments.push(assignment);
  return assignment;
}

// 提交一次训练记录到实训任务，生成六维评价并存档
function submitSession(db, body) {
  const assignment = db.assignments.find(function (a) { return a.id === body.assignmentId; });
  if (!assignment) throw new Error("实训任务不存在");
  const cls = db.classes.find(function (c) { return c.id === assignment.classId; });
  if (!cls) throw new Error("班级不存在");
  const student = cls.students.find(function (s) { return s.id === body.studentId; });
  if (!student) throw new Error("学生不存在");
  const session = db.sessions.find(function (s) { return s.id === body.sessionId; });
  if (!session) throw new Error("训练记录不存在");
  const review = evaluate.buildReview(session, db.weights, db.overrides || []);
  const errorTypes = [];
  ((session.evaluation && session.evaluation.errors) || []).forEach(function (err) {
    if (errorTypes.indexOf(err.type) < 0) errorTypes.push(err.type);
  });
  const record = {
    id: nextId("sub", db.submissions),
    assignmentId: assignment.id,
    classId: cls.id,
    studentId: student.id,
    studentName: student.name,
    sessionId: session.id,
    total: review.total,
    grade: review.grade,
    dimensions: review.dimensions,
    durationSec: session.durationSec || 0,
    errorTypes: errorTypes,
    completedStages: Array.isArray(body.completedStages) ? body.completedStages : assignment.stages.slice(),
    at: new Date().toISOString()
  };
  db.submissions.push(record);
  session.submitted = true;
  return record;
}

function average(values) {
  if (!values.length) return 0;
  return Math.round(values.reduce(function (s, v) { return s + v; }, 0) / values.length * 10) / 10;
}

// 汇总班级实训档案、常见错误与阶段报告
function classReport(db, classId) {
  const cls = db.classes.find(function (c) { return c.id === classId; });
  if (!cls) throw new Error("班级不存在");
  const subs = (db.submissions || []).filter(function (s) { return s.classId === cls.id; });
  const students = cls.students.map(function (student) {
    const mine = subs.filter(function (s) { return s.studentId === student.id; });
    const dims = {};
    evaluate.DIMENSIONS.forEach(function (d) {
      dims[d.key] = average(mine.map(function (s) { return s.dimensions[d.key]; }));
    });
    let weakest = null;
    if (mine.length > 0) {
      evaluate.DIMENSIONS.forEach(function (d) {
        if (!weakest || dims[d.key] < weakest.value) weakest = { key: d.key, label: d.label, value: dims[d.key] };
      });
    }
    return {
      studentId: student.id,
      studentName: student.name,
      submissions: mine.length,
      totalDuration: mine.reduce(function (sum, s) { return sum + (s.durationSec || 0); }, 0),
      avgScore: average(mine.map(function (s) { return s.total; })),
      latestScore: mine.length ? mine[mine.length - 1].total : 0,
      trend: mine.length >= 2 ? mine[mine.length - 1].total - mine[0].total : 0,
      weakest: weakest,
      dimensions: dims
    };
  });
  const active = students.filter(function (s) { return s.submissions > 0; });
  const errorCount = {};
  subs.forEach(function (s) {
    (s.errorTypes || []).forEach(function (type) {
      errorCount[type] = (errorCount[type] || 0) + 1;
    });
  });
  const commonErrors = Object.keys(errorCount).map(function (type) {
    return { type: type, label: ERROR_LABELS[type] || type, count: errorCount[type] };
  }).sort(function (a, b) { return b.count - a.count; });
  const dimAvg = {};
  evaluate.DIMENSIONS.forEach(function (d) {
    dimAvg[d.key] = average(subs.map(function (s) { return s.dimensions[d.key]; }));
  });
  const weakDimensions = evaluate.DIMENSIONS.map(function (d) {
    return { key: d.key, label: d.label, value: dimAvg[d.key] };
  }).sort(function (a, b) { return a.value - b.value; });
  return {
    classId: cls.id,
    className: cls.name,
    studentCount: cls.students.length,
    submittedCount: active.length,
    submissionCount: subs.length,
    completionRate: cls.students.length ? Math.round(active.length / cls.students.length * 1000) / 1000 : 0,
    avgScore: average(active.map(function (s) { return s.avgScore; })),
    totalDuration: subs.reduce(function (sum, s) { return sum + (s.durationSec || 0); }, 0),
    commonErrors: commonErrors,
    weakDimensions: weakDimensions,
    students: students,
    trendSeries: subs.map(function (s) { return { studentName: s.studentName, total: s.total, at: s.at }; })
  };
}

module.exports = {
  ERROR_LABELS: ERROR_LABELS,
  STAGE_DEFAULT: STAGE_DEFAULT,
  createClass: createClass,
  createAssignment: createAssignment,
  submitSession: submitSession,
  classReport: classReport
};
