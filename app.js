/* =========================================================
   تنظیمات پایه و ثابت‌ها
   ========================================================= */
const KEY = "classroom-data";
const GAP = 15;                       // فاصله‌ی افقی برای تشخیص جدایی سلول‌ها در PDF
const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const SUMMARY_HEADERS = [
  "ردیف", "کلاس", "نام و نام خانوادگی", "نام پدر", "کد دانش‌آموزی", "کد ملی",
  "حاضر", "غایب", "تأخیر", "میانگین نمرات", "تعداد مثبت", "تعداد منفی", "جمع امتیاز"
];
const DEFAULT_POS = [
  "پاسخ درست به سؤال", "همکاری در کلاس", "کمک به همکلاسی", "ارسال به‌موقع تکلیف",
  "انجام کامل تکلیف", "نظم و رعایت انضباط", "مشارکت فعال در درس"
];
const DEFAULT_NEG = [
  "تأخیر در ورود به کلاس", "تأخیر در ارسال تکلیف", "عدم ارسال تکلیف",
  "بی‌نظمی در کلاس", "عدم همکاری", "بی‌توجهی در کلاس"
];

let data;
let pendingImport = null;

/* =========================================================
   ابزارهای کمکی
   ========================================================= */
const $ = id => document.getElementById(id);
const val = id => $(id).value.trim();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const toFa = v => String(v ?? "").replace(/[0-9]/g, d => FA_DIGITS[d]);
const toEn = s => String(s ?? "")
  .replace(/[۰-۹]/g, d => String(FA_DIGITS.indexOf(d)))
  .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
const num = s => parseFloat(toEn(s).replace(",", "."));
const esc = s => String(s ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const normFa = s => String(s ?? "").replace(/ي/g, "ی").replace(/ك/g, "ک");
const avg = arr => arr.reduce((a, b) => a + b, 0) / arr.length;
const fmt = n => (n == null || isNaN(n) ? "—" : Math.round(n * 100) / 100);
const isCode = s => /^\d{6,10}$/.test(toEn(s).trim());
const byDate = (a, b) => b.date.localeCompare(a.date);
const typeLabel = t => (t === "pos" ? "مثبت" : "منفی");
const safeName = s => String(s).replace(/[\\/:*?"<>|]/g, "-").trim();
const fmtReason = r => (r.value == null ? r.text : `${r.text} | ${r.value}`);

// نمایش یک سلول: مقدار خام یا {html: "..."}
function cell(v) {
  if (v && typeof v === "object" && "html" in v) return v.html;
  return esc(toFa(v ?? ""));
}

function htmlTable(headers, rows) {
  const body = rows.length
    ? rows.map(r => `<tr>${r.map(v => `<td>${cell(v)}</td>`).join("")}</tr>`).join("")
    : `<tr><td colspan="${headers.length}">داده‌ای وجود ندارد</td></tr>`;
  return `<table><thead><tr>${headers.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>`;
}

const delBtn = (kind, id) => ({
  html: `<button class="danger small" onclick="deleteRecord('${kind}','${id}')">حذف</button>`
});

function isValidNationalId(s) {
  if (!/^\d{10}$/.test(s) || /^(\d)\1{9}$/.test(s)) return false;
  const d = s.split("").map(Number);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += d[i] * (10 - i);
  const r = sum % 11;
  return (r < 2 && d[9] === r) || (r >= 2 && d[9] === 11 - r);
}

function fillSelect(id, items, emptyLabel) {
  const sel = $(id);
  const keep = sel.value;
  sel.innerHTML = items.length
    ? items.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("")
    : `<option value="">${esc(emptyLabel)}</option>`;
  if (items.some(([v]) => v === keep)) sel.value = keep;
}

/* =========================================================
   داده‌ها و ذخیره‌سازی
   ========================================================= */
function defaultReasons() {
  return {
    pos: DEFAULT_POS.map(t => ({ text: t, value: null })),
    neg: DEFAULT_NEG.map(t => ({ text: t, value: null })),
  };
}

function emptyData() {
  return {
    schools: [], students: [], attendance: [], grades: [], behavior: [],
    settings: { posValue: 1, negValue: 0.5, reasons: defaultReasons() },
    currentSchoolId: "", currentClass: "",
  };
}

function normalize(d) {
  const base = emptyData();
  const out = { ...base, ...d };
  out.settings = { ...base.settings, ...(d.settings || {}) };
  out.settings.reasons = { ...base.settings.reasons, ...((d.settings || {}).reasons || {}) };
  // کلیدهای قدیمی که دیگر استفاده نمی‌شوند
  delete out.settings.baseScore;
  delete out.settings.minScore;
  delete out.settings.maxScore;
  // مهاجرت ساختار قدیمی (آرایه‌ی positives)
  if (Array.isArray(d.positives)) {
    out.behavior = [
      ...(out.behavior || []),
      ...d.positives.map(p => ({
        id: p.id || uid(), date: p.date, studentId: p.studentId, type: "pos",
        reason: p.reason || "", value: p.value ?? out.settings.posValue,
      })),
    ];
  }
  delete out.positives;
  for (const k of ["schools", "students", "attendance", "grades", "behavior"]) {
    if (!Array.isArray(out[k])) out[k] = [];
  }
  return out;
}

function load() {
  try {
    return normalize(JSON.parse(localStorage.getItem(KEY)) || {});
  } catch {
    return emptyData();
  }
}

function save() { localStorage.setItem(KEY, JSON.stringify(data)); }
function commit() { save(); render(); }

/* =========================================================
   تاریخ شمسی
   ========================================================= */
function g2j(gy, gm, gd) {
  const gdm = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  const gy2 = gm > 2 ? gy + 1 : gy;
  let days = 355666 + 365 * gy + Math.floor((gy2 + 3) / 4)
    - Math.floor((gy2 + 99) / 100) + Math.floor((gy2 + 399) / 400)
    + gd + gdm[gm - 1];
  let jy = -1595 + 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    jy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let jm, jd;
  if (days < 186) {
    jm = 1 + Math.floor(days / 31);
    jd = 1 + (days % 31);
  } else {
    jm = 7 + Math.floor((days - 186) / 30);
    jd = 1 + ((days - 186) % 30);
  }
  return [jy, jm, jd];
}

// تاریخ میلادی ۱ فروردین سال شمسی jy (به صورت UTC)
function farvardin1(jy) {
  const gy = jy + 621;
  for (let d = 19; d <= 23; d++) {
    const j = g2j(gy, 3, d);
    if (j[0] === jy && j[1] === 1 && j[2] === 1) return new Date(Date.UTC(gy, 2, d));
  }
  return null;
}

// ورودی شمسی (۱۴۰۵/۰۵/۱۲) ← خروجی ISO میلادی (2026-05-12) یا null
function j2gIso(str) {
  const parts = toEn(str).trim().split(/[\/\-.]/).map(s => s.trim());
  if (parts.length !== 3 || parts.some(p => !/^\d+$/.test(p))) return null;
  const [jy, jm, jd] = parts.map(Number);
  if (jy < 1300 || jy > 1500 || jm < 1 || jm > 12 || jd < 1 || jd > 31) return null;
  const idx = jm <= 6 ? (jm - 1) * 31 + jd : 186 + (jm - 7) * 30 + jd;
  const base = farvardin1(jy);
  if (!base) return null;
  const d = new Date(base.getTime() + (idx - 1) * 86400000);
  const iso = d.toISOString().slice(0, 10);
  const [gy, gm, gd] = iso.split("-").map(Number);
  const back = g2j(gy, gm, gd);
  return back[0] === jy && back[1] === jm && back[2] === jd ? iso : null; // تاریخ‌های نامعتبر رد می‌شوند
}

// ISO میلادی ← نمایش شمسی با ارقام فارسی
function isoToJ(iso) {
  if (!iso) return "";
  const [gy, gm, gd] = iso.split("-").map(Number);
  const [jy, jm, jd] = g2j(gy, gm, gd);
  return toFa(`${jy}/${String(jm).padStart(2, "0")}/${String(jd).padStart(2, "0")}`);
}

function ymd(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function todayIso() { return ymd(new Date()); }

// خواندن تاریخ از یک فیلد: خالی = امروز، نامعتبر = هشدار و null
function dateFrom(id) {
  const raw = val(id);
  if (!raw) return todayIso();
  const iso = j2gIso(raw);
  if (!iso) {
    alert("تاریخ شمسی معتبر نیست. مثال: ۱۴۰۵/۰۵/۱۲");
    return null;
  }
  return iso;
}

/* =========================================================
   مدرسه، کلاس و دانش‌آموز
   ========================================================= */
function currentSchool() { return data.schools.find(s => s.id === data.currentSchoolId) || null; }
function schoolName(id) { const s = data.schools.find(x => x.id === id); return s ? s.name : ""; }
function schoolStudents() { return data.students.filter(s => s.schoolId === data.currentSchoolId); }
function classNames() { return [...new Set(schoolStudents().map(s => s.className).filter(Boolean))]; }
function classStudents() {
  return schoolStudents().filter(s => !data.currentClass || s.className === data.currentClass);
}
function classIds() { return new Set(classStudents().map(s => s.id)); }
function studentById(id) { return data.students.find(s => s.id === id); }
function nameOf(id) { const s = studentById(id); return s ? s.name : "—"; }
function recordsIn(arr, ids) { return arr.filter(r => ids.has(r.studentId)).sort(byDate); }

function changeSchool() {
  data.currentSchoolId = $("schoolSelect").value;
  data.currentClass = "";
  commit();
}
function changeClass() {
  data.currentClass = $("classSelect").value;
  commit();
}

function addSchool() {
  const name = val("newSchool");
  if (!name) return alert("نام مدرسه را وارد کنید.");
  if (data.schools.some(s => s.name === name)) return alert("این مدرسه قبلاً ثبت شده است.");
  const s = { id: uid(), name };
  data.schools.push(s);
  data.currentSchoolId = s.id;
  data.currentClass = "";
  $("newSchool").value = "";
  commit();
}

function purge(ids) {
  data.attendance = data.attendance.filter(r => !ids.has(r.studentId));
  data.grades = data.grades.filter(r => !ids.has(r.studentId));
  data.behavior = data.behavior.filter(r => !ids.has(r.studentId));
}

function deleteSchool() {
  const sc = currentSchool();
  if (!sc) return alert("مدرسه‌ای انتخاب نشده است.");
  if (!confirm(`مدرسه‌ی «${sc.name}» و همه‌ی اطلاعات آن حذف شود؟ این کار برگشت‌پذیر نیست.`)) return;
  const ids = new Set(schoolStudents().map(s => s.id));
  data.students = data.students.filter(s => s.schoolId !== sc.id);
  purge(ids);
  data.schools = data.schools.filter(s => s.id !== sc.id);
  data.currentSchoolId = data.schools[0] ? data.schools[0].id : "";
  data.currentClass = "";
  commit();
}

function deleteStudent(id) {
  const s = studentById(id);
  if (!s || !confirm(`«${s.name}» و همه‌ی سوابقش حذف شود؟`)) return;
  data.students = data.students.filter(x => x.id !== id);
  purge(new Set([id]));
  commit();
}

function deleteRecord(kind, id) {
  data[kind] = data[kind].filter(r => r.id !== id);
  commit();
}

function addStudentManual() {
  if (!currentSchool()) return alert("ابتدا یک مدرسه اضافه کنید.");
  const name = val("stName");
  const father = val("stFather");
  const code = toEn(val("stCode")).replace(/\s/g, "");
  const nat = toEn(val("stNational")).replace(/\s/g, "");
  const cls = val("stClass") || data.currentClass;

  if (!name) return alert("نام دانش‌آموز را وارد کنید.");
  if (!cls) return alert("نام کلاس را وارد کنید.");
  if (code && !isCode(code)) return alert("کد دانش‌آموزی باید ۶ تا ۱۰ رقم باشد.");
  if (nat && !isValidNationalId(nat)) return alert("کد ملی نامعتبر است. باید ۱۰ رقم و کد کنترل درست داشته باشد.");
  if (code && schoolStudents().some(s => s.code === code)) return alert("این کد دانش‌آموزی قبلاً در این مدرسه ثبت شده است.");

  data.students.push({
    id: uid(), schoolId: data.currentSchoolId, className: cls,
    name, fatherName: father, code, nationalId: nat,
  });
  data.currentClass = cls;
  ["stName", "stFather", "stCode", "stNational", "stClass"].forEach(id => ($(id).value = ""));
  commit();
}

/* =========================================================
   ورود لیست از PDF
   ========================================================= */
async function readPdf(file) {
  pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const lines = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    lines.push(...itemsToLines(content.items));
  }
  return lines; // هر خط: آرایه‌ای از سلول‌ها به ترتیب راست به چپ
}

// گروه‌بندی آیتم‌های متنی به خط‌ها و سلول‌ها
function itemsToLines(items) {
  const parts = items
    .filter(it => it.str && it.str.trim())
    .map(it => ({ s: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0 }))
    .sort((a, b) => b.y - a.y || b.x - a.x);

  const groups = [];
  parts.forEach(p => {
    const last = groups[groups.length - 1];
    if (last && Math.abs(last.y - p.y) <= 3) last.items.push(p);
    else groups.push({ y: p.y, items: [p] });
  });

  return groups
    .map(g => {
      const its = g.items.sort((a, b) => b.x - a.x); // راست به چپ (فارسی)
      const cells = [];
      let prev = null;
      its.forEach(p => {
        const gap = prev ? prev.x - (p.x + p.w) : Infinity;
        if (!prev || gap >= GAP) cells.push({ text: p.s });
        else cells[cells.length - 1].text += (gap > 2 ? " " : "") + p.s;
        prev = p;
      });
      return cells.map(c => c.text.trim()).filter(Boolean);
    })
    .filter(c => c.length);
}

// پیدا کردن ستون کد دانش‌آموزی و ردیف‌های دانش‌آموزان
function extractRows(lines) {
  const counts = {};
  lines.forEach(cells => cells.forEach((c, i) => {
    if (isCode(c)) counts[i] = (counts[i] || 0) + 1;
  }));
  const best = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  if (best === undefined) return { rows: [], codeIdx: -1 };
  const codeIdx = Number(best);
  const rows = lines.filter(c => c.length >= 3 && isCode(c[codeIdx]));
  return { rows, codeIdx };
}

// مقدار بعد از یک برچسب (مثلاً «مدرسه:») را پیدا می‌کند
function labelValue(lines, labels) {
  for (const cells of lines) {
    for (let i = 0; i < cells.length; i++) {
      const c = normFa(cells[i]);
      const hit = labels.find(l => c.includes(l));
      if (!hit) continue;
      const after = c.slice(c.indexOf(hit) + hit.length).replace(/^[\s:：]+/, "").trim();
      if (after) return after;
      if (cells[i + 1]) return cells[i + 1].trim();
    }
  }
  return "";
}

// تشخیص نام مدرسه و کلاس از سربرگ
function readMeta(lines) {
  const text = lines.map(c => normFa(c.join(" "))).join("\n");
  const m = text.match(/(هفتم|هشتم|نهم|دهم|یازدهم|دوازدهم)\s*[۰-۹0-9]+\s*\/\s*[۰-۹0-9]+/);
  const className = m ? m[0].replace(/\s+/g, " ") : labelValue(lines, ["کلاس"]);
  const school = labelValue(lines, ["نام مدرسه", "مدرسه", "دبیرستان", "آموزشگاه"]);
  return { school, className };
}

function renderMapping() {
  const { rows, map, colCount } = pendingImport;
  const opts = [
    ["ignore", "نادیده"], ["name", "نام و نام خانوادگی"], ["father", "نام پدر"],
    ["code", "کد دانش‌آموزی"], ["national", "کد ملی"],
  ];
  $("mapRow").innerHTML = Array.from({ length: colCount }, (_, c) => `
    <label class="map">ستون ${toFa(c + 1)}
      <small>(${esc(rows[0][c])})</small>
      <select onchange="setMap(${c}, this.value)">
        ${opts.map(([v, t]) => `<option value="${v}" ${map[c] === v ? "selected" : ""}>${t}</option>`).join("")}
      </select>
    </label>`).join("");
}

function setMap(c, v) {
  pendingImport.map[c] = v;
  renderPreview();
}

// تبدیل سطرهای PDF به رکورد دانش‌آموز بر اساس نگاشت ستون‌ها
function buildRecords() {
  if (!pendingImport) return [];
  const { rows, map } = pendingImport;
  const pick = (cells, t) => {
    const i = map.indexOf(t);
    return i >= 0 ? (cells[i] || "") : "";
  };
  return rows
    .map(cells => {
      const code = toEn(pick(cells, "code")).replace(/\D/g, "");
      const codeOk = /^\d{6,10}$/.test(code) ? code : "";
      let nat = toEn(pick(cells, "national")).replace(/\D/g, "");
      if (!isValidNationalId(nat)) nat = "";
      if (!nat && isValidNationalId(codeOk)) nat = codeOk;
      return {
        name: pick(cells, "name").trim(),
        fatherName: pick(cells, "father").trim(),
        code: codeOk,
        nationalId: nat,
      };
    })
    .filter(r => r.name);
}

function renderPreview() {
  if (!pendingImport) return;
  const recs = buildRecords();
  const sc = data.schools.find(s => s.name === val("impSchool"));
  const existing = new Set(
    sc ? data.students.filter(s => s.schoolId === sc.id).map(s => s.code).filter(Boolean) : []
  );
  let dup = 0;
  const rows = recs.map((r, i) => {
    const isDup = r.code && existing.has(r.code);
    if (isDup) dup++;
    return [i + 1, r.name, r.fatherName, r.code, r.nationalId,
      isDup ? "تکراری (وارد نمی‌شود)" : "جدید"];
  });
  $("previewWrap").innerHTML =
    `<p class="hint">${toFa(recs.length)} دانش‌آموز شناسایی شد؛ ${toFa(dup)} مورد کد تکراری در این مدرسه دارد.</p>` +
    htmlTable(["ردیف", "نام و نام خانوادگی", "نام پدر", "کد دانش‌آموزی", "کد ملی", "وضعیت"], rows);
}

async function onPdfChosen() {
  const file = $("pdfFile").files[0];
  if (!file) return;
  try {
    const lines = await readPdf(file);
    const { rows: raw, codeIdx } = extractRows(lines);
    if (!raw.length) {
      alert("ردیف دانش‌آموزی در این فایل پیدا نشد. فایل را بررسی کنید.");
      return;
    }
    const colCount = Math.max(...raw.map(r => r.length));
    const rows = raw.map(r => Array.from({ length: colCount }, (_, i) => r[i] || ""));

    const map = Array(colCount).fill("ignore");
    map[codeIdx] = "code";
    if (codeIdx + 1 < colCount) map[codeIdx + 1] = "name";
    if (codeIdx + 2 < colCount) map[codeIdx + 2] = "father";

    const meta = readMeta(lines);
    pendingImport = { rows, map, colCount };

    $("impSchool").value = meta.school || (currentSchool() ? currentSchool().name : "");
    $("impClass").value = meta.className || data.currentClass || "";
    $("importBox").classList.remove("hidden");
    renderMapping();
    renderPreview();
  } catch (e) {
    console.error(e);
    alert("خواندن فایل PDF ناموفق بود: " + e.message);
  }
}

function importPending() {
  if (!pendingImport) return;
  const schoolName_ = val("impSchool");
  const cls = val("impClass");
  if (!schoolName_) return alert("نام مدرسه را وارد کنید.");
  if (!cls) return alert("نام کلاس را وارد کنید.");

  let school = data.schools.find(s => s.name === schoolName_);
  if (!school) {
    school = { id: uid(), name: schoolName_ };
    data.schools.push(school);
  }

  const codes = new Set(
    data.students.filter(s => s.schoolId === school.id).map(s => s.code).filter(Boolean)
  );
  let added = 0, skipped = 0;
  buildRecords().forEach(r => {
    if (r.code && codes.has(r.code)) { skipped++; return; }
    if (r.code) codes.add(r.code);
    data.students.push({ id: uid(), schoolId: school.id, className: cls, ...r });
    added++;
  });

  data.currentSchoolId = school.id;
  data.currentClass = cls;
  pendingImport = null;
  $("pdfFile").value = "";
  $("importBox").classList.add("hidden");
  commit();
  alert(`${toFa(added)} دانش‌آموز اضافه شد. ${toFa(skipped)} مورد تکراری نادیده گرفته شد.`);
}

/* =========================================================
   حضور و غیاب، نمرات، امتیازات
   ========================================================= */
function selectedIds(containerId) {
  return [...document.querySelectorAll(`#${containerId} input[type=checkbox]:checked`)].map(i => i.value);
}
function clearChecks(containerId) {
  document.querySelectorAll(`#${containerId} input[type=checkbox]`).forEach(b => (b.checked = false));
}
function toggleAll(containerId) {
  const boxes = [...document.querySelectorAll(`#${containerId} input[type=checkbox]`)];
  const on = boxes.some(b => !b.checked);
  boxes.forEach(b => (b.checked = on));
}

function renderChecks(containerId) {
  const box = $(containerId);
  const list = classStudents();
  const key = list.map(s => s.id).join(",");
  if (box.dataset.key === key) return; // تا وقتی لیست عوض نشده، انتخاب‌ها حفظ می‌شوند
  box.dataset.key = key;
  box.innerHTML = list.length
    ? `<button type="button" class="small" onclick="toggleAll('${containerId}')">انتخاب / لغو همه</button>` +
      list.map(s => `<label class="chk"><input type="checkbox" value="${s.id}"> ${esc(s.name)}</label>`).join("")
    : `<span class="hint">دانش‌آموزی در این کلاس نیست.</span>`;
}

function addAttendance() {
  const ids = selectedIds("attChecks");
  if (!ids.length) return alert("حداقل یک دانش‌آموز را انتخاب کنید.");
  const date = dateFrom("attDate");
  if (!date) return;
  const status = $("attStatus").value;
  ids.forEach(id => {
    data.attendance = data.attendance.filter(r => !(r.studentId === id && r.date === date));
    data.attendance.push({ id: uid(), date, studentId: id, status });
  });
  clearChecks("attChecks");
  commit();
}

function addGrade() {
  const sid = $("gradeStudent").value;
  const subject = val("gSubject");
  const score = num($("gScore").value);
  if (!sid) return alert("دانش‌آموز را انتخاب کنید.");
  if (!subject) return alert("نام درس را وارد کنید.");
  if (isNaN(score) || score < 0 || score > 20) return alert("نمره باید بین ۰ تا ۲۰ باشد.");
  const date = dateFrom("gradeDate");
  if (!date) return;
  data.grades.push({ id: uid(), date, studentId: sid, subject, score });
  $("gScore").value = "";
  commit();
}

function addBehavior() {
  const ids = selectedIds("beChecks");
  if (!ids.length) return alert("حداقل یک دانش‌آموز را انتخاب کنید.");
  const type = $("beType").value;
  let value = num($("beValue").value);
  if (isNaN(value)) value = type === "pos" ? data.settings.posValue : data.settings.negValue;
  if (value < 0) return alert("مقدار امتیاز نمی‌تواند منفی باشد.");
  const date = dateFrom("beDate");
  if (!date) return;
  const reason = val("beReason");
  ids.forEach(id => data.behavior.push({ id: uid(), date, studentId: id, type, reason, value }));
  $("beValue").value = "";
  $("beReason").value = "";
  clearChecks("beChecks");
  commit();
}

function renderChips() {
  const type = $("beType").value;
  const list = data.settings.reasons[type] || [];
  $("chips").innerHTML = list
    .map((r, i) => `<button type="button" class="chip ${type}" onclick="pickReason('${type}', ${i})">${esc(r.text)}</button>`)
    .join("");
}

function pickReason(type, i) {
  const r = data.settings.reasons[type][i];
  $("beType").value = type;
  $("beReason").value = r.text;
  $("beValue").value = r.value ?? (type === "pos" ? data.settings.posValue : data.settings.negValue);
  renderChips();
}

/* ---------- تنظیمات ---------- */
function fillSettings() {
  const s = data.settings;
  $("setPos").value = s.posValue;
  $("setNeg").value = s.negValue;
  $("setPosReasons").value = s.reasons.pos.map(fmtReason).join("\n");
  $("setNegReasons").value = s.reasons.neg.map(fmtReason).join("\n");
}

function parseReasons(text) {
  return text.split("\n")
    .map(l => l.trim())
    .filter(Boolean)
    .map(line => {
      const i = line.lastIndexOf("|");
      if (i < 0) return { text: line, value: null };
      const v = num(line.slice(i + 1));
      return { text: line.slice(0, i).trim(), value: isNaN(v) ? null : v };
    })
    .filter(r => r.text);
}

function saveSettings() {
  const pos = num($("setPos").value);
  const neg = num($("setNeg").value);
  if (isNaN(pos) || isNaN(neg) || pos < 0 || neg < 0) {
    return alert("مقادیر پیش‌فرض باید عدد غیرمنفی باشند.");
  }
  data.settings.posValue = pos;
  data.settings.negValue = neg;
  data.settings.reasons.pos = parseReasons($("setPosReasons").value);
  data.settings.reasons.neg = parseReasons($("setNegReasons").value);
  commit();
  alert("تنظیمات ذخیره شد. این تغییرات برای ثبت‌های جدید اعمال می‌شود.");
}

/* =========================================================
   محاسبات: کارنامه و پرونده
   ========================================================= */
const SUMMARY_HEADERS_ = SUMMARY_HEADERS;

// جمع امتیاز = مجموع امتیازهای مثبت − مجموع امتیازهای منفی
function statsFor(sid) {
  const att = data.attendance.filter(r => r.studentId === sid);
  const cnt = st => att.filter(r => r.status === st).length;
  const gr = data.grades.filter(g => g.studentId === sid);
  const beh = data.behavior.filter(b => b.studentId === sid);
  const pos = beh.filter(b => b.type === "pos");
  const neg = beh.filter(b => b.type === "neg");
  const sumv = arr => arr.reduce((t, b) => t + (Number(b.value) || 0), 0);
  return {
    present: cnt("حاضر"),
    absent: cnt("غایب"),
    late: cnt("تأخیر"),
    avg: gr.length ? fmt(avg(gr.map(g => g.score))) : "—",
    posCount: pos.length,
    negCount: neg.length,
    total: fmt(sumv(pos) - sumv(neg)),
  };
}

function summaryRows() {
  return classStudents().map((s, i) => {
    const st = statsFor(s.id);
    return [i + 1, s.className, s.name, s.fatherName, s.code, s.nationalId,
      st.present, st.absent, st.late, st.avg, st.posCount, st.negCount, st.total];
  });
}

function profileData(s) {
  const st = statsFor(s.id);
  const info = [
    ["نام و نام خانوادگی", s.name],
    ["نام پدر", s.fatherName],
    ["کلاس", s.className],
    ["مدرسه", schoolName(s.schoolId)],
    ["کد دانش‌آموزی", s.code],
    ["کد ملی", s.nationalId],
  ];
  const cards = [
    ["حاضر", st.present], ["غایب", st.absent], ["تأخیر", st.late],
    ["میانگین نمرات", st.avg], ["تعداد مثبت", st.posCount],
    ["تعداد منفی", st.negCount], ["جمع امتیاز", st.total],
  ];
  const gr = data.grades.filter(g => g.studentId === s.id).sort(byDate);
  const subjMap = {};
  gr.forEach(g => {
    if (!subjMap[g.subject]) subjMap[g.subject] = [];
    subjMap[g.subject].push(g.score);
  });
  const subjects = Object.keys(subjMap).map(k => [k, fmt(avg(subjMap[k])), subjMap[k].length]);
  const grades = gr.map(g => [isoToJ(g.date), g.subject, g.score]);
  const attendance = data.attendance
    .filter(r => r.studentId === s.id).sort(byDate)
    .map(r => [isoToJ(r.date), r.status]);
  const behavior = data.behavior
    .filter(b => b.studentId === s.id).sort(byDate)
    .map(b => [isoToJ(b.date), typeLabel(b.type), b.value, b.reason || "—"]);
  return { info, cards, subjects, grades, attendance, behavior };
}

function profileHtml(s) {
  const p = profileData(s);
  const cards = p.cards
    .map(([k, v]) => `<div class="card"><span>${esc(k)}</span><b>${cell(v)}</b></div>`)
    .join("");
  return `
    <div class="profile-head"><h3>${esc(s.name)}</h3></div>
    <div class="cards">${cards}</div>
    <h4>مشخصات</h4>
    ${htmlTable(["مشخصات", "مقدار"], p.info)}
    <h4>میانگین دروس</h4>
    ${htmlTable(["درس", "میانگین", "تعداد نمره"], p.subjects)}
    <h4>نمرات</h4>
    ${htmlTable(["تاریخ", "درس", "نمره"], p.grades)}
    <h4>حضور و غیاب</h4>
    ${htmlTable(["تاریخ", "وضعیت"], p.attendance)}
    <h4>امتیازات مثبت و منفی</h4>
    ${htmlTable(["تاریخ", "نوع", "مقدار", "موضوع"], p.behavior)}`;
}

/* =========================================================
   رندر صفحه
   ========================================================= */
function renderSchools() {
  const sel = $("schoolSelect");
  sel.innerHTML = data.schools.length
    ? data.schools.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("")
    : `<option value="">— مدرسه‌ای ثبت نشده —</option>`;
  sel.value = data.currentSchoolId;
}

function renderClasses() {
  const names = classNames();
  if (data.currentClass && !names.includes(data.currentClass)) data.currentClass = "";
  $("classSelect").innerHTML =
    `<option value="">همه‌ی کلاس‌ها</option>` +
    names.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  $("classSelect").value = data.currentClass;
}

function renderStudentList() {
  const rows = classStudents().map((s, i) => [
    i + 1, s.className, s.name, s.fatherName, s.code, s.nationalId,
    { html: `<button class="danger small" onclick="deleteStudent('${s.id}')">حذف</button>` },
  ]);
  $("studentList").innerHTML = htmlTable(
    ["ردیف", "کلاس", "نام و نام خانوادگی", "نام پدر", "کد دانش‌آموزی", "کد ملی", ""], rows
  );
}

function renderSelects() {
  const items = classStudents().map(s => [s.id, s.name]);
  fillSelect("gradeStudent", items, "— دانش‌آموزی نیست —");
  fillSelect("profStudent", items, "— دانش‌آموزی نیست —");
}

function renderAttendance() {
  const rows = recordsIn(data.attendance, classIds()).map(r =>
    [isoToJ(r.date), nameOf(r.studentId), r.status, delBtn("attendance", r.id)]);
  $("attTable").innerHTML = htmlTable(["تاریخ", "دانش‌آموز", "وضعیت", ""], rows);
}

function renderGrades() {
  const rows = recordsIn(data.grades, classIds()).map(g =>
    [isoToJ(g.date), nameOf(g.studentId), g.subject, g.score, delBtn("grades", g.id)]);
  $("gradeTable").innerHTML = htmlTable(["تاریخ", "دانش‌آموز", "درس", "نمره", ""], rows);
}

function renderBehavior() {
  const rows = recordsIn(data.behavior, classIds()).map(b => [
    isoToJ(b.date), nameOf(b.studentId),
    { html: `<span class="${b.type}">${typeLabel(b.type)}</span>` },
    b.value, b.reason || "—", delBtn("behavior", b.id),
  ]);
  $("behTable").innerHTML = htmlTable(["تاریخ", "دانش‌آموز", "نوع", "مقدار", "موضوع", ""], rows);
}

function renderSummary() {
  $("summaryWrap").innerHTML = htmlTable(SUMMARY_HEADERS, summaryRows());
}

function renderProfile() {
  const s = studentById(val("profStudent"));
  $("profile").innerHTML = s
    ? profileHtml(s)
    : `<p class="hint">دانش‌آموزی انتخاب نشده است.</p>`;
}

function render() {
  renderSchools();
  renderClasses();
  renderStudentList();
  renderChecks("attChecks");
  renderChecks("beChecks");
  renderSelects();
  renderAttendance();
  renderGrades();
  renderBehavior();
  renderChips();
  renderSummary();
  renderProfile();
}

/* =========================================================
   خروجی Excel و PDF
   ========================================================= */
function xlsxBook(sheets) {
  const wb = XLSX.utils.book_new();
  sheets.forEach(sh => {
    const ws = XLSX.utils.aoa_to_sheet(sh.rows);
    XLSX.utils.book_append_sheet(wb, ws, sh.name.replace(/[\\/?*\[\]:]/g, " ").slice(0, 31));
  });
  wb.Workbook = { Views: [{ RTL: true }] };
  return wb;
}

function exportExcel() {
  const sc = currentSchool();
  if (!sc) return alert("مدرسه‌ای انتخاب نشده است.");
  const ids = classIds();
  const wb = xlsxBook([
    { name: "کارنامه", rows: [SUMMARY_HEADERS, ...summaryRows()] },
    {
      name: "نمرات",
      rows: [["تاریخ", "دانش‌آموز", "درس", "نمره"],
        ...recordsIn(data.grades, ids).map(g => [isoToJ(g.date), nameOf(g.studentId), g.subject, g.score])],
    },
    {
      name: "حضور و غیاب",
      rows: [["تاریخ", "دانش‌آموز", "وضعیت"],
        ...recordsIn(data.attendance, ids).map(r => [isoToJ(r.date), nameOf(r.studentId), r.status])],
    },
    {
      name: "امتیازات",
      rows: [["تاریخ", "دانش‌آموز", "نوع", "مقدار", "موضوع"],
        ...recordsIn(data.behavior, ids).map(b =>
          [isoToJ(b.date), nameOf(b.studentId), typeLabel(b.type), b.value, b.reason || "—"])],
    },
  ]);
  XLSX.writeFile(wb, `کارنامه-${safeName(sc.name)}-${safeName(data.currentClass || "همه")}.xlsx`);
}

function openPrint(title, body, orientation) {
  const w = window.open("", "_blank");
  if (!w) return alert("پنجره‌ی چاپ باز نشد. لطفاً پاپ‌آپ را برای این سایت مجاز کنید.");
  w.document.write(`<!DOCTYPE html><html lang="fa" dir="rtl"><head><meta charset="UTF-8"><title>${esc(title)}</title>
<style>
  @page { size: A4 ${orientation}; margin: 12mm; }
  body { font-family: Tahoma, Vazirmatn, Arial, sans-serif; font-size: 12px; color: #000; }
  h2 { font-size: 16px; margin: 0 0 6px; }
  h4 { font-size: 13px; margin: 14px 0 4px; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
  th, td { border: 1px solid #555; padding: 4px; text-align: center; }
  th { background: #eee; }
  .cards { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
  .card { border: 1px solid #999; padding: 6px 10px; text-align: center; min-width: 110px; }
  .card span { display: block; font-size: 11px; }
</style></head><body>${body}</body></html>`);
  w.document.close();
  setTimeout(() => w.print(), 400);
}

function exportPdf() {
  const sc = currentSchool();
  if (!sc) return alert("مدرسه‌ای انتخاب نشده است.");
  openPrint(
    `کارنامه ${sc.name}`,
    `<h2>کارنامه‌ی ${esc(sc.name)} — کلاس ${esc(data.currentClass || "همه")}</h2>
     <p>تاریخ گزارش: ${isoToJ(todayIso())}</p>
     ${htmlTable(SUMMARY_HEADERS, summaryRows())}`,
    "landscape"
  );
}

function exportProfilePdf() {
  const s = studentById(val("profStudent"));
  if (!s) return alert("دانش‌آموزی انتخاب نشده است.");
  openPrint(`پرونده ${s.name}`, profileHtml(s), "portrait");
}

function exportProfileExcel() {
  const s = studentById(val("profStudent"));
  if (!s) return alert("دانش‌آموزی انتخاب نشده است.");
  const p = profileData(s);
  const wb = xlsxBook([
    { name: "مشخصات", rows: [["مشخصات", "مقدار"], ...p.info] },
    { name: "خلاصه", rows: [["شاخص", "مقدار"], ...p.cards] },
    { name: "میانگین دروس", rows: [["درس", "میانگین", "تعداد نمره"], ...p.subjects] },
    { name: "نمرات", rows: [["تاریخ", "درس", "نمره"], ...p.grades] },
    { name: "حضور و غیاب", rows: [["تاریخ", "وضعیت"], ...p.attendance] },
    { name: "امتیازات", rows: [["تاریخ", "نوع", "مقدار", "موضوع"], ...p.behavior] },
  ]);
  XLSX.writeFile(wb, `پرونده-${safeName(s.name)}.xlsx`);
}

/* =========================================================
   پشتیبان JSON
   ========================================================= */
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function exportData() {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  download(blob, `backup-${todayIso()}.json`);
}

function restoreData() {
  const f = $("restoreFile").files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    let parsed;
    try {
      parsed = JSON.parse(reader.result);
      if (!Array.isArray(parsed.schools) || !Array.isArray(parsed.students)) throw new Error("bad");
    } catch {
      alert("فایل پشتیبان معتبر نیست.");
      return;
    }
    if (!confirm("اطلاعات فعلی با محتوای فایل جایگزین می‌شود. ادامه می‌دهید؟")) return;
    data = normalize(parsed);
    $("restoreFile").value = "";
    commit();
  };
  reader.readAsText(f);
}

/* =========================================================
   شروع برنامه
   ========================================================= */
data = load();
if (!currentSchool() && data.schools.length) data.currentSchoolId = data.schools[0].id;
fillSettings();
render();