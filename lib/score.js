"use strict";

const STEP_SEMITONE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const VOICE_MAP = [
  { pattern: /女高|高音|soprano|^S$/i, code: "S", label: "女高音" },
  { pattern: /女低|中音|alto|^A$/i, code: "A", label: "女低音" },
  { pattern: /男高|tenor|^T$/i, code: "T", label: "男高音" },
  { pattern: /男低|低音|bass|^B$/i, code: "B", label: "男低音" }
];

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function voiceCode(name, index) {
  const found = VOICE_MAP.find(function (v) { return v.pattern.test(name || ""); });
  if (found) return found.code;
  return ["S", "A", "T", "B"][index] || ("P" + (index + 1));
}

function parseMeter(meter) {
  const match = /^(\d+)\/(\d+)$/.exec(meter || "");
  if (!match) throw new Error("拍号格式应为如4/4");
  const beats = Number(match[1]);
  const beatType = Number(match[2]);
  if (beats <= 0 || beatType <= 0) throw new Error("拍号数值无效");
  return { beats: beats, beatType: beatType, fullBeats: round3(beats * 4 / beatType) };
}

function midiOf(step, alter, octave) {
  const base = STEP_SEMITONE[step];
  if (base === undefined) return null;
  return 12 * (octave + 1) + base + (alter || 0);
}

function summarizeWork(work) {
  const measureCount = work.measures.length;
  for (let i = 0; i < measureCount; i++) {
    const m = work.measures[i];
    let noteCount = 0;
    let usedBeats = 0;
    const active = [];
    let fermata = false;
    work.parts.forEach(function (part) {
      const pm = part.measures[i];
      if (!pm) return;
      let partActive = false;
      pm.notes.forEach(function (note) {
        usedBeats = Math.max(usedBeats, note.beat - 1 + note.durationBeats);
        if (!note.rest) {
          noteCount += 1;
          partActive = true;
        }
        if (note.fermata) fermata = true;
      });
      if (partActive && active.indexOf(part.code) < 0) active.push(part.code);
    });
    m.noteCount = noteCount;
    m.usedBeats = round3(usedBeats);
    m.activeParts = active;
    m.fermata = m.fermata || fermata;
  }
  return work;
}

function fromSpec(spec) {
  const meterInfo = parseMeter(spec.meter || "4/4");
  const measureCount = Math.max.apply(null, spec.parts.map(function (p) { return p.measures.length; }));
  const parts = spec.parts.map(function (p, index) {
    const measures = [];
    for (let i = 0; i < measureCount; i++) {
      const tokens = p.measures[i] || [];
      const notes = [];
      let cursor = 0;
      tokens.forEach(function (token) {
        const restMatch = /^r:(\d+(?:\.\d+)?)$/.exec(token);
        const noteMatch = /^([A-G])([#b]?)(\d):(\d+(?:\.\d+)?)(\*?)$/.exec(token);
        if (restMatch) {
          const dur = Number(restMatch[1]);
          notes.push({ beat: cursor + 1, durationBeats: dur, rest: true, step: "", octave: 0, midi: null, fermata: false });
          cursor += dur;
          return;
        }
        if (!noteMatch) throw new Error("谱面记号无效：" + token);
        const step = noteMatch[1];
        const alter = noteMatch[2] === "#" ? 1 : (noteMatch[2] === "b" ? -1 : 0);
        const octave = Number(noteMatch[3]);
        const dur = Number(noteMatch[4]);
        notes.push({ beat: cursor + 1, durationBeats: dur, rest: false, step: step, alter: alter, octave: octave, midi: midiOf(step, alter, octave), fermata: noteMatch[5] === "*" });
        cursor += dur;
      });
      measures.push({ index: i + 1, notes: notes });
    }
    return { id: p.id, name: p.name, code: p.code || voiceCode(p.name, index), measures: measures };
  });
  const measures = [];
  for (let i = 0; i < measureCount; i++) {
    measures.push({ index: i + 1, number: String(i + 1), fullBeats: meterInfo.fullBeats, noteCount: 0, usedBeats: 0, activeParts: [], fermata: false, wedge: null, dynamic: null, tempo: null });
  }
  (spec.directions || []).forEach(function (dir) {
    const m = measures[dir.measure - 1];
    if (!m) return;
    if (dir.wedge) m.wedge = dir.wedge;
    if (dir.dynamic) m.dynamic = dir.dynamic;
  });
  (spec.tempoChanges || []).forEach(function (tc) {
    const m = measures[tc.measure - 1];
    if (m) m.tempo = tc.bpm;
  });
  const work = {
    title: spec.title,
    composer: spec.composer || "",
    meter: spec.meter || "4/4",
    bpm: spec.bpm || 80,
    parts: parts,
    measures: measures
  };
  summarizeWork(work);
  work.keyPositions = extractKeyPositions(work);
  work.tasks = generateTasks(work);
  return work;
}

function extractTag(xml, tag) {
  const match = new RegExp("<" + tag + "[^>]*>([\\s\\S]*?)</" + tag + ">").exec(xml);
  return match ? match[1].trim() : "";
}

// 解析 MusicXML（score-partwise），拒绝DOCTYPE与ENTITY声明
function parseMusicXml(xml) {
  if (typeof xml !== "string" || !xml.trim()) throw new Error("MusicXML内容为空");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("拒绝包含DOCTYPE或ENTITY声明的文档");
  if (!/<score-partwise\b/.test(xml)) throw new Error("仅支持score-partwise格式的MusicXML");
  const partListMatch = /<part-list>([\s\S]*?)<\/part-list>/.exec(xml);
  if (!partListMatch) throw new Error("缺少part-list声部定义");
  const partNames = {};
  const order = [];
  const partDefRe = /<score-part\b[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/score-part>/g;
  let def;
  while ((def = partDefRe.exec(partListMatch[1]))) {
    partNames[def[1]] = extractTag(def[2], "part-name") || def[1];
    order.push(def[1]);
  }
  if (order.length === 0) throw new Error("未定义任何声部");

  const title = extractTag(xml, "work-title") || extractTag(xml, "movement-title") || "未命名合唱总谱";
  const composerMatch = /<creator[^>]*type="composer"[^>]*>([\s\S]*?)<\/creator>/.exec(xml);
  const composer = composerMatch ? composerMatch[1].trim() : "";
  const tempoMatch = /<sound\b[^>]*tempo="(\d+(?:\.\d+)?)"/.exec(xml);
  let bpm = tempoMatch ? Number(tempoMatch[1]) : 0;
  if (!bpm) {
    const perMinute = /<per-minute>(\d+(?:\.\d+)?)<\/per-minute>/.exec(xml);
    if (perMinute) bpm = Number(perMinute[1]);
  }
  if (!bpm) bpm = 80;

  let meter = "";
  const parts = [];
  const measureMap = {};
  let globalTempo = bpm;

  order.forEach(function (pid, partIndex) {
    const partRe = new RegExp('<part\\b[^>]*id="' + pid + '"[^>]*>([\\s\\S]*?)</part>');
    const partMatch = partRe.exec(xml);
    if (!partMatch) return;
    const partBody = partMatch[1];
    const measures = [];
    const measureRe = /<measure\b[^>]*>([\s\S]*?)<\/measure>/g;
    let mm;
    let divisions = 1;
    let measureIndex = 0;
    while ((mm = measureRe.exec(partBody))) {
      measureIndex += 1;
      const inner = mm[1];
      const tokenRe = /(<attributes>[\s\S]*?<\/attributes>|<backup>[\s\S]*?<\/backup>|<forward\b[^>]*>[\s\S]*?<\/forward>|<forward\b[^>]*\/>|<direction\b[^>]*>[\s\S]*?<\/direction>|<sound\b[^>]*\/>|<note\b[\s\S]*?<\/note>)/g;
      let token;
      let cursor = 0;
      const notes = [];
      const dirs = [];
      let measureTempo = null;
      while ((token = tokenRe.exec(inner))) {
        const chunk = token[1];
        if (chunk.indexOf("<attributes>") === 0) {
          const div = /<divisions>(\d+)<\/divisions>/.exec(chunk);
          if (div) divisions = Math.max(1, Number(div[1]));
          const time = /<time>[\s\S]*?<beats>(\d+)<\/beats>[\s\S]*?<beat-type>(\d+)<\/beat-type>[\s\S]*?<\/time>/.exec(chunk);
          if (time) {
            const currentMeter = time[1] + "/" + time[2];
            if (!meter) meter = currentMeter;
            if (measureMap[measureIndex]) measureMap[measureIndex].meter = currentMeter;
          }
        } else if (chunk.indexOf("<backup>") === 0) {
          const dur = /<duration>(\d+)<\/duration>/.exec(chunk);
          if (dur) cursor = Math.max(0, cursor - Number(dur[1]) / divisions);
        } else if (chunk.indexOf("<forward") === 0) {
          const dur = /<duration>(\d+)<\/duration>/.exec(chunk);
          if (dur) cursor += Number(dur[1]) / divisions;
        } else if (chunk.indexOf("<direction") === 0) {
          const dyn = /<dynamics\b[^>]*>[\s\S]*?<(pp|p|mp|mf|f|ff|fff|sfz)\b/.exec(chunk);
          const wedge = /<wedge\b[^>]*type="(crescendo|diminuendo)"/.exec(chunk);
          if (dyn) dirs.push({ dynamic: dyn[1] });
          if (wedge) dirs.push({ wedge: wedge[1] });
        } else if (chunk.indexOf("<sound") === 0) {
          const tempo = /tempo="(\d+(?:\.\d+)?)"/.exec(chunk);
          if (tempo) {
            measureTempo = Number(tempo[1]);
            globalTempo = measureTempo;
          }
        } else if (chunk.indexOf("<note") === 0) {
          const durMatch = /<duration>(\d+)<\/duration>/.exec(chunk);
          const durBeats = durMatch ? Number(durMatch[1]) / divisions : 1;
          const isRest = /<rest\b/.test(chunk);
          const stepMatch = /<step>([A-G])<\/step>/.exec(chunk);
          const octaveMatch = /<octave>(-?\d+)<\/octave>/.exec(chunk);
          const alterMatch = /<alter>(-?\d+)<\/alter>/.exec(chunk);
          const fermata = /<fermata\b/.test(chunk);
          const noteDyn = /<dynamics\b[^>]*>[\s\S]*?<(pp|p|mp|mf|f|ff|fff|sfz)\b/.exec(chunk);
          let step = "";
          let octave = 0;
          let alter = 0;
          let midi = null;
          if (!isRest && stepMatch) {
            step = stepMatch[1];
            octave = octaveMatch ? Number(octaveMatch[1]) : 4;
            alter = alterMatch ? Number(alterMatch[1]) : 0;
            midi = midiOf(step, alter, octave);
          }
          notes.push({
            beat: round3(cursor + 1), durationBeats: round3(durBeats), rest: isRest || !stepMatch,
            step: step, alter: alter, octave: octave, midi: midi, fermata: fermata,
            dynamic: noteDyn ? noteDyn[1] : null
          });
          if (noteDyn) dirs.push({ dynamic: noteDyn[1] });
          cursor += durBeats;
        }
      }
      measures.push({ index: measureIndex, notes: notes });
      if (!measureMap[measureIndex]) {
        measureMap[measureIndex] = { wedge: null, dynamic: null, tempo: null, dirs: [] };
      }
      dirs.forEach(function (d) {
        if (d.wedge) measureMap[measureIndex].wedge = d.wedge;
        if (d.dynamic) measureMap[measureIndex].dynamic = d.dynamic;
      });
      if (measureTempo) measureMap[measureIndex].tempo = measureTempo;
    }
    parts.push({
      id: pid,
      name: partNames[pid],
      code: voiceCode(partNames[pid], partIndex),
      measures: measures
    });
  });
  if (parts.length === 0) throw new Error("未找到任何声部的乐谱内容");
  if (!meter) meter = "4/4";
  const meterInfo = parseMeter(meter);
  const measureCount = Math.max.apply(null, parts.map(function (p) { return p.measures.length; }));
  const measures = [];
  for (let i = 1; i <= measureCount; i++) {
    const info = measureMap[i] || {};
    measures.push({
      index: i, number: String(i), fullBeats: meterInfo.fullBeats, noteCount: 0, usedBeats: 0,
      activeParts: [], fermata: false,
      wedge: info.wedge || null, dynamic: info.dynamic || null, tempo: info.tempo || null
    });
  }
  const work = { title: title, composer: composer, meter: meter, bpm: globalTempo, parts: parts, measures: measures };
  summarizeWork(work);
  if (work.measures.every(function (m) { return m.noteCount === 0; })) throw new Error("乐谱中没有任何音符");
  work.keyPositions = extractKeyPositions(work);
  work.tasks = generateTasks(work);
  return work;
}

function partName(work, code) {
  const found = work.parts.find(function (p) { return p.code === code; });
  return found ? found.name : code;
}

// 提取指挥重点位置：弱起、声部进入、声部交替、节奏突变、延长记号、渐强渐弱与作品结束
function extractKeyPositions(work) {
  const positions = [];
  const count = work.measures.length;
  const seen = {};
  function push(item) {
    const key = item.measure + "|" + item.type;
    if (seen[key]) return;
    seen[key] = true;
    positions.push(item);
  }
  if (count === 0) return positions;

  // 弱起小节
  const first = work.measures[0];
  if (first.usedBeats > 0 && first.usedBeats < first.fullBeats - 0.01) {
    push({ measure: 1, beat: 1, type: "pickup", label: "弱起小节", detail: "首小节仅" + first.usedBeats + "拍，不足" + first.fullBeats + "拍" });
  }
  // 声部首次进入
  work.parts.forEach(function (part) {
    let firstNoteMeasure = 0;
    for (const pm of part.measures) {
      if (pm.notes.some(function (n) { return !n.rest; })) { firstNoteMeasure = pm.index; break; }
    }
    if (firstNoteMeasure > 1) {
      push({ measure: firstNoteMeasure, beat: 1, type: "partEntry", label: "声部进入", detail: part.name + "首次进入", part: part.name });
    }
  });
  // 声部交替、节奏突变、延长、力度、拍号变化与速度变化
  for (let i = 0; i < count; i++) {
    const m = work.measures[i];
    const prev = i > 0 ? work.measures[i - 1] : null;
    if (prev) {
      const prevSet = prev.activeParts.slice().sort().join(",");
      const curSet = m.activeParts.slice().sort().join(",");
      if (prevSet && curSet && prevSet !== curSet) {
        const names = m.activeParts.map(function (code) { return partName(work, code); }).join("、");
        push({ measure: m.index, beat: 1, type: "partAlternation", label: "声部交替", detail: "声部组合变为" + names });
      }
      if (prev.noteCount > 0 && m.noteCount > 0) {
        const ratio = m.noteCount / prev.noteCount;
        if (ratio >= 2.4 || ratio <= 0.42) {
          push({ measure: m.index, beat: 1, type: "rhythmChange", label: "节奏突变", detail: "音符密度由" + prev.noteCount + "变为" + m.noteCount });
        }
      }
    }
    if (m.fermata) push({ measure: m.index, beat: 1, type: "fermata", label: "延长记号", detail: "第" + m.index + "小节存在延长记号" });
    if (m.wedge === "crescendo") push({ measure: m.index, beat: 1, type: "dynamic", label: "渐强", detail: "第" + m.index + "小节渐强" });
    if (m.wedge === "diminuendo") push({ measure: m.index, beat: 1, type: "dynamic", label: "渐弱", detail: "第" + m.index + "小节渐弱" });
    if (m.dynamic) push({ measure: m.index, beat: 1, type: "dynamic", label: "力度变化", detail: "第" + m.index + "小节标记力度 " + m.dynamic });
    if (m.tempo) push({ measure: m.index, beat: 1, type: "tempoChange", label: "速度变化", detail: "第" + m.index + "小节速度变为 " + m.tempo });
  }
  // 作品结束
  push({ measure: count, beat: 1, type: "ending", label: "作品结束", detail: "共" + count + "小节，收拍结束" });
  positions.sort(function (a, b) { return a.measure - b.measure || a.type.localeCompare(b.type); });
  return positions;
}

const CUE_TEXT = {
  pickup: "预备拍后弱起进入",
  partEntry: "关注声部进入，提前给出提示",
  partAlternation: "保持拍点，关注声部交接",
  rhythmChange: "节奏突变，提前给拍",
  fermata: "延长记号，保持拍点并收拍",
  dynamic: "渐强渐弱，左手展开控制力度",
  tempoChange: "速度变化，调整挥拍幅度与速度",
  ending: "结束收拍，稳定收音"
};

// 按小节窗口与关键位置生成分段指挥任务
function generateTasks(work) {
  const count = work.measures.length;
  if (count === 0) return [];
  const windowSize = 4;
  const tasks = [];
  let taskNo = 0;
  for (let start = 1; start <= count; start += windowSize) {
    const end = Math.min(count, start + windowSize - 1);
    taskNo += 1;
    const keys = (work.keyPositions || []).filter(function (k) { return k.measure >= start && k.measure <= end; });
    const focus = [];
    keys.forEach(function (k) { if (focus.indexOf(k.label) < 0) focus.push(k.label); });
    if (focus.length === 0) focus.push("稳定拍与拍型保持");
    const cues = keys.map(function (k) {
      return {
        measure: k.measure, beat: k.beat || 1, type: k.type, label: k.label,
        text: (k.detail || k.label) + "：" + (CUE_TEXT[k.type] || "按标准拍型挥拍"),
        leadBeats: k.type === "pickup" || k.type === "partEntry" ? 2 : 1
      };
    });
    tasks.push({
      id: "T" + (taskNo < 10 ? "0" + taskNo : String(taskNo)),
      title: "第" + start + "—" + end + "小节 " + focus[0],
      startMeasure: start,
      endMeasure: end,
      measures: Array.from({ length: end - start + 1 }, function (_, i) { return start + i; }),
      focus: focus,
      cues: cues,
      keyCount: keys.length,
      bpmRange: [Math.max(40, work.bpm - 10), work.bpm + 10]
    });
  }
  return tasks;
}

module.exports = {
  parseMeter: parseMeter,
  parseMusicXml: parseMusicXml,
  fromSpec: fromSpec,
  extractKeyPositions: extractKeyPositions,
  generateTasks: generateTasks
};
