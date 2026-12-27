"use strict";

const fs = require("fs");
const path = require("path");
const score = require("./score");
const evaluate = require("./evaluate");

const DATA_DIR = path.join(__dirname, "..", "data");
const DB_PATH = path.join(DATA_DIR, "db.json");

// 合成教学谱《晨歌》：4/4，含弱起、声部进入、声部交替、延长记号、节奏突变、渐强与结束
function workMorning() {
  const spec = {
    title: "晨歌（四声部合成教学谱）",
    composer: "项目组合成",
    meter: "4/4",
    bpm: 76,
    parts: [
      { id: "P1", name: "女高音", code: "S", measures: [
        ["E5:1", "D5:1"], ["C5:1", "D5:1", "E5:1", "E5:1"], ["D5:2", "C5:2"], ["E5:1", "E5:1", "D5:1", "C5:1"],
        ["C5:1", "D5:1", "E5:1", "G5:1"], ["F5:2", "D5:2*"], ["C5:2", "D5:2"], ["E5:1", "D5:1", "C5:1", "D5:1"],
        ["E5:1", "F5:1", "G5:1", "A5:1"], ["G5:2", "E5:2"], ["D5:2", "C5:2"], ["C5:4"]
      ] },
      { id: "P2", name: "女低音", code: "A", measures: [
        ["C5:1", "B4:1"], ["A4:1", "B4:1", "C5:1", "C5:1"], ["B4:2", "A4:2"], ["C5:1", "C5:1", "B4:1", "A4:1"],
        ["A4:1", "B4:1", "C5:1", "E5:1"], ["D5:2", "B4:2"], ["A4:2", "B4:2"], ["C5:1", "B4:1", "A4:1", "B4:1"],
        ["C5:1", "D5:1", "E5:1", "F5:1"], ["E5:2", "C5:2"], ["B4:2", "A4:2"], ["A4:4"]
      ] },
      { id: "P3", name: "男高音", code: "T", measures: [
        ["r:2"], ["E4:1", "G4:1", "G4:1", "G4:1"], ["G4:2", "E4:2"], ["r:4"],
        ["E4:1", "G4:1", "G4:1", "C5:1"], ["A4:2", "G4:2"], ["E4:2", "G4:2"], ["G4:1", "G4:1", "E4:1", "G4:1"],
        ["G4:1", "A4:1", "C5:1", "C5:1"], ["C5:2", "G4:2"], ["G4:2", "E4:2"], ["E4:4"]
      ] },
      { id: "P4", name: "男低音", code: "B", measures: [
        ["C3:1", "G3:1"], ["C3:1", "G3:1", "C3:1", "C3:1"], ["G3:2", "C3:2"], ["r:4"],
        ["C3:1", "G3:1", "C3:1", "G3:1"], ["F3:2", "G3:2"], ["C3:2", "G3:2"], ["C3:1", "G3:1", "C3:1", "G3:1"],
        ["C3:1", "F3:1", "C3:1", "F3:1"], ["C3:2", "C3:2"], ["G3:2", "C3:2"], ["C3:4"]
      ] }
    ],
    directions: [{ measure: 9, wedge: "crescendo" }, { measure: 10, dynamic: "f" }],
    tempoChanges: [{ measure: 10, bpm: 84 }]
  };
  return score.fromSpec(spec);
}

// 合成教学谱《回声练习》：3/4，二声部轮唱，含声部进入与延长记号
function workEcho() {
  const spec = {
    title: "回声练习（二声部合成谱）",
    composer: "项目组合成",
    meter: "3/4",
    bpm: 92,
    parts: [
      { id: "P1", name: "女高音", code: "S", measures: [
        ["E5:2", "D5:1"], ["C5:3"], ["E5:1", "G5:1", "E5:1"], ["D5:3"],
        ["C5:1", "D5:1", "E5:1"], ["G5:2", "E5:1"], ["D5:1", "C5:1", "B4:1"], ["C5:3*"]
      ] },
      { id: "P2", name: "男高音", code: "T", measures: [
        ["r:3"], ["r:3"], ["G4:2", "E4:1"], ["D4:3"],
        ["E4:1", "G4:1", "G4:1"], ["E4:2", "C4:1"], ["D4:1", "E4:1", "D4:1"], ["E4:3*"]
      ] }
    ],
    directions: [{ measure: 6, dynamic: "mf" }],
    tempoChanges: []
  };
  return score.fromSpec(spec);
}

// 首启样本数据：合成班级、两首合成教学谱与一项分阶段实训任务
function defaultData() {
  const students = [];
  for (let i = 1; i <= 12; i++) {
    const no = i < 10 ? "0" + i : String(i);
    students.push({ id: "stu_" + no, name: "学生" + no });
  }
  const w1 = workMorning();
  w1.id = "wk_01";
  const w2 = workEcho();
  w2.id = "wk_02";
  return {
    profile: null,
    sessions: [],
    classes: [{ id: "cls_01", name: "音乐教育2301班", students: students, createdAt: "2026-12-27T08:00:00.000Z" }],
    works: [w1, w2],
    assignments: [{
      id: "asg_01", classId: "cls_01", className: "音乐教育2301班", workId: "wk_01", workTitle: w1.title,
      title: "《晨歌》分段指挥实训", stages: ["分段练习", "双手协调", "完整指挥"], dueAt: "2026-12-31", createdAt: "2026-12-27T08:00:00.000Z"
    }],
    submissions: [],
    weights: Object.assign({}, evaluate.DEFAULT_WEIGHTS),
    overrides: []
  };
}

function nextId(prefix, list) {
  let max = 0;
  (list || []).forEach(function (item) {
    const match = new RegExp("^" + prefix + "_(\\d+)$").exec(item.id || "");
    if (match) max = Math.max(max, Number(match[1]));
  });
  const next = max + 1;
  return prefix + "_" + (next < 10 ? "0" + next : String(next));
}

function load() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    const seed = defaultData();
    save(seed);
    return seed;
  }
  const db = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
  db.profile = db.profile || null;
  db.sessions = db.sessions || [];
  db.classes = db.classes || [];
  db.works = db.works || [];
  db.assignments = db.assignments || [];
  db.submissions = db.submissions || [];
  db.weights = db.weights || Object.assign({}, evaluate.DEFAULT_WEIGHTS);
  db.overrides = db.overrides || [];
  return db;
}

function save(db) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = DB_PATH + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmp, DB_PATH);
}

module.exports = {
  DB_PATH: DB_PATH,
  defaultData: defaultData,
  nextId: nextId,
  load: load,
  save: save
};
