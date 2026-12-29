// 데이터 저장소
// - 데모 모드: 이 브라우저 localStorage 에 저장 (설정 파일에 Supabase 값이 없을 때)
// - 실제 모드: Supabase 의 items 테이블 하나에 컬렉션별로 저장, 권한은 DB(RLS)가 판단
(function () {
  const C = window.HAKSA_CONFIG || {};
  const COLS = ['teams', 'staff', 'students', 'classes', 'attendance', 'notes', 'meetings', 'tasks', 'exams', 'leads', 'logs', 'settings', 'branchClasses', 'files', 'surveys'];
  const STUDENT_SCOPED = ['attendance', 'notes', 'meetings', 'tasks', 'surveys'];
  const LS_KEY = 'daegu-haksa-v3';  // 데모 데이터 구조가 바뀌면 숫자를 올림
  const LS_ME = 'daegu-haksa-me';
  // 주소에 ?demo 를 붙이면 실제 DB 대신 연습용 데모 모드 (교육·테스트용)
  const forceDemo = /[?&]demo\b/.test(location.search);
  const live = !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY) && !forceDemo;

  let sb = null;
  let me = null;
  const db = {};
  COLS.forEach(c => (db[c] = []));

  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const newToken = () => {
    const a = new Uint8Array(12);
    crypto.getRandomValues(a);
    return Array.from(a, b => (b % 36).toString(36)).join('') + Date.now().toString(36).slice(-4);
  };

  function saveLocal() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(db)); } catch (e) {}
  }
  function loadLocal() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return false;
      const o = JSON.parse(raw);
      COLS.forEach(c => (db[c] = o[c] || []));
      return true;
    } catch (e) { return false; }
  }

  // 권한 판단용 열 (DB 정책이 이 값으로 걸러냄)
  function derived(col, o) {
    if (col === 'students') return { student_id: o.id, mentor_id: o.mentorId || null, team_id: o.teamId || null };
    if (STUDENT_SCOPED.includes(col)) return { student_id: o.studentId || null, mentor_id: null, team_id: null };
    return { student_id: null, mentor_id: null, team_id: null };
  }

  const divisionOf = teamId => (db.teams.find(t => t.id === teamId) || {}).division || null;

  // 데모 모드에서도 실제 모드와 같은 범위만 보이게
  function canSeeStudent(s) {
    if (!me || !s) return false;
    if (me.role === 'admin') return true;
    if (s.mentorId === me.id) return true;
    if (me.role === 'head') { const d = divisionOf(me.teamId); return !!d && divisionOf(s.teamId) === d; }
    if (me.role === 'lead') return !!me.teamId && s.teamId === me.teamId;
    return false;
    return s.mentorId === me.id;
  }
  function visible(col) {
    const rows = db[col];
    if (live || !me) return rows;
    if (col === 'students') return rows.filter(canSeeStudent);
    if (STUDENT_SCOPED.includes(col)) {
      const ids = new Set(db.students.filter(canSeeStudent).map(s => s.id));
      return rows.filter(r => ids.has(r.studentId));
    }
    if (col === 'logs') return me.role === 'admin' ? rows : [];
    return rows;
  }

  async function loadLive() {
    COLS.forEach(c => (db[c] = []));
    const page = 1000;
    for (let from = 0; ; from += page) {
      const { data, error } = await sb.from('items').select('collection,id,data').range(from, from + page - 1);
      if (error) throw error;
      data.forEach(r => { if (db[r.collection]) db[r.collection].push({ ...r.data, id: r.id }); });
      if (data.length < page) break;
    }
  }

  function findMe(email) {
    return db.staff.find(s => (s.email || '').toLowerCase() === (email || '').toLowerCase() && s.active !== false) || null;
  }

  const Store = {
    live,
    forceDemo,
    config: C,
    uid,
    newToken,

    async init() {
      if (live) {
        sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
        const { data } = await sb.auth.getSession();
        if (data.session) {
          await loadLive();
          me = findMe(data.session.user.email);
          if (!me) return { ok: false, reason: 'not-staff' };
        }
        return { ok: true };
      }
      if (!loadLocal()) {
        window.HAKSA_SEED(db, { uid, newToken });
        saveLocal();
      }
      try {
        const id = localStorage.getItem(LS_ME);
        me = db.staff.find(s => s.id === id) || null;
      } catch (e) {}
      return { ok: true };
    },

    me: () => me,
    canSeeStudent,
    divisionOf,

    async login(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await loadLive();
      me = findMe(data.user.email);
      if (!me) { await sb.auth.signOut(); throw new Error('not-staff'); }
      return me;
    },
    loginDemo(id) {
      me = db.staff.find(s => s.id === id) || null;
      try { localStorage.setItem(LS_ME, id); } catch (e) {}
      return me;
    },
    async changePassword(pw) {
      if (!live) throw new Error('데모 모드에서는 비밀번호가 없어요.');
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) throw error;
    },
    async logout() {
      me = null;
      if (live) await sb.auth.signOut();
      try { localStorage.removeItem(LS_ME); } catch (e) {}
    },

    all: col => visible(col),
    get: (col, id) => db[col].find(r => r.id === id) || null,

    async put(col, obj) {
      if (!obj.id) obj.id = uid();
      obj.updatedAt = new Date().toISOString();
      if (col === 'students') {
        const m = db.staff.find(s => s.id === obj.mentorId);
        obj.teamId = m ? m.teamId || null : null;
      }
      if (live) {
        const row = { collection: col, id: obj.id, data: obj, ...derived(col, obj), updated_by: me ? me.id : null };
        // 수정 이력은 새로 쌓기만 하고, 원장·총괄만 읽을 수 있어서 upsert(읽기 검사 포함) 대신 insert
        const { error } = col === 'logs' ? await sb.from('items').insert(row) : await sb.from('items').upsert(row);
        if (error) throw error;
      }
      const i = db[col].findIndex(r => r.id === obj.id);
      if (i >= 0) db[col][i] = obj; else db[col].push(obj);
      if (!live) saveLocal();
      return obj;
    },

    async del(col, id) {
      if (live) {
        const { error } = await sb.from('items').delete().eq('collection', col).eq('id', id);
        if (error) throw error;
      }
      db[col] = db[col].filter(r => r.id !== id);
      if (!live) saveLocal();
    },

    // 수정 이력: 누가 언제 무엇을 바꿨는지
    async log(action, target, detail) {
      const row = { at: new Date().toISOString(), actorId: me ? me.id : null, actorName: me ? me.name : '', action, target, detail };
      try { await Store.put('logs', row); } catch (e) { console.warn('log 실패', e); }
    },

    // 회차별 녹화본만 저장 (멘토도 담당 학생 수업이면 가능 — DB 함수가 권한 확인)
    // 저장 직전의 녹화본 (화면을 열어 둔 사이 자동으로 들어온 것을 지우지 않도록)
    async latestRecordings(classId) {
      if (!live) return (db.classes.find(r => r.id === classId) || {}).recordings || {};
      const { data, error } = await sb.from('items').select('data').eq('collection', 'classes').eq('id', classId).single();
      if (error) throw error;
      return data.data.recordings || {};
    },
    async setRecordings(classId, rec) {
      const c = db.classes.find(r => r.id === classId);
      if (live) {
        const { error } = await sb.rpc('class_set_recordings', { p_class: classId, p_rec: rec });
        // DB 함수가 아직 설치 전이면(설치 스크립트 재실행 전) 예전 방식으로 저장 — 팀장 이상만 됨
        if (error && error.code === 'PGRST202' && c) return Store.put('classes', { ...c, recordings: rec });
        if (error) throw error;
      }
      if (c) { c.recordings = rec; c.updatedAt = new Date().toISOString(); }
      if (!live) saveLocal();
      return c;
    },

    // 실시간 수업 줌 링크만 저장 (권한은 녹화본과 같음). url이 비면 지움
    async setZoom(classId, zoom) {
      const c = db.classes.find(r => r.id === classId);
      const z = zoom && zoom.url ? { url: zoom.url, meetingId: zoom.meetingId || '', pw: zoom.pw || '' } : null;
      if (live) {
        const { error } = await sb.rpc('class_set_zoom', { p_class: classId, p_zoom: z || {} });
        if (error && error.code === 'PGRST202' && c) { const n = { ...c }; if (z) n.zoom = z; else delete n.zoom; return Store.put('classes', n); }
        if (error) throw error;
      }
      if (c) { if (z) c.zoom = z; else delete c.zoom; c.updatedAt = new Date().toISOString(); }
      if (!live) saveLocal();
      return c;
    },

    // 학생 자료실: 파일은 공개 버킷 student-files, 목록은 files 컬렉션 (직원만 올리기·지우기)
    async uploadFile(file) {
      if (!live) throw new Error('데모 모드에서는 파일을 올릴 수 없어요');
      const ext = (file.name.match(/\.([a-z0-9]{1,8})$/i) || [, 'bin'])[1].toLowerCase();
      const path = `h/${uid()}.${ext}`;
      const { error } = await sb.storage.from('student-files').upload(path, file, { contentType: file.type || undefined });
      if (error) throw error;
      const url = sb.storage.from('student-files').getPublicUrl(path).data.publicUrl;
      return Store.put('files', { name: file.name, size: file.size, path, url, createdAt: new Date().toISOString() });
    },
    async deleteFile(f) {
      if (live && f.path) { const { error } = await sb.storage.from('student-files').remove([f.path]); if (error) throw error; }
      return Store.del('files', f.id);
    },

    // 학생 전용 링크 화면 (로그인 없이 토큰으로)
    // pin: 휴대폰 뒷 4자리. 틀리거나 없으면 { pin: 'required' | 'wrong' | 'locked' } 만 돌아옴
    async studentView(token, pin) {
      if (live) {
        if (!sb) sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
        const { data, error } = await sb.rpc('student_view', { p_token: token, p_pin: pin || '' });
        if (error) throw error;
        return data;
      }
      if (!loadLocal()) { window.HAKSA_SEED(db, { uid, newToken }); saveLocal(); }
      const s = db.students.find(x => x.token === token);
      if (!s) return null;
      const want = s.pin || String(s.phone || '').replace(/\D/g, '').slice(-4);
      if (want.length === 4 && pin !== want) return { pin: pin ? 'wrong' : 'required' }; // 데모: 잠금은 생략
      const pick = ({ id, name, goal, intro, roadmap, certs, classIds, status, plans }) => ({ id, name, goal, intro, roadmap, certs, classIds, status, plans: plans || [] });
      return {
        student: pick(s),
        classes: db.classes.filter(c => (s.classIds || []).includes(c.id)),
        attendance: db.attendance.filter(a => a.studentId === s.id).map(({ classId, date, state }) => ({ classId, date, state })),
        tasks: db.tasks.filter(t => t.studentId === s.id && t.shared !== false),
        meetings: db.meetings.filter(m => m.studentId === s.id && !m.done).map(({ id, date, time, topic, request }) => ({ id, date, time, topic, request })),
        surveys: db.surveys.filter(v => v.studentId === s.id).map(({ classId, kind }) => ({ classId, kind })),
        exams: db.exams.filter(e => (e.studentIds || []).includes(s.id)).map(({ id, name, regStart, regEnd, examDate, examEnd, resultDate, memo }) => ({ id, name, regStart, regEnd, examDate, examEnd, resultDate, memo })),
        allExams: db.exams.map(({ id, name, regStart, regEnd, examDate, examEnd, resultDate, memo }) => ({ id, name, regStart, regEnd, examDate, examEnd, resultDate, memo })),
        files: db.files.map(({ id, name, size, url }) => ({ id, name, size, url }))
      };
    },
    async studentSetTask(token, taskId, done, pin) {
      if (live) {
        const { error } = await sb.rpc('student_set_task', { p_token: token, p_task: taskId, p_done: done, p_pin: pin || '' });
        if (error) throw error;
        return;
      }
      const s = db.students.find(x => x.token === token);
      const t = db.tasks.find(x => x.id === taskId && s && x.studentId === s.id);
      if (t) { t.done = done; saveLocal(); }
    },

    // 학생: 수업 만족도 설문 (중간 mid · 종강 final)
    async studentSurvey(token, classId, kind, score, comment, pin) {
      if (live) {
        const { error } = await sb.rpc('student_submit_survey', { p_token: token, p_class: classId, p_kind: kind, p_score: score, p_comment: comment || '', p_pin: pin || '' });
        if (error) throw error;
        return;
      }
      const s = db.students.find(x => x.token === token);
      if (!s || !(s.classIds || []).includes(classId)) throw new Error('invalid');
      const id = `${s.id}:${classId}:${kind}`;
      db.surveys = db.surveys.filter(v => v.id !== id).concat({ id, studentId: s.id, classId, kind, score, comment: comment || '', at: new Date().toISOString() });
      saveLocal();
    },
    // 학생: 면담 · 질문 신청 → 담당 멘토의 '오늘' 화면에 뜸
    async studentRequestMeeting(token, date, time, text, pin) {
      if (live) {
        const { error } = await sb.rpc('student_request_meeting', { p_token: token, p_date: date, p_time: time || '', p_text: text, p_pin: pin || '' });
        if (error) throw error;
        return;
      }
      const s = db.students.find(x => x.token === token);
      if (!s) throw new Error('invalid');
      db.meetings.push({ id: uid(), studentId: s.id, date, time: time || '', topic: '학생 신청: ' + text.slice(0, 40), done: false, request: { text, at: new Date().toISOString(), seen: false } });
      saveLocal();
    },

    // 공개 상담 신청 폼
    async submitLead(f) {
      if (live) {
        if (!sb) sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
        const { error } = await sb.rpc('submit_lead', { p_name: f.name, p_phone: f.phone, p_interest: f.interest, p_memo: f.memo });
        if (error) throw error;
        return;
      }
      if (!loadLocal()) { window.HAKSA_SEED(db, { uid, newToken }); }
      db.leads.push({ id: uid(), name: f.name, phone: f.phone, interest: f.interest, memo: f.memo, source: '온라인 신청', status: 'new', createdAt: new Date().toISOString() });
      saveLocal();
    },

    // 직원 로그인 계정 관리 (원장·총괄 전용, 서버 함수 staff-admin)
    async staffAccount(action, payload) {
      if (live) {
        const { data, error } = await sb.functions.invoke('staff-admin', { body: Object.assign({ action }, payload || {}) });
        if (error) {
          let msg = error.message, code = 'error';
          try { const j = await error.context.json(); msg = j.message || msg; code = j.error || code; } catch (e) {}
          if (/Failed to send|not found|404/i.test(msg)) { code = 'not-installed'; msg = '계정 관리 기능(staff-admin)이 Supabase에 아직 설치되지 않았어요.'; }
          const err = new Error(msg); err.code = code; throw err;
        }
        return data;
      }
      // 데모: 이 브라우저에만 저장되는 가짜 계정 목록
      const KEY = 'daegu-haksa-auth';
      let map;
      try { map = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) {}
      if (!map) {
        map = {};
        db.staff.slice(0, -1).forEach((s, i) => { map[s.email.toLowerCase()] = { lastSignIn: i % 3 ? new Date(Date.now() - i * 864e5).toISOString() : null }; });
      }
      const save = () => { try { localStorage.setItem(KEY, JSON.stringify(map)); } catch (e) {} };
      const email = ((payload && payload.email) || '').toLowerCase();
      const bad = msg => { const e = new Error(msg); e.code = 'bad'; throw e; };
      if (action === 'status') { save(); return { users: Object.keys(map).map(k => ({ email: k, lastSignIn: map[k].lastSignIn, confirmed: true })) }; }
      if (action === 'create') { if (map[email]) bad('이미 로그인 계정이 있어요'); map[email] = { lastSignIn: null }; }
      if (action === 'reset' && !map[email]) bad('로그인 계정이 없어요');
      if (action === 'delete') delete map[email];
      save();
      await Store.log('account', email, `[데모] 로그인 계정 ${({ create: '생성', reset: '비밀번호 재설정', delete: '삭제' })[action]}: ${email}`);
      return { ok: true };
    },

    exportAll() {
      const o = { exportedAt: new Date().toISOString(), academy: C.ACADEMY_NAME };
      COLS.forEach(c => (o[c] = visible(c)));
      return o;
    },
    async importAll(o) {
      for (const c of COLS) {
        if (!Array.isArray(o[c])) continue;
        for (const r of o[c]) await Store.put(c, r);
      }
    },
    resetDemo() {
      if (live) return;
      try { localStorage.removeItem(LS_KEY); localStorage.removeItem(LS_ME); } catch (e) {}
    }
  };

  window.Store = Store;
})();
