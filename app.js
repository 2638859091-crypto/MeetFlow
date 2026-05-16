/* ============= MeetFlow · 智能会议助手 · 应用逻辑 ============= */

// ============ 状态 ============
const State = {
  weekStart: null,
  meetings: [],           // 本周所有会议
  globalTodos: [],        // 全局待办（跨会议）
  teamSchedule: {},       // 团队成员忙时（用于 AI 推荐）
  currentMeeting: null,
  // 会议详情中使用
  docHTML: '',            // 左侧文档内容
  transcript: [],         // 右侧逐字稿 [{id, speaker, time, text, html, highlights}]
  recording: false,       // 是否在录制
  highlightCount: 0,      // 高亮计数
  // 向导数据
  wizardConclusions: [],  // 议程结论
  wizardTodos: [],        // 主持人可微调的待办
  wizardRecipients: { mode: 'group', selected: [] },
};

// ============ 团队预设 ============
const TEAM_MEMBERS = ['王华', '李婷', '张明', '陈飞', '赵雪', '刘洋', '周毅', '吴昊'];

// ============ 头像配色 ============
const AVATAR_COLORS = [
  '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4',
  '#FECA57', '#FF9FF3', '#54A0FF', '#5F27CD',
  '#01CDFE', '#FF7979', '#6C5CE7', '#FDA7DF',
];

function getAvatarColor(name) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function getInitial(name) { return name.charAt(0); }

// ============ 工具函数 ============
const Utils = {
  uid: () => '_' + Math.random().toString(36).slice(2, 10),
  pad: (n) => String(n).padStart(2, '0'),

  fmtDate: (d) => `${d.getFullYear()}年${Utils.pad(d.getMonth() + 1)}月${Utils.pad(d.getDate())}日`,
  fmtDateShort: (d) => `${Utils.pad(d.getMonth() + 1)}/${Utils.pad(d.getDate())}`,

  fmtTime: () => {
    const d = new Date();
    return `${Utils.pad(d.getHours())}:${Utils.pad(d.getMinutes())}`;
  },

  getMonday(date) {
    const d = new Date(date);
    const day = d.getDay() || 7;
    if (day !== 1) d.setDate(d.getDate() - (day - 1));
    d.setHours(0, 0, 0, 0);
    return d;
  },

  addDays(d, n) {
    const r = new Date(d);
    r.setDate(r.getDate() + n);
    return r;
  },

  isSameDate(a, b) {
    return a.getFullYear() === b.getFullYear() &&
           a.getMonth() === b.getMonth() &&
           a.getDate() === b.getDate();
  },

  // 时间字符串 (HH:MM) 转为分钟
  toMin(t) { const [h, m] = t.split(':').map(Number); return h * 60 + m; },
  fromMin(min) { return `${Utils.pad(Math.floor(min / 60))}:${Utils.pad(min % 60)}`; },

  // 会议起始 / 结束的 Date 对象
  meetingDateTime(m, which) {
    const d = new Date(m.date);
    const t = which === 'end' ? m.endTime : m.startTime;
    const [h, min] = t.split(':').map(Number);
    d.setHours(h, min, 0, 0);
    return d;
  },
  // 会议状态：ended / live / upcoming
  getMeetingStatus(m) {
    const now = new Date();
    const start = Utils.meetingDateTime(m, 'start');
    const end = Utils.meetingDateTime(m, 'end');
    if (now >= end) return 'ended';
    if (now >= start) return 'live';
    return 'upcoming';
  },

  highlight(text) {
    const safe = text.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
    return safe
      .replace(/@([^\s,，。.@#]+)/g, '<span class="mention">@$1</span>')
      .replace(/#([^\s,，。.@#]+)/g, '<span class="tag">#$1</span>');
  },

  extractAssignee(text) {
    const m = text.match(/@([^\s,，。.@#]+)/);
    return m ? m[1] : null;
  },

  toTodoText(noteText) {
    let t = noteText.trim();
    t = t.replace(/#[^\s,，。.@#]+/g, '').trim();
    if (t.length > 60) t = t.slice(0, 58) + '...';
    return t;
  },

  toast(msg, icon = 'ri-check-line') {
    const t = document.getElementById('toast');
    t.innerHTML = `<i class="${icon}"></i> ${msg}`;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 2400);
  },

  renderAvatarSmall(name) {
    return `<div class="avatar-sm" style="background:${getAvatarColor(name)}" title="${name}">${getInitial(name)}</div>`;
  },

  renderAvatarMini(name) {
    return `<div class="mc-av" style="background:${getAvatarColor(name)}" title="${name}">${getInitial(name)}</div>`;
  }
};

// ============ 数据种子 ============
const Seed = {
  // 在当前周内填充多个会议（混合已结束 / 即将开始 / 未来）
  buildMeetings() {
    const ws = State.weekStart;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const tomorrow = Utils.addDays(today, 1);
    return [
      {
        id: 'm-weekly',
        title: '产品研发周会',
        date: Utils.addDays(ws, 0),       // 周一
        startTime: '10:00',
        endTime: '11:00',
        tag: '周期会议',
        location: '会议室 A301',
        participants: ['王华', '李婷', '张明', '陈飞'],
        recurring: true,
        recurringLabel: '每周一 · 第 19 期',
        sourceDocTitle: '产品研发周会 · 第 18 期纪要',
        previousTodos: [
          { text: '完成 V2.3 灰度发布上线评估', owner: '王华', status: 'overdue' },
          { text: '客户调研问卷数据清洗与分析', owner: '李婷', status: 'doing' },
          { text: '搭建 AI 待办自动化原型 demo', owner: '张明', status: 'done' },
        ],
        aiTopics: [
          'V2.3 上线复盘与下一阶段目标对齐',
          '客户调研结果同步：核心痛点 Top 3',
          'AI 待办提取功能的灰度策略',
          '本周资源协调与跨团队依赖',
        ],
        conclusions: [
          'V2.3 灰度于上周四完成全量，关键指标 P95 延时下降 18%；F6 下阶段进入需求设计阶段。',
          '客户痛点 Top 3 为：价格透明、交付时效、售后响应；运营下周输出针对性 SOP。',
          'AI 待办提取采用 5% 进度条同步询问，下周三进入外部试点。',
          '跨团队依赖：算法侧需 1位 HC 接入插件训练，本周五前拉对齐。',
        ],
      },
      {
        id: 'm-vibe',
        title: '美团产品 Vibe Coding 讨论',
        date: Utils.addDays(ws, 2),       // 周三
        startTime: '14:00',
        endTime: '15:30',
        tag: '产品 · 技术评审',
        location: '线上腾讯会议',
        participants: ['王华', '李婷', '张明', '陈飞', '赵雪', '刘洋'],
        recurring: false,
        linkedMeetings: [
          {
            id: 'lm-1',
            title: 'AI 工具链选型预研',
            date: '上周四',
            conclusion: '初步对比 Cursor / Qoder / Copilot，倾向选择支持团队协作的方案，本周完成 POC。',
          },
        ],
        uploadedContent: null,
        aiTopics: [
          '试点范围与选型组合',
          '资源与账号准备',
          '价值评估与指标体系',
          '交互设计与提示词规范',
          '需求调研反馈汇总',
        ],
        conclusions: [
          '服务端团队先试点 2 周，选型 VSCode + Cursor 组合，预期提升代码生成效率 30%。',
          '试点资源由王华本周五前准备完成；M3 Pro 机型可跡 5 名同学同时使用。',
          '价值评估报告下周三前交付初稿，跟踪代码接受率 / Bug 数 / 节约工时。',
          '交互设计规范本周五前交付，包含提示词面板与快捷键统一。',
          '18 位研发同学调研反馈下周二会上同步汇总。',
        ],
      },
      {
        id: 'm-demo',
        title: '客户演示与反馈收集',
        date: tomorrow,                   // 动态：明天
        startTime: '15:00',
        endTime: '16:00',
        tag: '客户沟通',
        location: '线上腾讯会议',
        participants: ['张明', '李婷', '王华'],
        recurring: false,
      },
      {
        id: 'm-tech',
        title: '架构评审：AI 服务网关',
        date: today,                      // 动态：今天
        startTime: '23:00',
        endTime: '23:50',
        tag: '技术评审',
        location: '会议室 B202',
        participants: ['陈飞', '赵雪', '刘洋'],
        recurring: false,
      },
    ];
  },

  // 全局待办（含截止日期，会被映射到日历列）
  buildTodos() {
    const ws = State.weekStart;
    return [
      { id: 't-w-1', text: '完成 V2.3 灰度发布上线评估', assignee: '王华', deadline: Utils.addDays(ws, 1), sourceMeetingId: 'm-weekly', priority: 'high', status: 'doing', done: false },
      { id: 't-w-2', text: '客户调研问卷数据清洗与分析', assignee: '李婷', deadline: Utils.addDays(ws, 2), sourceMeetingId: 'm-weekly', priority: 'mid', status: 'doing', done: false },
      { id: 't-v-1', text: '产出 Vibe Coding 工具能力对比矩阵', assignee: '张明', deadline: Utils.addDays(ws, 3), sourceMeetingId: 'm-vibe', priority: 'mid', status: 'todo', done: false },
      { id: 't-v-2', text: '梳理外卖业务接入路径试点方案', assignee: '陈飞', deadline: Utils.addDays(ws, 4), sourceMeetingId: 'm-vibe', priority: 'high', status: 'todo', done: false },
      { id: 't-d-1', text: '客户演示物料准备与 demo 调试', assignee: '李婷', deadline: Utils.addDays(ws, 4), sourceMeetingId: 'm-demo', priority: 'high', status: 'todo', done: false },
      { id: 't-t-1', text: '输出 AI 服务网关架构 RFC', assignee: '陈飞', deadline: Utils.addDays(ws, 1), sourceMeetingId: 'm-tech', priority: 'mid', status: 'todo', done: false },
    ];
  },

  // 团队成员忙时（每天的占用时段，单位：分钟）
  buildSchedule(meetings) {
    const map = {};
    TEAM_MEMBERS.forEach(p => map[p] = {});
    meetings.forEach(m => {
      const key = m.date.toDateString();
      m.participants.forEach(p => {
        if (!map[p]) map[p] = {};
        if (!map[p][key]) map[p][key] = [];
        map[p][key].push([Utils.toMin(m.startTime), Utils.toMin(m.endTime)]);
      });
    });
    // 模拟一些个人日程占用
    const ws = State.weekStart;
    const personal = [
      ['王华', 0, '09:00', '09:30'],
      ['李婷', 1, '14:00', '15:00'],
      ['张明', 2, '11:00', '12:00'],
      ['陈飞', 3, '10:00', '10:45'],
      ['赵雪', 0, '15:00', '16:00'],
      ['刘洋', 4, '11:30', '12:00'],
    ];
    personal.forEach(([p, di, s, e]) => {
      const k = Utils.addDays(ws, di).toDateString();
      if (!map[p][k]) map[p][k] = [];
      map[p][k].push([Utils.toMin(s), Utils.toMin(e)]);
    });
    return map;
  }
};

// ============ AI 排期推荐 ============
const SmartScheduler = {
  WORK_START: 9 * 60,    // 09:00
  WORK_END: 18 * 60,     // 18:00
  STEP: 15,              // 15 分钟为粒度

  // 找到所有参会人 都空闲 的最近 N 个时段
  recommend(participants, durationMin, limit = 4) {
    const results = [];
    const ws = State.weekStart;
    for (let di = 0; di < 7 && results.length < limit; di++) {
      const day = Utils.addDays(ws, di);
      const key = day.toDateString();
      // 跳过周末作为推荐
      if (day.getDay() === 0 || day.getDay() === 6) continue;

      for (let t = this.WORK_START; t + durationMin <= this.WORK_END; t += this.STEP) {
        const slot = [t, t + durationMin];
        const allFree = participants.every(p => {
          const busy = (State.teamSchedule[p] && State.teamSchedule[p][key]) || [];
          return busy.every(([bs, be]) => slot[1] <= bs || slot[0] >= be);
        });
        if (allFree) {
          results.push({ date: day, dayIdx: di, start: slot[0], end: slot[1] });
          if (results.length >= limit) break;
          // 同一天最多推 2 个，避免堆叠
          const sameDayCount = results.filter(r => r.dayIdx === di).length;
          if (sameDayCount >= 2) break;
        }
      }
    }
    return results;
  }
};

// ============ 状态 A：周日历 ============
const CalendarView = {
  WEEKDAYS: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],

  init() {
    State.weekStart = Utils.getMonday(new Date());
    this.refreshSeed();
    this.render();

    document.getElementById('prevWeek').addEventListener('click', () => {
      State.weekStart = Utils.addDays(State.weekStart, -7);
      this.refreshSeed();
      this.render();
    });
    document.getElementById('nextWeek').addEventListener('click', () => {
      State.weekStart = Utils.addDays(State.weekStart, 7);
      this.refreshSeed();
      this.render();
    });
    document.getElementById('todayBtn').addEventListener('click', () => {
      State.weekStart = Utils.getMonday(new Date());
      this.refreshSeed();
      this.render();
    });
    document.getElementById('newMeetingBtn').addEventListener('click', () => MeetingModal.open());
    const newTodoBtn = document.getElementById('newPersonalTodoBtn');
    if (newTodoBtn) newTodoBtn.addEventListener('click', () => PersonalTodoModal.open());
  },

  refreshSeed() {
    State.meetings = Seed.buildMeetings();
    State.globalTodos = Seed.buildTodos();
    State.teamSchedule = Seed.buildSchedule(State.meetings);
  },

  render() {
    const start = State.weekStart;
    const end = Utils.addDays(start, 6);
    document.getElementById('weekRange').textContent =
      `${Utils.fmtDate(start)} - ${Utils.fmtDate(end)}`;

    const grid = document.getElementById('calGrid');
    grid.innerHTML = '';
    const today = new Date();

    // 预计算所有会议状态，找出「下一个未结束」（live / upcoming 中时间最早）
    const meetingStatus = {};
    State.meetings.forEach(m => {
      meetingStatus[m.id] = Utils.getMeetingStatus(m);
    });
    const candidates = State.meetings
      .filter(m => meetingStatus[m.id] !== 'ended')
      .sort((a, b) => Utils.meetingDateTime(a, 'start') - Utils.meetingDateTime(b, 'start'));
    const nextMeetingId = candidates.length ? candidates[0].id : null;

    for (let i = 0; i < 7; i++) {
      const day = Utils.addDays(start, i);
      const isToday = Utils.isSameDate(day, today);
      const dayMeetings = State.meetings
        .filter(m => Utils.isSameDate(m.date, day))
        .sort((a, b) => Utils.toMin(a.startTime) - Utils.toMin(b.startTime));
      // 待办排序：未完成在前，已完成在后
      const dayTodos = State.globalTodos
        .filter(t => Utils.isSameDate(t.deadline, day))
        .sort((a, b) => (a.done === b.done ? 0 : a.done ? 1 : -1));
      const hasMeeting = dayMeetings.length > 0;

      const col = document.createElement('div');
      col.className = `cal-col${isToday ? ' is-today' : ''}${hasMeeting ? ' has-meeting' : ''}`;
      col.innerHTML = `
        <div class="cal-col-head">
          <div class="cal-day-name">
            ${this.WEEKDAYS[i]}${isToday ? '<span class="cal-today-tag">今天</span>' : ''}
          </div>
          <div class="cal-day-num">${day.getDate()}</div>
          <div class="cal-day-stats">
            <span class="stat-pill stat-meeting"><i class="ri-video-chat-line"></i> ${dayMeetings.length}</span>
            <span class="stat-pill stat-todo"><i class="ri-checkbox-line"></i> ${dayTodos.length}</span>
          </div>
        </div>
        <div class="cal-col-body">
          ${dayMeetings.map(m => this.renderCard(m, meetingStatus[m.id], m.id === nextMeetingId)).join('')}
          ${dayTodos.length > 0 ? `
            <div class="todo-chip-group">
              <div class="todo-chip-label"><i class="ri-flag-line"></i> 截止待办</div>
              ${dayTodos.map(t => this.renderTodoChip(t)).join('')}
            </div>
          ` : ''}
          ${(!hasMeeting && dayTodos.length === 0) ? `<div class="cal-empty"><span class="cal-empty-icon">·</span>无安排</div>` : ''}
        </div>
      `;
      grid.appendChild(col);
    }

    document.getElementById('weekCount').textContent = State.meetings.length;
    document.getElementById('weekTodoCount').textContent = State.globalTodos.length;

    // 绑定会议卡片点击
    grid.querySelectorAll('[data-meeting-id]').forEach(card => {
      card.addEventListener('click', () => {
        const id = card.getAttribute('data-meeting-id');
        const m = State.meetings.find(x => x.id === id);
        if (m) DetailView.enter(m);
      });
    });
    // 绑定待办小卡点击 → 跳转源会议（个人待办则只提示）
    grid.querySelectorAll('[data-todo-id]').forEach(chip => {
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = chip.getAttribute('data-todo-id');
        const todo = State.globalTodos.find(x => x.id === id);
        if (!todo) return;
        if (todo.sourceMeetingId === 'self') {
          PersonalTodoModal.openEdit(todo);
          return;
        }
        const m = State.meetings.find(x => x.id === todo.sourceMeetingId);
        if (m) {
          Utils.toast(`跳转到来源会议：${m.title}`, 'ri-arrow-right-circle-line');
          setTimeout(() => DetailView.enter(m), 400);
        } else {
          Utils.toast('源会议不在本周日历中', 'ri-information-line');
        }
      });
    });
  },

  renderCard(m, status, isNext) {
    const maxShow = 3;
    const avatars = m.participants.slice(0, maxShow).map(p => Utils.renderAvatarMini(p)).join('');
    const extra = m.participants.length > maxShow
      ? `<div class="mc-av" style="background:var(--text-4);font-size:0.5rem">+${m.participants.length - maxShow}</div>`
      : '';
    const recurringTag = m.recurring ? `<span class="mc-recurring"><i class="ri-repeat-line"></i> 周期</span>` : '';
    let statusCls = '';
    let statusBadge = '';
    if (status === 'ended') {
      statusCls = ' is-ended';
      statusBadge = '<span class="mc-status mc-status-ended"><i class="ri-checkbox-circle-line"></i> 已结束</span>';
    } else if (status === 'live') {
      statusCls = ' is-live is-next';
      statusBadge = '<span class="mc-status mc-status-live"><span class="mc-live-dot"></span> 进行中</span>';
    } else if (isNext) {
      statusCls = ' is-next';
      statusBadge = '<span class="mc-status mc-status-next"><i class="ri-flashlight-fill"></i> 即将开始</span>';
    }

    return `
      <div class="meeting-card${m.recurring ? ' is-recurring' : ''}${statusCls}" data-meeting-id="${m.id}">
        <div class="mc-time">
          <i class="ri-time-line"></i>
          ${m.startTime} - ${m.endTime}
          ${recurringTag}
          ${statusBadge}
        </div>
        <div class="mc-title">${m.title}</div>
        <div class="mc-meta">
          <span class="mc-tag">${m.tag}</span>
          <div class="mc-avatars">${avatars}${extra}</div>
        </div>
        <i class="ri-arrow-right-s-line mc-arrow"></i>
      </div>
    `;
  },

  renderTodoChip(t) {
    const priorityCls = `prio-${t.priority || 'mid'}`;
    const doneCls = t.done ? ' is-done' : '';
    const personal = t.sourceMeetingId === 'self';
    const sourceLabel = personal
      ? '<span class="todo-chip-source personal"><i class="ri-user-star-line"></i> 个人待办</span>'
      : '<span class="todo-chip-source"><i class="ri-link"></i> 查看会议</span>';
    return `
      <div class="todo-chip ${priorityCls}${doneCls}" data-todo-id="${t.id}" title="${personal ? '点击编辑个人待办' : '点击跳转到来源会议'}">
        <span class="todo-chip-dot"></span>
        <div class="todo-chip-body">
          <div class="todo-chip-text">${t.text}</div>
          <div class="todo-chip-meta">
            <span><i class="ri-user-line"></i> ${t.assignee || '未分配'}</span>
            ${sourceLabel}
          </div>
        </div>
        ${t.done ? '<i class="ri-checkbox-circle-fill todo-chip-done-icon"></i>' : ''}
      </div>
    `;
  }
};

// ============ 新建会议弹窗 ============
const MeetingModal = {
  selected: [],
  duration: 30,
  pickedSlot: null,

  init() {
    document.getElementById('mmClose').addEventListener('click', () => this.close());
    document.getElementById('mmCancel').addEventListener('click', () => this.close());
    document.getElementById('mmCreate').addEventListener('click', () => this.save());
    document.getElementById('mmImportTeam').addEventListener('click', () => this.importTeam());
    document.getElementById('mmRecommend').addEventListener('click', () => this.recommend());

    // 时长 chip 选择
    document.querySelectorAll('.mm-duration .chip').forEach(chip => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('.mm-duration .chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        this.duration = parseInt(chip.dataset.duration);
        this.renderSlots([]); // 时长变化清空旧推荐
      });
    });

    // 参会人输入回车添加
    const input = document.getElementById('mmMemberInput');
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const v = input.value.trim().replace(/^@/, '');
        if (v) { this.addMember(v); input.value = ''; }
      }
    });
  },

  open() {
    this.selected = [];
    this.duration = 30;
    this.pickedSlot = null;
    document.getElementById('mmTitle').value = '';
    document.querySelectorAll('.mm-duration .chip').forEach(c => c.classList.remove('active'));
    document.querySelector('.mm-duration .chip[data-duration="30"]').classList.add('active');
    this.renderMembers();
    this.renderSlots([]);
    document.getElementById('newMeetingModal').classList.add('show');
    setTimeout(() => document.getElementById('mmTitle').focus(), 200);
  },

  close() {
    document.getElementById('newMeetingModal').classList.remove('show');
  },

  importTeam() {
    this.selected = [...TEAM_MEMBERS.slice(0, 6)];
    this.renderMembers();
    Utils.toast(`已导入 ${this.selected.length} 位团队成员`, 'ri-team-line');
  },

  addMember(name) {
    if (this.selected.includes(name)) return;
    this.selected.push(name);
    this.renderMembers();
  },

  removeMember(name) {
    this.selected = this.selected.filter(x => x !== name);
    this.renderMembers();
  },

  renderMembers() {
    const box = document.getElementById('mmMembers');
    if (this.selected.length === 0) {
      box.innerHTML = `<span class="mm-members-empty">暂无参会人，点击"一键导入团队"或手动添加</span>`;
      return;
    }
    box.innerHTML = this.selected.map(p => `
      <span class="mm-member-chip" style="--clr:${getAvatarColor(p)}">
        <span class="mm-mc-av">${getInitial(p)}</span>
        <span>${p}</span>
        <i class="ri-close-line" data-remove="${p}"></i>
      </span>
    `).join('');
    box.querySelectorAll('[data-remove]').forEach(el => {
      el.addEventListener('click', () => this.removeMember(el.dataset.remove));
    });
  },

  recommend() {
    if (this.selected.length === 0) {
      Utils.toast('请先添加参会人', 'ri-error-warning-line');
      return;
    }
    const slotsBox = document.getElementById('mmSlots');
    slotsBox.innerHTML = `
      <div class="mm-recommend-loading">
        <div class="spinner"></div>
        <span>AI 正在分析 ${this.selected.length} 位参会人的日程，寻找最近 ${this.duration} 分钟空闲时段...</span>
      </div>
    `;
    setTimeout(() => {
      const slots = SmartScheduler.recommend(this.selected, this.duration, 4);
      this.renderSlots(slots);
    }, 900);
  },

  renderSlots(slots) {
    const box = document.getElementById('mmSlots');
    if (!slots || slots.length === 0) {
      if (slots && slots.length === 0) {
        box.innerHTML = `<div class="mm-slots-empty"><i class="ri-emotion-sad-line"></i> 本周内未找到所有人都空闲的时段，建议调整参会人或时长</div>`;
      } else {
        box.innerHTML = `<div class="mm-slots-tip"><i class="ri-magic-line"></i> 点击"AI 推荐空闲时段"，系统将自动找出所有参会人都有空的最近时段</div>`;
      }
      return;
    }
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    box.innerHTML = `
      <div class="mm-slots-header">
        <span><i class="ri-sparkling-2-fill"></i> 已为你找到 ${slots.length} 个最近的空闲时段</span>
      </div>
      <div class="mm-slots-list">
        ${slots.map((s, i) => {
          const dayName = weekdays[s.date.getDay()];
          return `
            <div class="mm-slot" data-idx="${i}">
              <div class="mm-slot-rank">推荐 ${i + 1}</div>
              <div class="mm-slot-main">
                <div class="mm-slot-date">${dayName} · ${Utils.fmtDateShort(s.date)}</div>
                <div class="mm-slot-time">${Utils.fromMin(s.start)} - ${Utils.fromMin(s.end)}</div>
              </div>
              <div class="mm-slot-people">
                <i class="ri-checkbox-circle-fill"></i> ${this.selected.length} 人均空闲
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
    box.querySelectorAll('.mm-slot').forEach(el => {
      el.addEventListener('click', () => {
        box.querySelectorAll('.mm-slot').forEach(x => x.classList.remove('active'));
        el.classList.add('active');
        this.pickedSlot = slots[parseInt(el.dataset.idx)];
      });
    });
    // 默认选中第一个
    box.querySelector('.mm-slot')?.classList.add('active');
    this.pickedSlot = slots[0];
  },

  save() {
    const title = document.getElementById('mmTitle').value.trim();
    if (!title) { Utils.toast('请填写会议标题', 'ri-error-warning-line'); return; }
    if (this.selected.length === 0) { Utils.toast('请添加参会人', 'ri-error-warning-line'); return; }
    if (!this.pickedSlot) { Utils.toast('请先选择 AI 推荐的时段', 'ri-error-warning-line'); return; }

    const m = {
      id: 'm-' + Utils.uid(),
      title,
      date: this.pickedSlot.date,
      startTime: Utils.fromMin(this.pickedSlot.start),
      endTime: Utils.fromMin(this.pickedSlot.end),
      tag: '新建会议',
      location: '线上腾讯会议',
      participants: [...this.selected],
      recurring: false,
    };
    State.meetings.push(m);
    // 同步进忙时表
    const key = m.date.toDateString();
    m.participants.forEach(p => {
      if (!State.teamSchedule[p]) State.teamSchedule[p] = {};
      if (!State.teamSchedule[p][key]) State.teamSchedule[p][key] = [];
      State.teamSchedule[p][key].push([Utils.toMin(m.startTime), Utils.toMin(m.endTime)]);
    });
    CalendarView.render();
    this.close();
    Utils.toast(`会议「${m.title}」已创建`, 'ri-checkbox-circle-fill');
  }
};

// ============ 状态 B：会议详情工作台 ============
const DetailView = {
  cdTimer: null, // 保留字段以兼容旧逻辑调用

  init() {
    document.getElementById('backBtn').addEventListener('click', () => this.exit());
    document.getElementById('endMeetingBtn').addEventListener('click', () => EndMeetingWizard.open());
  },

  enter(meeting) {
    State.currentMeeting = meeting;
    State.docHTML = '';
    State.transcript = [];
    State.highlightCount = 0;
    State.recording = false;

    const status = Utils.getMeetingStatus(meeting);
    const viewDetail = document.getElementById('viewDetail');
    viewDetail.classList.remove('mode-ended', 'mode-live', 'mode-upcoming');
    viewDetail.classList.add(`mode-${status}`);

    // 更新会议标题区
    document.getElementById('meetingTagText').textContent = meeting.tag;
    document.getElementById('meetingTitleText').textContent = meeting.title;
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const dayName = weekdays[meeting.date.getDay()];
    document.getElementById('metaDate').innerHTML = `<i class="ri-calendar-2-line"></i> ${dayName} ${meeting.startTime} - ${meeting.endTime}`;
    document.getElementById('metaLocation').innerHTML = `<i class="ri-map-pin-line"></i> ${meeting.location}`;
    const dur = Utils.toMin(meeting.endTime) - Utils.toMin(meeting.startTime);
    document.getElementById('metaDuration').innerHTML = `<i class="ri-time-line"></i> ${dur} 分钟`;

    this.renderAvatars(meeting.participants);
    this.updateLiveBadge(status);

    // 左侧：已结束→会议结论；其他→会前准备
    if (status === 'ended') {
      this.renderEndedConclusions(meeting);
    } else {
      this.renderPrep(meeting);
    }

    // 本会议产生的待办列表（任何状态都呈现）
    this.renderMeetingTodos(meeting);

    // 文档编辑器（已结束状态不重置，仅依赖 CSS 隐藏）
    if (status !== 'ended') {
      DocEditor.reset(meeting);
    }

    // 右侧：已结束→预填完整逐字稿；其他→重置录制区
    if (status === 'ended') {
      this.prefillEndedTranscript(meeting);
    } else {
      VoiceRecorder.reset();
    }

    document.getElementById('viewCalendar').classList.remove('active');
    document.getElementById('viewDetail').classList.add('active');
  },

  exit() {
    document.getElementById('viewDetail').classList.remove('active');
    document.getElementById('viewCalendar').classList.add('active');
    if (this.cdTimer) clearInterval(this.cdTimer);
    VoiceRecorder.stop();
    // 刷新日历，让待办完成状态、会议状态同步
    CalendarView.render();
  },

  renderAvatars(participants) {
    document.getElementById('avatarStack').innerHTML =
      participants.map(p => Utils.renderAvatarSmall(p)).join('');
    document.getElementById('peopleCount').textContent = participants.length;
  },

  updateLiveBadge(status) {
    const badge = document.querySelector('.meeting-live-badge');
    if (!badge) return;
    badge.classList.remove('is-ended', 'is-live', 'is-upcoming');
    if (status === 'ended') {
      badge.classList.add('is-ended');
      badge.innerHTML = '<i class="ri-checkbox-circle-line"></i> 会议已结束';
    } else if (status === 'live') {
      badge.classList.add('is-live');
      badge.innerHTML = '<span class="live-dot"></span>会议进行中';
    } else {
      badge.classList.add('is-upcoming');
      badge.innerHTML = '<span class="live-dot"></span>会前准备中';
    }
    // 已结束会议隐藏「结束会议」按钮
    const endBtn = document.getElementById('endMeetingBtn');
    if (endBtn) endBtn.style.display = status === 'ended' ? 'none' : '';
  },

  // 已结束会议的「会议结论」卡片
  renderEndedConclusions(m) {
    const wrap = document.getElementById('prepCard');
    const conclusions = m.conclusions || [];
    const topics = m.aiTopics || [];
    const items = conclusions.length > 0
      ? conclusions.map((c, i) => ({ topic: topics[i] || `议程 ${i + 1}`, conclusion: c }))
      : (topics.length > 0
          ? topics.map(t => ({ topic: t, conclusion: 'AI 正在汇总该议程结论…' }))
          : []);

    wrap.innerHTML = `
      <div class="card-header">
        <div class="ch-left">
          <span class="ch-icon ended-icon"><i class="ri-file-list-3-line"></i></span>
          <h2>会议纪要 · 议题结论</h2>
          <span class="prep-source-tag ended"><i class="ri-checkbox-circle-fill"></i> AI 已生成</span>
        </div>
        <span class="badge-soft">${m.recurring ? (m.recurringLabel || '周期会议') : '一次性会议'}</span>
      </div>
      ${items.length > 0 ? `
        <div class="ended-conclusion-list">
          ${items.map((c, i) => `
            <div class="ended-conclusion-item">
              <div class="ec-head">
                <span class="ec-num">议程 ${Utils.pad(i + 1)}</span>
                <span class="ec-topic">${c.topic}</span>
              </div>
              <div class="ec-text">${c.conclusion}</div>
            </div>
          `).join('')}
        </div>
      ` : '<div class="ended-empty"><i class="ri-information-line"></i> 本会议未录制议程结论。</div>'}
    `;
  },

  // 已结束会议的「逐字稿」预填
  prefillEndedTranscript(m) {
    const transcript = document.getElementById('vrTranscript');
    if (!transcript) return;
    const script = (/Vibe|Coding|AI/i.test(m.title))
      ? VoiceRecorder.scriptPool['vibe-coding']
      : VoiceRecorder.scriptPool.default;
    const startMin = Utils.toMin(m.startTime);
    transcript.innerHTML = script.map((item, i) => {
      const ts = Utils.fromMin(startMin + Math.floor(i * 3));
      const color = getAvatarColor(item.speaker);
      return `
        <div class="vr-line">
          <div class="vr-avatar" style="background:${color}">${getInitial(item.speaker)}</div>
          <div class="vr-bubble">
            <div class="vr-line-head">
              <span class="vr-speaker">${item.speaker}</span>
              <span class="vr-timestamp">${ts}</span>
            </div>
            <div class="vr-text">${item.text}</div>
          </div>
        </div>
      `;
    }).join('');
    document.getElementById('vrSentCount').textContent = script.length;
    document.getElementById('vrHighlightCount').textContent = 0;
    const total = Utils.toMin(m.endTime) - startMin;
    document.getElementById('vrTime').textContent = Utils.fromMin(total);
    // 隐藏高亮工具条
    const bar = document.getElementById('vrHighlightBar');
    if (bar) bar.style.display = 'none';
  },

  // 本会议产生的待办卡片
  renderMeetingTodos(m) {
    const card = document.getElementById('meetingTodosCard');
    if (!card) return;
    const todos = State.globalTodos.filter(t => t.sourceMeetingId === m.id);
    if (todos.length === 0) {
      card.style.display = 'none';
      card.innerHTML = '';
      return;
    }
    card.style.display = 'block';
    const doneCnt = todos.filter(t => t.done).length;
    card.innerHTML = `
      <div class="card-header">
        <div class="ch-left">
          <span class="ch-icon"><i class="ri-task-line"></i></span>
          <h2>本会议待办</h2>
          <span class="prep-source-tag"><i class="ri-checkbox-circle-line"></i> ${doneCnt} / ${todos.length} 已完成</span>
        </div>
      </div>
      <div class="meeting-todo-list">
        ${todos.map(t => `
          <div class="mt-item${t.done ? ' is-done' : ''}" data-todo-id="${t.id}">
            <div class="mt-checkbox${t.done ? ' checked' : ''}">${t.done ? '<i class="ri-check-line"></i>' : ''}</div>
            <div class="mt-body">
              <div class="mt-text">${t.text}</div>
              <div class="mt-meta">
                <span><i class="ri-user-line"></i> ${t.assignee || '未分配'}</span>
                <span><i class="ri-calendar-line"></i> ${t.deadline ? Utils.fmtDateShort(t.deadline) : '无截止'}</span>
                <span class="mt-prio prio-${t.priority || 'mid'}">${t.priority === 'high' ? '高' : t.priority === 'low' ? '低' : '中'}优先级</span>
              </div>
            </div>
            <button class="mt-confirm-btn${t.done ? ' done' : ''}">
              ${t.done ? '<i class="ri-arrow-go-back-line"></i> 撤销' : '<i class="ri-check-line"></i> 确认完成'}
            </button>
          </div>
        `).join('')}
      </div>
    `;
    card.querySelectorAll('.mt-confirm-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.closest('.mt-item').getAttribute('data-todo-id');
        const todo = State.globalTodos.find(x => x.id === id);
        if (!todo) return;
        todo.done = !todo.done;
        Utils.toast(
          todo.done ? `已完成：${todo.text.slice(0, 16)}${todo.text.length > 16 ? '…' : ''}` : '已撤销完成',
          todo.done ? 'ri-checkbox-circle-fill' : 'ri-arrow-go-back-line'
        );
        this.renderMeetingTodos(m);
      });
    });
  },

  // 会前准备：周期性 vs 非周期性
  renderPrep(meeting) {
    const wrap = document.getElementById('prepCard');
    if (meeting.recurring) {
      wrap.innerHTML = this.renderRecurringPrep(meeting);
    } else {
      wrap.innerHTML = this.renderOneOffPrep(meeting);
      // 绑定上传交互
      const fileBtn = wrap.querySelector('#prepUploadBtn');
      const textArea = wrap.querySelector('#prepUploadText');
      const saveBtn = wrap.querySelector('#prepUploadSave');
      if (fileBtn) {
        fileBtn.addEventListener('click', () => {
          Utils.toast('已模拟上传：产品需求文档.pdf', 'ri-file-upload-line');
          meeting.uploadedContent = (meeting.uploadedContent || '') + '\n[文件] 产品需求文档.pdf';
          this.renderPrep(meeting);
        });
      }
      if (saveBtn) {
        saveBtn.addEventListener('click', () => {
          const v = textArea.value.trim();
          if (!v) return;
          meeting.uploadedContent = (meeting.uploadedContent || '') + '\n' + v;
          Utils.toast('内容已保存到会前准备', 'ri-check-line');
          this.renderPrep(meeting);
        });
      }
    }
  },

  renderRecurringPrep(m) {
    const statusMap = {
      done: { cls: 'st-done', text: '已完成', icon: 'ri-checkbox-circle-fill' },
      doing: { cls: 'st-doing', text: '进行中', icon: 'ri-loader-4-line' },
      overdue: { cls: 'st-overdue', text: '已逾期', icon: 'ri-error-warning-fill' },
    };
    return `
      <div class="card-header">
        <div class="ch-left">
          <span class="ch-icon"><i class="ri-repeat-line"></i></span>
          <h2>会前准备</h2>
          <span class="prep-source-tag"><i class="ri-file-text-line"></i> 来自周会文档</span>
        </div>
        <span class="badge-soft">${m.recurringLabel || '周期会议'}</span>
      </div>

      <div class="prep-doc-bar">
        <i class="ri-links-line"></i>
        <span class="prep-doc-title">${m.sourceDocTitle || '上一期会议纪要'}</span>
        <span class="prep-doc-by">AI 自动关联</span>
      </div>

      <div class="prep-section">
        <div class="prep-section-head">
          <i class="ri-flag-2-line"></i>
          <h3>遗留待办追踪</h3>
          <span class="prep-section-cnt">${m.previousTodos?.length || 0} 项</span>
        </div>
        <div class="prep-leftover">
          ${(m.previousTodos || []).map(t => {
            const s = statusMap[t.status] || statusMap.doing;
            return `
              <div class="leftover-item ${s.cls}">
                <span class="leftover-status"><i class="${s.icon}"></i> ${s.text}</span>
                <div class="leftover-text">${t.text}</div>
                <span class="leftover-owner" style="background:${getAvatarColor(t.owner)}">${getInitial(t.owner)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="prep-section">
        <div class="prep-section-head">
          <i class="ri-sparkling-2-line"></i>
          <h3>本期议题概览</h3>
          <span class="prep-section-cnt ai-tag">AI 提取</span>
        </div>
        <div class="prep-topics">
          ${(m.aiTopics || []).map((t, i) => `
            <div class="topic-item">
              <span class="topic-num">${Utils.pad(i + 1)}</span>
              <span class="topic-text">${t}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  },

  renderOneOffPrep(m) {
    const linked = m.linkedMeetings || [];
    const uploaded = m.uploadedContent;
    return `
      <div class="card-header">
        <div class="ch-left">
          <span class="ch-icon"><i class="ri-flashlight-line"></i></span>
          <h2>会前准备</h2>
          <span class="prep-source-tag oneoff"><i class="ri-link"></i> 关联会议 / 自定义</span>
        </div>
        <span class="badge-soft">非周期会议</span>
      </div>

      <div class="prep-section">
        <div class="prep-section-head">
          <i class="ri-link-m"></i>
          <h3>关联会议结论</h3>
          <span class="prep-section-cnt">${linked.length} 个</span>
        </div>
        ${linked.length > 0 ? `
          <div class="linked-list">
            ${linked.map(lm => `
              <div class="linked-item">
                <div class="linked-head">
                  <i class="ri-chat-history-line"></i>
                  <span class="linked-title">${lm.title}</span>
                  <span class="linked-date">${lm.date}</span>
                </div>
                <div class="linked-conclusion">${lm.conclusion}</div>
              </div>
            `).join('')}
          </div>
        ` : `<div class="prep-empty-mini">暂无关联会议，可在下方上传内容补充背景</div>`}
        <button class="btn-link-add"><i class="ri-add-line"></i> 关联其他会议</button>
      </div>

      <div class="prep-section">
        <div class="prep-section-head">
          <i class="ri-upload-2-line"></i>
          <h3>自定义背景资料</h3>
        </div>
        <div class="prep-upload">
          <textarea id="prepUploadText" placeholder="粘贴讨论要点、客户原话、决策背景...">${uploaded ? uploaded.replace(/\[文件\][^\n]+\n?/g, '') : ''}</textarea>
          <div class="prep-upload-actions">
            <button class="btn-link-add" id="prepUploadBtn"><i class="ri-attachment-2"></i> 上传文档</button>
            <button class="btn-primary-mini" id="prepUploadSave"><i class="ri-save-line"></i> 保存</button>
          </div>
          ${uploaded && /\[文件\]/.test(uploaded) ? `
            <div class="prep-upload-files">
              ${uploaded.split('\n').filter(l => l.startsWith('[文件]')).map(l => `
                <span class="prep-file-chip"><i class="ri-file-text-line"></i> ${l.replace('[文件] ', '')}</span>
              `).join('')}
            </div>
          ` : ''}
        </div>
      </div>
    `;
  },

  startCountdown() {
    // 已不再使用「距离会议开始还有 xx」倒计时。
    // 保留函数以免其他代码调用报错。
    if (this.cdTimer) clearInterval(this.cdTimer);
  },

};

// ============ 文档编辑器模块 ============
const DocEditor = {
  el: null,

  init() {
    this.el = document.getElementById('docEditor');
    if (!this.el) return;

    this.el.addEventListener('input', () => {
      State.docHTML = this.el.innerHTML;
    });

    document.querySelectorAll('.doc-tool').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const cmd = btn.getAttribute('data-cmd');
        this.el.focus();
        this.exec(cmd);
      });
    });
  },

  exec(cmd) {
    if (cmd === 'formatBlock-h3') {
      document.execCommand('formatBlock', false, 'H3');
    } else if (cmd === 'insertMention') {
      document.execCommand('insertHTML', false, '<span class="doc-mention">@</span>&nbsp;');
    } else if (cmd === 'insertTodo') {
      const sel = window.getSelection();
      const text = sel && sel.toString().trim();
      if (text) {
        document.execCommand('insertHTML', false,
          `<span class="doc-todo-tag"><i class="ri-checkbox-line"></i> ${text}</span>&nbsp;`);
      } else {
        document.execCommand('insertHTML', false,
          '<span class="doc-todo-tag"><i class="ri-checkbox-line"></i> 待办</span>&nbsp;');
      }
    } else {
      document.execCommand(cmd, false, null);
    }
    State.docHTML = this.el.innerHTML;
  },

  reset(meeting) {
    if (!this.el) return;
    const tplRecurring = `
      <h3>会议记录·${meeting.title}</h3>
      <p><strong>本期重点：</strong></p>
      <ul><li> </li></ul>
      <p><strong>遗留问题跟踪：</strong></p>
      <ul><li> </li></ul>
      <p style="color:#9ca3af;font-size:.85em">提示：选中文本点击工具栏 ☑ 可标记为待办，@ 可提及负责人</p>
    `;
    const tplOneOff = `
      <h3>${meeting.title}</h3>
      <p><strong>会议背景：</strong></p>
      <p> </p>
      <p><strong>关键决策：</strong></p>
      <ul><li> </li></ul>
      <p style="color:#9ca3af;font-size:.85em">提示：右侧可开启语音录制，转写过程中文本可高亮</p>
    `;
    this.el.innerHTML = meeting.recurring ? tplRecurring : tplOneOff;
    State.docHTML = this.el.innerHTML;
  },
};

// ============ 语音录制与转写模块 ============
const VoiceRecorder = {
  // 预设台词（针对当前会议场景动态生成）
  scriptPool: {
    'vibe-coding': [
      { speaker: '张明', text: '今天重点讨论 Vibe Coding 试点项目，我们的目标是在 Q3 内让联调代码生成效率提升 30%。' },
      { speaker: '李静', text: '我看了 GitHub Copilot 和 Cursor 的对比数据，建议我们先在服务端团队试点两周，再决定是否全量推广。' },
      { speaker: '王华', text: '资源上一台 Mac M3 Pro 应该能跡 5 个同事同时使用，我可以在本周五前完成环境搭建。' },
      { speaker: '张明', text: '好，那我们定下来：@王华 负责环境搭建和许可证应用，本周五前完成。' },
      { speaker: '周雨', text: '从设计角度，我建议初期只选择三个高频 IDE：VSCode、JetBrains、Xcode，避免范围太大。' },
      { speaker: '李静', text: '同意，指标上我建议跟踪三个核心数据：代码接受率、出现 Bug 数、节约工时。' },
      { speaker: '张明', text: '那价值评估这件事 @李静 辛苦一下，本周三前拿出评估报告初稿。' },
      { speaker: '周雨', text: '交互设计规范部分我本周五前交付，主要是提示词面板和快捷键统一。' },
      { speaker: '赵洋', text: '需求调研那边，我已经收集了 18 位研发同学的反馈，下周二会上过一遇。' },
      { speaker: '张明', text: '那今天就这样，我会同步到产品双周会上讨论。谢谢大家！' },
    ],
    default: [
      { speaker: '张明', text: '今天会议主要同步近期进展，请各位主负R报全量。' },
      { speaker: '李静', text: '项目总体进度 65%，核心模块达交不起、有风险在设计迄价。' },
      { speaker: '王华', text: '技术侧需要额外一位同学补充到后端，平均才能赶上节点。' },
      { speaker: '张明', text: '好，@王华 请列出人员需求 + JD ，本周五前发给我。' },
      { speaker: '周雨', text: '设计会提前 2 天交付，下周三可进入 Review。' },
      { speaker: '赵洋', text: '运营那边设定的预热节奏已同步到 PR。' },
      { speaker: '张明', text: '那这次会议就到这，谢谢大家。' },
    ],
  },

  timer: null,
  startTs: 0,
  scriptIdx: 0,
  script: [],

  init() {
    const btn = document.getElementById('vrRecordBtn');
    if (!btn) return;
    btn.addEventListener('click', () => {
      if (State.recording) this.stop();
      else this.start();
    });
  },

  pickScript() {
    const m = State.currentMeeting;
    if (!m) return this.scriptPool.default;
    if (/Vibe|Coding|AI/i.test(m.title)) return this.scriptPool['vibe-coding'];
    return this.scriptPool.default;
  },

  start() {
    if (State.recording) return;
    State.recording = true;
    this.scriptIdx = 0;
    this.script = this.pickScript();
    this.startTs = Date.now();

    const btn = document.getElementById('vrRecordBtn');
    btn.classList.add('recording');
    btn.querySelector('.vr-rec-text').textContent = '点击结束';

    const empty = document.getElementById('vrEmpty');
    if (empty) empty.style.display = 'none';

    this.timer = setInterval(() => this.tickClock(), 1000);
    this.tickClock();
    this.scheduleNext(900);
  },

  scheduleNext(delay) {
    this.nextTimer = setTimeout(() => {
      if (!State.recording) return;
      this.emitLine();
      if (this.scriptIdx < this.script.length) {
        this.scheduleNext(1800 + Math.random() * 1200);
      }
    }, delay);
  },

  tickClock() {
    const sec = Math.floor((Date.now() - this.startTs) / 1000);
    document.getElementById('vrTime').textContent =
      `${Utils.pad(Math.floor(sec / 60))}:${Utils.pad(sec % 60)}`;
  },

  emitLine() {
    if (this.scriptIdx >= this.script.length) return;
    const item = this.script[this.scriptIdx++];
    const transcript = document.getElementById('vrTranscript');
    const ts = document.getElementById('vrTime').textContent;
    const color = getAvatarColor(item.speaker);
    const id = Utils.uid();

    const line = document.createElement('div');
    line.className = 'vr-line';
    line.dataset.id = id;
    line.innerHTML = `
      <div class="vr-avatar" style="background:${color}">${getInitial(item.speaker)}</div>
      <div class="vr-bubble">
        <div class="vr-line-head">
          <span class="vr-speaker">${item.speaker}</span>
          <span class="vr-timestamp">${ts}</span>
        </div>
        <div class="vr-text"><span class="vr-typing"></span></div>
      </div>
    `;
    transcript.appendChild(line);
    transcript.scrollTop = transcript.scrollHeight;

    State.transcript.push({ id, speaker: item.speaker, text: item.text, ts });
    document.getElementById('vrSentCount').textContent = State.transcript.length;

    // 打字机效果
    const textEl = line.querySelector('.vr-text');
    let i = 0;
    const speed = 35;
    const typer = setInterval(() => {
      if (!State.recording) { clearInterval(typer); return; }
      i++;
      textEl.innerHTML = item.text.slice(0, i) + '<span class="vr-typing"></span>';
      transcript.scrollTop = transcript.scrollHeight;
      if (i >= item.text.length) {
        clearInterval(typer);
        textEl.innerHTML = item.text;
      }
    }, speed);
  },

  stop() {
    State.recording = false;
    if (this.timer) clearInterval(this.timer);
    if (this.nextTimer) clearTimeout(this.nextTimer);
    const btn = document.getElementById('vrRecordBtn');
    if (btn) {
      btn.classList.remove('recording');
      const txt = btn.querySelector('.vr-rec-text');
      if (txt) txt.textContent = '继续录制';
    }
  },

  reset() {
    this.stop();
    State.transcript = [];
    State.highlightCount = 0;
    const transcript = document.getElementById('vrTranscript');
    if (transcript) {
      transcript.innerHTML = `
        <div class="vr-empty" id="vrEmpty">
          <div class="vr-empty-illustration">
            <div class="vr-wave"><span></span><span></span><span></span><span></span><span></span></div>
          </div>
          <h3>点击「开始录制」启动转写</h3>
          <p>AI 实时识别会议发言<br>生成逐字稿，选中文字可高亮重点</p>
          <div class="vr-tips">
            <div class="vr-tip"><i class="ri-checkbox-circle-line"></i> 自动识别说话人</div>
            <div class="vr-tip"><i class="ri-checkbox-circle-line"></i> 一键高亮重要片段</div>
            <div class="vr-tip"><i class="ri-checkbox-circle-line"></i> 结会后生成议程结论</div>
          </div>
        </div>`;
    }
    document.getElementById('vrTime').textContent = '00:00';
    document.getElementById('vrSentCount').textContent = '0';
    document.getElementById('vrHighlightCount').textContent = '0';
    const btn = document.getElementById('vrRecordBtn');
    if (btn) {
      btn.classList.remove('recording');
      const txt = btn.querySelector('.vr-rec-text');
      if (txt) txt.textContent = '开始录制';
    }
  },
};

// ============ 高亮工具模块 ============
const HighlightTool = {
  bar: null,
  lastRange: null,

  init() {
    this.bar = document.getElementById('vrHighlightBar');
    if (!this.bar) return;

    document.addEventListener('mouseup', (e) => {
      // 点击高亮按钮本身不要隐藏
      if (this.bar.contains(e.target)) return;

      setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || !sel.toString().trim()) {
          this.hide();
          return;
        }
        const range = sel.getRangeAt(0);
        const container = range.commonAncestorContainer;
        const textEl = container.nodeType === 1
          ? container.closest('.vr-text')
          : container.parentElement && container.parentElement.closest('.vr-text');
        if (!textEl) {
          this.hide();
          return;
        }
        this.lastRange = range.cloneRange();
        this.show(range);
      }, 0);
    });

    document.getElementById('vrHighlightBtn').addEventListener('click', () => {
      this.applyHighlight(false);
    });
    document.getElementById('vrToTodoBtn').addEventListener('click', () => {
      this.applyHighlight(true);
    });
  },

  show(range) {
    const rect = range.getBoundingClientRect();
    const transcriptRect = document.querySelector('.detail-right').getBoundingClientRect();
    this.bar.style.display = 'flex';
    const top = rect.top - transcriptRect.top - this.bar.offsetHeight - 8;
    const left = rect.left - transcriptRect.left + rect.width / 2 - this.bar.offsetWidth / 2;
    this.bar.style.top = Math.max(8, top) + 'px';
    this.bar.style.left = Math.max(8, Math.min(left, transcriptRect.width - this.bar.offsetWidth - 8)) + 'px';
  },

  hide() {
    if (this.bar) this.bar.style.display = 'none';
  },

  applyHighlight(asTodo) {
    if (!this.lastRange) return;
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(this.lastRange);
    const text = sel.toString();
    if (!text.trim()) return;

    const mark = document.createElement('mark');
    mark.className = 'vr-hl' + (asTodo ? ' vr-hl-todo' : '');
    try {
      this.lastRange.surroundContents(mark);
    } catch (e) {
      const html = `<mark class="vr-hl${asTodo ? ' vr-hl-todo' : ''}">${text}</mark>`;
      document.execCommand('insertHTML', false, html);
    }
    State.highlightCount++;
    document.getElementById('vrHighlightCount').textContent = State.highlightCount;
    sel.removeAllRanges();
    this.lastRange = null;
    this.hide();

    if (asTodo) {
      Toast.show(`已标记为待办：${text.slice(0, 20)}${text.length > 20 ? '…' : ''}`);
    }
  },
};

// ============ 轻量 Toast ============
const Toast = {
  show(msg) {
    let el = document.getElementById('appToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'appToast';
      el.className = 'app-toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this._t);
    this._t = setTimeout(() => el.classList.remove('show'), 2200);
  },
};

// ============ 结会向导模块 ============
const EndMeetingWizard = {
  step: 1,
  totalSteps: 4,

  init() {
    document.getElementById('wzClose').addEventListener('click', () => this.close());
    document.getElementById('wzPrev').addEventListener('click', () => this.prev());
    document.getElementById('wzNext').addEventListener('click', () => this.next());
  },

  open() {
    this.step = 1;
    // 预生成议程结论
    State.wizardConclusions = this.buildConclusions();
    State.wizardTodos = this.buildTodos();
    State.wizardRecipients = {
      mode: State.currentMeeting.group ? 'group' : 'individuals',
      selected: State.currentMeeting.participants.slice(),
    };

    document.getElementById('wizardModal').classList.add('show');
    this.render();
  },

  close() {
    document.getElementById('wizardModal').classList.remove('show');
  },

  buildConclusions() {
    const m = State.currentMeeting;
    const topics = (m.aiTopics && m.aiTopics.length)
      ? m.aiTopics
      : (m.agenda || ['会议讨论']);
    const conclusionPool = {
      'vibe-coding': [
        '服务端团队先试点 2 周，选型 VSCode + Cursor 组合，预期提升代码生成效率 30%。',
        '初期覆盖 VSCode、JetBrains、Xcode 三个高频 IDE；指标跟踪代码接受率 / Bug 数 / 节约工时。',
        '试点资源由王华本周五前准备完成；M3 Pro 机型可跡 5 名同学同时使用。',
        '价值评估报告下周三前交付初稿；交互设计规范本周五前交付。',
      ],
      default: [
        '各主负R同步进度，项目总体推进 65%，核心模块仍能按期交付。',
        '后端同学人手不足，需增补 1 名同学；设计提前 2 天交付。',
        '运营预热节奏已同步进 PR，下周进入 Review。',
      ],
    };
    const m2 = State.currentMeeting;
    const key = /Vibe|Coding|AI/i.test(m2.title) ? 'vibe-coding' : 'default';
    const pool = conclusionPool[key];
    return topics.map((t, i) => ({
      topic: t,
      conclusion: pool[i % pool.length],
    }));
  },

  buildTodos() {
    // 由 AI 从高亮 + @提及 + 预设提取合成
    const m = State.currentMeeting;
    const isVibe = /Vibe|Coding|AI/i.test(m.title);
    const today = new Date();
    const fri = new Date(today);
    fri.setDate(today.getDate() + ((5 - today.getDay() + 7) % 7 || 7));
    const wed = new Date(today);
    wed.setDate(today.getDate() + ((3 - today.getDay() + 7) % 7 || 7));
    const fmt = (d) => `${d.getMonth() + 1}/${d.getDate()}`;

    if (isVibe) {
      return [
        { id: Utils.uid(), text: '完成 Vibe Coding 试点环境搭建与许可证应用', assignee: '王华', deadline: fmt(fri) },
        { id: Utils.uid(), text: '输出 Vibe Coding 价值评估报告初稿', assignee: '李静', deadline: fmt(wed) },
        { id: Utils.uid(), text: '交付交互设计规范与提示词面板', assignee: '周雨', deadline: fmt(fri) },
        { id: Utils.uid(), text: '汇总 18 位研发同学需求调研报告', assignee: '赵洋', deadline: fmt(wed) },
      ];
    }
    return [
      { id: Utils.uid(), text: '补充后端人员需求 + JD', assignee: '王华', deadline: fmt(fri) },
      { id: Utils.uid(), text: '交付设计稿进入 Review', assignee: '周雨', deadline: fmt(wed) },
      { id: Utils.uid(), text: '同步预热节奏到 PR 平台', assignee: '赵洋', deadline: fmt(today) },
    ];
  },

  render() {
    // 更新步骤指示器
    document.querySelectorAll('.wz-step').forEach(el => {
      const s = parseInt(el.getAttribute('data-step'), 10);
      el.classList.toggle('active', s === this.step);
      el.classList.toggle('done', s < this.step);
    });
    document.getElementById('wzStepInfo').textContent = `第 ${this.step} / ${this.totalSteps} 步`;

    const titles = [
      ['', ''],
      ['AI 已按议程生成结论', '主持人可逐一点击微调后进入下一步'],
      ['完善待办事项', '请主持人确认负责人与截止时间'],
      ['确认接收人名单', '选择发送到群组或逐个发送'],
      ['发送与同步', 'AI 正在同步会议纪要与待办到相关人日历'],
    ];
    document.getElementById('wzStepTitle').textContent = titles[this.step][0];
    document.getElementById('wzStepSub').textContent = titles[this.step][1];

    // 按钮状态
    const prev = document.getElementById('wzPrev');
    const next = document.getElementById('wzNext');
    prev.style.visibility = this.step === 1 ? 'hidden' : 'visible';
    if (this.step === this.totalSteps) {
      next.innerHTML = '<i class="ri-check-line"></i> 完成';
    } else if (this.step === this.totalSteps - 1) {
      next.innerHTML = '<i class="ri-send-plane-fill"></i> 确认发送';
    } else {
      next.innerHTML = '下一步 <i class="ri-arrow-right-line"></i>';
    }

    const body = document.getElementById('wzBody');
    if (this.step === 1) body.innerHTML = this.renderStep1();
    else if (this.step === 2) { body.innerHTML = this.renderStep2(); this.bindStep2(); }
    else if (this.step === 3) { body.innerHTML = this.renderStep3(); this.bindStep3(); }
    else if (this.step === 4) { body.innerHTML = this.renderStep4(); this.runStep4(); }
  },

  renderStep1() {
    const cards = State.wizardConclusions.map((c, i) => `
      <div class="wz-agenda-item">
        <div class="wz-ag-head">
          <span class="wz-ag-num">议程 ${i + 1}</span>
          <span class="wz-ag-topic">${c.topic}</span>
          <span class="wz-ag-ai"><i class="ri-magic-line"></i> AI 生成</span>
        </div>
        <div class="wz-ag-conclusion" contenteditable="true" data-idx="${i}">${c.conclusion}</div>
      </div>
    `).join('');
    return `<div class="wz-agenda-list">${cards}</div>`;
  },

  renderStep2() {
    const rows = State.wizardTodos.map((t, i) => `
      <div class="wz-todo-item" data-idx="${i}">
        <span class="wz-todo-num">#${i + 1}</span>
        <div class="wz-todo-main">
          <div class="wz-todo-text" contenteditable="true" data-field="text">${t.text}</div>
          <div class="wz-todo-meta">
            <span class="wz-todo-assignee"><i class="ri-user-line"></i>
              <input type="text" data-field="assignee" value="${t.assignee}">
            </span>
            <span class="wz-todo-deadline"><i class="ri-calendar-line"></i>
              <input type="text" data-field="deadline" value="${t.deadline}">
            </span>
          </div>
        </div>
        <button class="wz-todo-del" title="删除"><i class="ri-delete-bin-line"></i></button>
      </div>
    `).join('');
    return `
      <div class="wz-todo-list">${rows}</div>
      <button class="wz-todo-add"><i class="ri-add-line"></i> 添加待办</button>
    `;
  },

  bindStep2() {
    const list = document.querySelector('.wz-todo-list');
    list.querySelectorAll('.wz-todo-item').forEach(item => {
      const idx = parseInt(item.getAttribute('data-idx'), 10);
      item.querySelectorAll('[data-field]').forEach(input => {
        input.addEventListener('input', () => {
          const f = input.getAttribute('data-field');
          State.wizardTodos[idx][f] = input.tagName === 'INPUT' ? input.value : input.textContent;
        });
      });
      item.querySelector('.wz-todo-del').addEventListener('click', () => {
        State.wizardTodos.splice(idx, 1);
        this.render();
      });
    });
    document.querySelector('.wz-todo-add').addEventListener('click', () => {
      State.wizardTodos.push({ id: Utils.uid(), text: '新增待办', assignee: '', deadline: '' });
      this.render();
    });
  },

  renderStep3() {
    const m = State.currentMeeting;
    const r = State.wizardRecipients;
    const groupName = m.group || '';
    return `
      <div class="wz-rcp-tabs">
        <button class="wz-rcp-tab ${r.mode === 'group' ? 'active' : ''}" data-tab="group" ${groupName ? '' : 'disabled'}>
          <i class="ri-group-line"></i> 发送到群组 ${groupName ? '' : '<span class="wz-rcp-empty">（未关联）</span>'}
        </button>
        <button class="wz-rcp-tab ${r.mode === 'individuals' ? 'active' : ''}" data-tab="individuals">
          <i class="ri-user-line"></i> 逐个发送
        </button>
      </div>
      ${r.mode === 'group' ? `
        <div class="wz-rcp-group">
          <div class="wz-rcp-group-card">
            <span class="wz-rcp-group-icon"><i class="ri-feishu-fill"></i></span>
            <div class="wz-rcp-group-info">
              <div class="wz-rcp-group-name">${groupName || '未关联群组'}</div>
              <div class="wz-rcp-group-meta">飞书群 · ${m.participants.length} 位成员 · 机器人已入群</div>
            </div>
            <i class="ri-checkbox-circle-fill wz-rcp-group-ok"></i>
          </div>
          <div class="wz-rcp-tip"><i class="ri-information-line"></i> 会议纪要与待办将发送到该群，且稿件同步到会议文档</div>
        </div>
      ` : `
        <div class="wz-rcp-list">
          ${m.participants.map(p => {
            const checked = r.selected.includes(p);
            return `
              <label class="wz-rcp-row${checked ? ' checked' : ''}">
                <input type="checkbox" data-name="${p}" ${checked ? 'checked' : ''}>
                <span class="wz-rcp-avatar" style="background:${getAvatarColor(p)}">${getInitial(p)}</span>
                <span class="wz-rcp-name">${p}</span>
                <span class="wz-rcp-channel">飞书 + 邮件</span>
              </label>
            `;
          }).join('')}
        </div>
        <div class="wz-rcp-summary">已选择 <strong id="wzRcpCount">${r.selected.length}</strong> / ${m.participants.length} 位参会人</div>
      `}
    `;
  },

  bindStep3() {
    document.querySelectorAll('.wz-rcp-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        if (tab.disabled) return;
        State.wizardRecipients.mode = tab.getAttribute('data-tab');
        this.render();
      });
    });
    if (State.wizardRecipients.mode === 'individuals') {
      document.querySelectorAll('.wz-rcp-row input').forEach(cb => {
        cb.addEventListener('change', () => {
          const name = cb.getAttribute('data-name');
          const sel = State.wizardRecipients.selected;
          if (cb.checked && !sel.includes(name)) sel.push(name);
          else if (!cb.checked) State.wizardRecipients.selected = sel.filter(n => n !== name);
          cb.closest('.wz-rcp-row').classList.toggle('checked', cb.checked);
          document.getElementById('wzRcpCount').textContent = State.wizardRecipients.selected.length;
        });
      });
    }
  },

  renderStep4() {
    const m = State.currentMeeting;
    const r = State.wizardRecipients;
    const target = r.mode === 'group'
      ? `飞书群「${m.group}」`
      : `${r.selected.length} 位参会人`;
    const todoCount = State.wizardTodos.length;
    return `
      <div class="wz-send-grid">
        <div class="wz-send-summary">
          <div class="wz-send-summary-title"><i class="ri-file-list-3-line"></i> ${m.title} · 会议纪要</div>
          <div class="wz-send-meta">
            <span><i class="ri-checkbox-circle-line"></i> ${State.wizardConclusions.length} 项议程结论</span>
            <span><i class="ri-task-line"></i> ${todoCount} 条待办</span>
            <span><i class="ri-mark-pen-line"></i> ${State.highlightCount} 处高亮</span>
          </div>
          <div class="wz-send-target">接收方：<strong>${target}</strong></div>
        </div>

        <div class="wz-send-flow" id="wzSendFlow">
          <div class="wz-send-step" data-fs="1">
            <span class="wz-fs-icon"><i class="ri-magic-line"></i></span>
            <div class="wz-fs-text"><strong>生成会议纪要 PDF</strong><span>AI 汇总议程结论与逐字稿</span></div>
            <span class="wz-fs-state">等待</span>
          </div>
          <div class="wz-send-step" data-fs="2">
            <span class="wz-fs-icon"><i class="ri-feishu-fill"></i></span>
            <div class="wz-fs-text"><strong>同步到 ${r.mode === 'group' ? '群组' : '个人'}</strong><span>${target}</span></div>
            <span class="wz-fs-state">等待</span>
          </div>
          <div class="wz-send-step" data-fs="3">
            <span class="wz-fs-icon"><i class="ri-calendar-todo-line"></i></span>
            <div class="wz-fs-text"><strong>同步待办到个人日历</strong><span>${todoCount} 条待办将出现在负责人的日历中</span></div>
            <span class="wz-fs-state">等待</span>
          </div>
          <div class="wz-send-step" data-fs="4">
            <span class="wz-fs-icon"><i class="ri-checkbox-circle-fill"></i></span>
            <div class="wz-fs-text"><strong>完成</strong><span>会议已结束，可随时查看纪要</span></div>
            <span class="wz-fs-state">等待</span>
          </div>
        </div>

        <div class="wz-success" id="wzSuccess">
          <div class="wz-success-ring"><i class="ri-check-line"></i></div>
          <h3>会议同步完成</h3>
          <p>纪要已发送、待办已同步到 ${todoCount} 位负责人的个人日历</p>
        </div>
      </div>
    `;
  },

  runStep4() {
    const steps = document.querySelectorAll('#wzSendFlow .wz-send-step');
    let idx = 0;
    const advance = () => {
      if (idx >= steps.length) {
        document.getElementById('wzSuccess').classList.add('show');
        // 同步到全局待办（在日历上可见）
        this.syncToCalendar();
        return;
      }
      const s = steps[idx];
      s.classList.add('running');
      s.querySelector('.wz-fs-state').textContent = '进行中…';
      setTimeout(() => {
        s.classList.remove('running');
        s.classList.add('done');
        s.querySelector('.wz-fs-state').innerHTML = '<i class="ri-check-line"></i> 完成';
        idx++;
        advance();
      }, 800);
    };
    setTimeout(advance, 300);
  },

  syncToCalendar() {
    const m = State.currentMeeting;
    State.wizardTodos.forEach(t => {
      State.globalTodos.push({
        id: t.id,
        text: t.text,
        assignee: t.assignee,
        deadline: t.deadline,
        meetingId: m.id,
        meetingTitle: m.title,
        priority: 'normal',
        done: false,
      });
    });
  },

  prev() {
    if (this.step <= 1) return;
    this.step--;
    this.render();
  },

  next() {
    if (this.step < this.totalSteps) {
      // 保存 step1 编辑内容
      if (this.step === 1) {
        document.querySelectorAll('.wz-ag-conclusion').forEach(el => {
          const i = parseInt(el.getAttribute('data-idx'), 10);
          State.wizardConclusions[i].conclusion = el.textContent.trim();
        });
      }
      this.step++;
      this.render();
    } else {
      // 最后一步点击完成 → 关闭并返回日历
      this.close();
      DetailView.exit();
      Toast.show('会议已结束，纪要与待办已同步');
    }
  },
};

// ============ 个人待办弹窗（独立于会议的私人事项） ============
const PersonalTodoModal = {
  editingId: null,
  priority: 'mid',

  init() {
    const close = () => this.close();
    document.getElementById('ptmClose').addEventListener('click', close);
    document.getElementById('ptmCancel').addEventListener('click', close);
    document.getElementById('ptmSave').addEventListener('click', () => this.save());
    document.getElementById('ptmDelete').addEventListener('click', () => this.remove());
    document.querySelectorAll('#personalTodoModal .ptm-priority .chip').forEach(chip => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('#personalTodoModal .ptm-priority .chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        this.priority = chip.dataset.priority;
      });
    });
    // 点击遮罩关闭
    document.getElementById('personalTodoModal').addEventListener('click', (e) => {
      if (e.target.id === 'personalTodoModal') close();
    });
  },

  open() {
    this.editingId = null;
    this.priority = 'mid';
    document.getElementById('ptmTitle').textContent = '新建个人待办';
    document.getElementById('ptmText').value = '';
    document.getElementById('ptmAssignee').value = '我';
    // 默认截止日：今天
    const today = new Date();
    document.getElementById('ptmDeadline').value =
      `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    document.querySelectorAll('#personalTodoModal .ptm-priority .chip').forEach(c => {
      c.classList.toggle('active', c.dataset.priority === 'mid');
    });
    document.getElementById('ptmDelete').style.display = 'none';
    document.getElementById('personalTodoModal').classList.add('show');
    setTimeout(() => document.getElementById('ptmText').focus(), 200);
  },

  openEdit(todo) {
    if (!todo) return;
    this.editingId = todo.id;
    this.priority = todo.priority || 'mid';
    document.getElementById('ptmTitle').textContent = '编辑个人待办';
    document.getElementById('ptmText').value = todo.text || '';
    document.getElementById('ptmAssignee').value = todo.assignee || '我';
    const d = todo.deadline instanceof Date ? todo.deadline : new Date(todo.deadline);
    document.getElementById('ptmDeadline').value =
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    document.querySelectorAll('#personalTodoModal .ptm-priority .chip').forEach(c => {
      c.classList.toggle('active', c.dataset.priority === this.priority);
    });
    document.getElementById('ptmDelete').style.display = '';
    document.getElementById('personalTodoModal').classList.add('show');
    setTimeout(() => document.getElementById('ptmText').focus(), 200);
  },

  close() {
    document.getElementById('personalTodoModal').classList.remove('show');
  },

  save() {
    const text = document.getElementById('ptmText').value.trim();
    if (!text) { Utils.toast('请填写待办内容', 'ri-error-warning-line'); return; }
    const dlStr = document.getElementById('ptmDeadline').value;
    if (!dlStr) { Utils.toast('请选择截止日期', 'ri-error-warning-line'); return; }
    const [y, mo, d] = dlStr.split('-').map(Number);
    const deadline = new Date(y, mo - 1, d);
    const assignee = document.getElementById('ptmAssignee').value.trim() || '我';

    if (this.editingId) {
      const todo = State.globalTodos.find(t => t.id === this.editingId);
      if (todo) {
        todo.text = text;
        todo.deadline = deadline;
        todo.priority = this.priority;
        todo.assignee = assignee;
        Utils.toast('个人待办已更新', 'ri-check-line');
      }
    } else {
      State.globalTodos.push({
        id: 'todo-' + Utils.uid(),
        text,
        deadline,
        priority: this.priority,
        assignee,
        sourceMeetingId: 'self',
        done: false,
      });
      Utils.toast('个人待办已创建', 'ri-checkbox-circle-fill');
    }
    CalendarView.render();
    this.close();
  },

  remove() {
    if (!this.editingId) return;
    State.globalTodos = State.globalTodos.filter(t => t.id !== this.editingId);
    Utils.toast('个人待办已删除', 'ri-delete-bin-line');
    CalendarView.render();
    this.close();
  },
};

// ============ 初始化 ============
document.addEventListener('DOMContentLoaded', () => {
  CalendarView.init();
  DetailView.init();
  MeetingModal.init();
  DocEditor.init();
  VoiceRecorder.init();
  HighlightTool.init();
  EndMeetingWizard.init();
  PersonalTodoModal.init();
});
