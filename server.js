"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const store = require("./lib/store");
const pose = require("./lib/pose");
const patterns = require("./lib/patterns");
const choir = require("./lib/choir");
const bimanual = require("./lib/bimanual");
const score = require("./lib/score");
const evaluate = require("./lib/evaluate");
const training = require("./lib/training");

const PORT = Number(process.env.PORT || 4108);
const PUBLIC_DIR = path.join(__dirname, "public");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

const SAMPLE_XML = [
  '<score-partwise version="3.1">',
  '<work><work-title>导入示例（二声部合成谱）</work-title></work>',
  '<part-list>',
  '<score-part id="P1"><part-name>女高音</part-name></score-part>',
  '<score-part id="P2"><part-name>男低音</part-name></score-part>',
  '</part-list>',
  '<part id="P1">',
  '<measure number="1"><attributes><divisions>2</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>',
  '<direction><direction-type><dynamics><mf/></dynamics></direction-type></direction>',
  '<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration></note>',
  '<note><pitch><step>D</step><octave>5</octave></pitch><duration>2</duration></note>',
  '<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration></note></measure>',
  '<measure number="2"><note><pitch><step>D</step><octave>5</octave></pitch><duration>4</duration></note>',
  '<note><rest/><duration>2</duration></note>',
  '<note><pitch><step>E</step><octave>5</octave></pitch><duration>2</duration><notations><fermata type="upright"/></notations></note></measure>',
  '<measure number="3"><direction><direction-type><wedge type="crescendo"/></direction-type></direction>',
  '<note><pitch><step>G</step><octave>5</octave></pitch><duration>4</duration></note>',
  '<note><pitch><step>E</step><octave>5</octave></pitch><duration>4</duration></note></measure>',
  '<measure number="4"><note><pitch><step>C</step><octave>5</octave></pitch><duration>8</duration></note></measure>',
  '</part>',
  '<part id="P2">',
  '<measure number="1"><attributes><divisions>2</divisions></attributes>',
  '<note><rest/><duration>8</duration></note></measure>',
  '<measure number="2"><note><rest/><duration>8</duration></note></measure>',
  '<measure number="3"><note><pitch><step>C</step><octave>3</octave></pitch><duration>4</duration></note>',
  '<note><pitch><step>G</step><octave>3</octave></pitch><duration>4</duration></note></measure>',
  '<measure number="4"><note><pitch><step>C</step><octave>3</octave></pitch><duration>8</duration></note></measure>',
  '</part>',
  '<sound tempo="80"/>',
  '</score-partwise>'
].join("");

function sendJson(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(text) });
  res.end(text);
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on("data", function (c) {
      size += c.length;
      if (size > 8 * 1024 * 1024) {
        reject(new Error("请求体超过8MiB"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", function () {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(new Error("JSON格式错误"));
      }
    });
    req.on("error", reject);
  });
}

function serveStatic(req, res, pathname) {
  const rel = pathname === "/" ? "/index.html" : pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  res.end(fs.readFileSync(file));
}

function buildSession(db, body, save) {
  const trace = body.trace;
  if (!Array.isArray(trace) || trace.length < 10) throw new Error("挥拍轨迹帧数不足");
  const patternId = body.patternId || "p4";
  const bpm = Number(body.bpm || 80);
  const evaluation = patterns.evaluatePattern(trace, patternId, { targetBpm: bpm });
  const choirResult = choir.simulate(trace, { commands: body.commands || [], targetBpm: bpm });
  let bimanualResult = null;
  if (Array.isArray(body.leftTrace) && body.leftTrace.length >= 5) {
    bimanualResult = bimanual.analyze({
      right: trace, left: body.leftTrace,
      expected: body.expected || [], recognized: body.recognized || []
    });
  }
  const durationSec = Math.max(0, Math.round((trace[trace.length - 1].t - trace[0].t) * 10) / 10);
  const session = {
    id: save ? store.nextId("ses", db.sessions) : "",
    studentId: body.studentId || "stu_01",
    studentName: body.studentName || "学生01",
    patternId: patternId,
    patternName: evaluation.patternName,
    bpm: bpm,
    durationSec: durationSec,
    createdAt: new Date().toISOString(),
    trace: trace,
    leftTrace: body.leftTrace || [],
    commands: body.commands || [],
    evaluation: evaluation,
    choir: choirResult,
    bimanual: bimanualResult
  };
  const review = evaluate.buildReview(session, db.weights, []);
  session.review = review;
  if (save) {
    db.sessions.push(session);
  }
  return session;
}

async function handleApi(req, res, pathname, method) {
  const db = store.load();
  if (method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, { ok: true, name: "挥韵", version: "V1.0", port: PORT });
  }
  if (method === "GET" && pathname === "/api/state") {
    return sendJson(res, 200, {
      profile: db.profile, sessions: db.sessions.length, classes: db.classes, works: db.works.map(function (w) {
        return { id: w.id, title: w.title, composer: w.composer, meter: w.meter, bpm: w.bpm, measureCount: w.measures.length, partCount: w.parts.length, keyCount: w.keyPositions.length, taskCount: w.tasks.length };
      }), assignments: db.assignments, submissions: db.submissions.length, weights: db.weights
    });
  }
  if (method === "GET" && pathname === "/api/pose/sample") {
    return sendJson(res, 200, pose.sampleFrame());
  }
  if (method === "POST" && pathname === "/api/pose/calibrate") {
    const body = await readBody(req);
    const calibration = pose.calibrate(body.frame);
    calibration.calibratedAt = new Date().toISOString();
    db.profile = calibration;
    store.save(db);
    return sendJson(res, 200, calibration);
  }
  if (method === "GET" && pathname === "/api/patterns") {
    return sendJson(res, 200, { patterns: patterns.listPatterns() });
  }
  if (method === "POST" && pathname === "/api/patterns/synthesize") {
    const body = await readBody(req);
    const mode = body.mode || "standard";
    const options = { bpm: Number(body.bpm || 80), cycles: Number(body.cycles || 2), seed: 20261227 };
    if (mode === "weakBeat3") options.beatScale = { 3: 0.45 };
    else if (mode === "highBeat1") options.beatShiftY = { 1: 0.35 };
    else if (mode === "unstable") options.intervalJitter = 0.3;
    const patternId = body.patternId || "p4";
    const trace = patterns.synthesizeTrace(patternId, options);
    return sendJson(res, 200, { pattern: patterns.getPattern(patternId), trace: trace, mode: mode });
  }
  if (method === "POST" && pathname === "/api/patterns/evaluate") {
    const body = await readBody(req);
    const save = !!body.save;
    const session = buildSession(db, body, save);
    if (save) store.save(db);
    return sendJson(res, 200, { session: session, review: session.review });
  }
  if (method === "POST" && pathname === "/api/choir/simulate") {
    const body = await readBody(req);
    if (!Array.isArray(body.trace) || body.trace.length < 10) throw new Error("挥拍轨迹帧数不足");
    return sendJson(res, 200, choir.simulate(body.trace, { commands: body.commands || [], targetBpm: Number(body.bpm || 80) }));
  }
  if (method === "POST" && pathname === "/api/bimanual/analyze") {
    const body = await readBody(req);
    let input;
    if (Array.isArray(body.right) && Array.isArray(body.left)) {
      input = { right: body.right, left: body.left, expected: body.expected || [], recognized: body.recognized || [] };
    } else {
      input = bimanual.buildScenario(body.patternId || "p4", body.scenario || "standard", Number(body.bpm || 80));
    }
    const result = bimanual.analyze(input);
    return sendJson(res, 200, { scenario: body.scenario || "custom", right: input.right, left: input.left, expected: input.expected, recognized: input.recognized, result: result });
  }
  if (method === "GET" && pathname === "/api/works") {
    return sendJson(res, 200, db.works.map(function (w) {
      return { id: w.id, title: w.title, composer: w.composer, meter: w.meter, bpm: w.bpm, measureCount: w.measures.length, partCount: w.parts.length, keyCount: w.keyPositions.length, taskCount: w.tasks.length };
    }));
  }
  if (method === "GET" && pathname === "/api/sample-xml") {
    return sendJson(res, 200, { xml: SAMPLE_XML });
  }
  const workMatch = /^\/api\/works\/([^/]+)$/.exec(pathname);
  if (workMatch && method === "GET") {
    const work = db.works.find(function (w) { return w.id === workMatch[1]; });
    if (!work) return sendJson(res, 404, { error: "作品不存在" });
    return sendJson(res, 200, work);
  }
  if (method === "POST" && pathname === "/api/works/import") {
    const body = await readBody(req);
    const parsed = score.parseMusicXml(body.xml || "");
    parsed.id = store.nextId("wk", db.works);
    parsed.source = "import";
    db.works.push(parsed);
    store.save(db);
    return sendJson(res, 200, parsed);
  }
  if (method === "POST" && pathname === "/api/classes") {
    const body = await readBody(req);
    const cls = training.createClass(db, body);
    store.save(db);
    return sendJson(res, 200, cls);
  }
  if (method === "POST" && pathname === "/api/assignments") {
    const body = await readBody(req);
    const assignment = training.createAssignment(db, body);
    store.save(db);
    return sendJson(res, 200, assignment);
  }
  if (method === "GET" && pathname === "/api/sessions") {
    return sendJson(res, 200, db.sessions.map(function (s) {
      return {
        id: s.id, studentName: s.studentName, patternName: s.patternName, bpm: s.bpm, durationSec: s.durationSec,
        score: s.evaluation.score, total: s.review.total, grade: s.review.grade, submitted: !!s.submitted, createdAt: s.createdAt
      };
    }));
  }
  const sessionMatch = /^\/api\/sessions\/([^/]+)$/.exec(pathname);
  if (sessionMatch && method === "GET") {
    const session = db.sessions.find(function (s) { return s.id === sessionMatch[1]; });
    if (!session) return sendJson(res, 404, { error: "训练记录不存在" });
    session.review = evaluate.buildReview(session, db.weights, session.reviewOverrides || []);
    return sendJson(res, 200, session);
  }
  const reviewMatch = /^\/api\/sessions\/([^/]+)\/review$/.exec(pathname);
  if (reviewMatch && method === "POST") {
    const body = await readBody(req);
    const session = db.sessions.find(function (s) { return s.id === reviewMatch[1]; });
    if (!session) return sendJson(res, 404, { error: "训练记录不存在" });
    if (body.weights) db.weights = evaluate.normalizeWeights(body.weights);
    if (body.override && body.override.dimension) {
      session.reviewOverrides = session.reviewOverrides || [];
      session.reviewOverrides.push({
        dimension: body.override.dimension,
        value: Number(body.override.value),
        reason: body.override.reason || "教师人工确认艺术风格",
        at: new Date().toISOString()
      });
    }
    session.review = evaluate.buildReview(session, db.weights, session.reviewOverrides || []);
    store.save(db);
    return sendJson(res, 200, { review: session.review, weights: db.weights });
  }
  if (method === "POST" && pathname === "/api/submissions") {
    const body = await readBody(req);
    const record = training.submitSession(db, body);
    store.save(db);
    return sendJson(res, 200, record);
  }
  if (method === "GET" && pathname === "/api/report") {
    const url = new URL(req.url, "http://127.0.0.1");
    const classId = url.searchParams.get("classId") || (db.classes[0] && db.classes[0].id);
    if (!classId) return sendJson(res, 404, { error: "尚未创建班级" });
    return sendJson(res, 200, training.classReport(db, classId));
  }
  return sendJson(res, 404, { error: "接口不存在" });
}

const server = http.createServer(function (req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname.startsWith("/api/")) {
    handleApi(req, res, url.pathname, req.method).catch(function (err) {
      sendJson(res, 400, { error: err.message || String(err) });
    });
    return;
  }
  serveStatic(req, res, url.pathname);
});

if (require.main === module) {
  server.listen(PORT, "127.0.0.1", function () {
    console.log("挥韵 V1.0 http://127.0.0.1:" + PORT);
  });
}

module.exports = { server: server, handleApi: handleApi };
