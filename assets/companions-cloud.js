/* 悦伴一日陪 · 优选陪陪（云端自助资料 + 本人照片） */
(function () {
  'use strict';

  var QQ = '3318588073';
  var QQ_URL = 'https://wpa.qq.com/msgrd?v=3&uin=' + QQ + '&site=qq&menu=yes';
  var TAG_OPTIONS = ['甜美温柔', '元气话痨', '电影迷', '探店达人', '二次元', '安静治愈', '甜酷风', '逛街搭子', '温柔姐姐', '城市漫步', '软萌可爱', '氛围担当'];
  var PROJECT_OPTIONS = ['吃饭', '看电影', '牵手', '逛街', '买东西', '去别处玩'];
  var STATUS_OPTIONS = ['今日可约', '可预约', '休息中'];

  var cloud = null;
  var session = null;
  var rows = [];
  var activeFilter = '全部';
  var pendingOtp = null;
  var otpTimer = null;
  var editing = {
    code: '01', nickname: '', tags: [], projects: [],
    city: '市区', slots: '全天可排', status: '可预约', bio: '', photoData: ''
  };
  var sectionEl = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function safePhoto(data) {
    return typeof data === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(data) ? data : '';
  }
  function toast(msg) {
    var wrap = document.querySelector('.yb-toast-wrap');
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'yb-toast-wrap';
      document.body.appendChild(wrap);
    }
    var el = document.createElement('div');
    el.className = 'yb-toast';
    el.textContent = msg;
    wrap.appendChild(el);
    setTimeout(function () { el.remove(); }, 3000);
  }
  function errText(err, fallback) {
    if (!err) return fallback;
    if (err.code === '42501') return '权限不足，请确认已登录且只操作自己的资料';
    if (err.code === '42P01') return '云端数据表尚未创建，请联系管理员';
    if (err.code === '23505') return '该资料已存在，请直接编辑';
    if (err.code === 'unauthenticated' || err.kind === 'unauthenticated') return '登录已过期，请重新登录';
    return err.message || fallback;
  }
  function showError(box, msg) {
    if (!box) { toast(msg); return; }
    box.textContent = msg;
    box.classList.add('show');
  }
  function clearError(box) {
    if (!box) return;
    box.textContent = '';
    box.classList.remove('show');
  }
  function copyText(text, ok) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast(ok); })
        .catch(function () { fallbackCopy(text, ok); });
    } else fallbackCopy(text, ok);
  }
  function fallbackCopy(text, ok) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast(ok); } catch (e) { toast('复制失败，请手动复制'); }
    ta.remove();
  }

  function initCloud() {
    var cfg = window.YUEBAN_CLOUD_CONFIG;
    if (!window.WorkBuddyCloud || !cfg) {
      return { ok: false, msg: '云服务组件未加载，请检查网络后刷新页面' };
    }
    try {
      cloud = window.WorkBuddyCloud.createWorkBuddyCloud({
        endpoint: cfg.endpoint,
        oauthRelayBaseUrl: cfg.oauthRelayBaseUrl,
        publishableKey: cfg.publishableKey,
      });
      return { ok: true };
    } catch (e) {
      return { ok: false, msg: '云服务初始化失败：' + (e && e.message ? e.message : '请稍后重试') };
    }
  }

  function mountSection() {
    var legacy = document.getElementById('companions-legacy');
    if (!legacy) return false;
    sectionEl = document.createElement('section');
    sectionEl.id = 'yb-companions-cloud';
    sectionEl.className = 'yb-companions-section';
    sectionEl.innerHTML = [
      '<div class="container">',
      '  <div class="yb-sec-head">',
      '    <div>',
      '      <span class="yb-sec-kicker">优选陪陪 · 本人自主维护</span>',
      '      <h2 class="yb-sec-title">真实资料，<span>自己上传</span></h2>',
      '      <p class="yb-sec-desc">昵称、擅长类型与本人照片均由陪陪登录后自行填报与更新，不设虚构人设；顾客无需登录即可浏览。</p>',
      '    </div>',
      '    <div class="yb-sec-actions" id="ybAuthArea"></div>',
      '  </div>',
      '  <div class="yb-notice"><span>♥</span><div><b>真实与安全：</b>仅上传本人真实照片，禁止盗图；需年满 18 周岁，仅提供合法合规的休闲陪伴。联系方式请通过官方客服 QQ ' + QQ + ' 沟通，不在公开卡片展示。</div></div>',
      '  <div class="yb-filter-row" id="ybFilterRow"></div>',
      '  <div class="yb-comp-grid" id="ybCompGrid"><div class="yb-loading">正在加载陪陪资料…</div></div>',
      '</div>',
      '<div class="yb-overlay" id="ybLoginOverlay" role="dialog" aria-modal="true" aria-labelledby="ybLoginTitle">',
      '  <div class="yb-modal">',
      '    <div class="yb-modal-head"><div><h3 id="ybLoginTitle">陪陪登录 / 入驻</h3><p>手机号验证码登录，用于维护本人资料与照片</p></div><button class="yb-close" type="button" data-yb-close="ybLoginOverlay">×</button></div>',
      '    <div class="yb-error" id="ybLoginError"></div>',
      '    <form id="ybLoginForm" novalidate>',
      '      <div class="yb-field"><label for="ybPhone">手机号</label><input class="yb-input" id="ybPhone" type="tel" inputmode="numeric" maxlength="11" placeholder="请输入 11 位手机号" autocomplete="tel"></div>',
      '      <div class="yb-field"><label for="ybOtp">短信验证码</label><div class="yb-otp-row"><input class="yb-input" id="ybOtp" type="text" inputmode="numeric" maxlength="8" placeholder="输入验证码"><button class="yb-btn yb-btn-outline" type="button" id="ybSendOtp">获取验证码</button></div></div>',
      '      <button class="yb-btn yb-btn-primary yb-full-btn" type="submit" id="ybSubmitOtp">登录并入驻</button>',
      '    </form>',
      '  </div>',
      '</div>',
      '<div class="yb-overlay" id="ybEditOverlay" role="dialog" aria-modal="true" aria-labelledby="ybEditTitle">',
      '  <div class="yb-modal">',
      '    <div class="yb-modal-head"><div><h3 id="ybEditTitle">编辑我的陪陪资料</h3><p>资料保存后，所有访客即时可见</p></div><button class="yb-close" type="button" data-yb-close="ybEditOverlay">×</button></div>',
      '    <div class="yb-error" id="ybEditError"></div>',
      '    <form id="ybEditForm" novalidate>',
      '      <div class="yb-row">',
      '        <div class="yb-field"><label for="ybCode">编号 <span class="yb-hint">两位数字</span></label><input class="yb-input" id="ybCode" type="text" maxlength="2" inputmode="numeric" placeholder="如 01"></div>',
      '        <div class="yb-field"><label for="ybNick">昵称 <span class="yb-hint">编号+昵称+陪陪</span></label><input class="yb-input" id="ybNick" type="text" maxlength="12" placeholder="如 XX"></div>',
      '      </div>',
      '      <div class="yb-field"><span class="yb-name-preview" id="ybNamePreview">展示昵称：01XX陪陪</span></div>',
      '      <div class="yb-field"><label>擅长类型 <span class="yb-hint">可多选</span></label><div class="yb-chip-pool" id="ybTagPool"></div></div>',
      '      <div class="yb-field"><label>擅长娱乐项目 <span class="yb-hint">可多选</span></label><div class="yb-chip-pool" id="ybProjectPool"></div></div>',
      '      <div class="yb-row">',
      '        <div class="yb-field"><label for="ybCity">所在区域</label><input class="yb-input" id="ybCity" type="text" maxlength="20" placeholder="市区"></div>',
      '        <div class="yb-field"><label for="ybSlots">可接单时段</label><input class="yb-input" id="ybSlots" type="text" maxlength="30" placeholder="如 全天可排"></div>',
      '      </div>',
      '      <div class="yb-field"><label for="ybStatus">可约状态</label><select class="yb-select" id="ybStatus"></select></div>',
      '      <div class="yb-field"><label for="ybBio">自我介绍</label><textarea class="yb-textarea" id="ybBio" maxlength="200" placeholder="聊聊你的风格、擅长玩法与相处方式…"></textarea></div>',
      '      <div class="yb-field"><label>本人照片 <span class="yb-hint">JPG/PNG/WEBP，不超过 10MB，自动压缩</span></label><div class="yb-photo-row"><div id="ybPhotoPreview"></div><label class="yb-file-btn">上传本人照片<input type="file" id="ybPhotoInput" accept="image/jpeg,image/png,image/webp"></label></div></div>',
      '      <label class="yb-agree"><input type="checkbox" id="ybAgree"><span>我确认以上为本人真实信息与照片，已年满 18 周岁，接受正规绿色服务规则，严禁涉黄及违法乱纪，同意在网站公开展示。</span></label>',
      '      <button class="yb-btn yb-btn-primary yb-full-btn" type="submit">保存资料</button>',
      '      <div style="text-align:center;margin-top:12px"><button class="yb-btn yb-btn-outline yb-btn-sm" type="button" id="ybDeleteMine">删除我的资料</button></div>',
      '    </form>',
      '  </div>',
      '</div>'
    ].join('\n');
    legacy.parentNode.insertBefore(sectionEl, legacy);
    return true;
  }

  function renderAuthArea() {
    var area = document.getElementById('ybAuthArea');
    if (!area) return;
    if (session && session.user) {
      var label = (session.user.name || session.user.phone || '陪陪').slice(0, 12);
      area.innerHTML = '<span class="yb-user-chip"><span class="yb-user-dot">' + esc(label.charAt(0)) + '</span>' + esc(label) + '</span>' +
        '<button class="yb-btn yb-btn-primary" type="button" id="ybOpenEdit">编辑我的资料</button>' +
        '<button class="yb-btn yb-btn-outline" type="button" id="ybSignOut">退出</button>';
      document.getElementById('ybOpenEdit').addEventListener('click', openEditModal);
      document.getElementById('ybSignOut').addEventListener('click', async function () {
        var r = await cloud.auth.signOut();
        if (r && r.error) { toast(r.error.message || '退出失败'); return; }
        session = null;
        renderAuthArea();
        renderGrid();
        toast('已退出登录');
      });
    } else {
      area.innerHTML = '<button class="yb-btn yb-btn-primary" type="button" id="ybOpenLogin">陪陪登录 / 入驻</button>';
      document.getElementById('ybOpenLogin').addEventListener('click', openLoginModal);
    }
  }

  function renderFilters() {
    var row = document.getElementById('ybFilterRow');
    if (!row) return;
    var opts = ['全部'].concat(PROJECT_OPTIONS);
    row.innerHTML = opts.map(function (o) {
      return '<button class="yb-filter-chip" type="button" data-yb-filter="' + esc(o) + '" aria-pressed="' + (o === activeFilter) + '">' + esc(o) + '</button>';
    }).join('');
    row.querySelectorAll('[data-yb-filter]').forEach(function (b) {
      b.addEventListener('click', function () {
        activeFilter = b.dataset.ybFilter;
        renderFilters();
        renderGrid();
      });
    });
  }

  function renderGrid() {
    var grid = document.getElementById('ybCompGrid');
    if (!grid) return;
    var list = rows.filter(function (r) {
      return activeFilter === '全部' || (Array.isArray(r.projects) && r.projects.indexOf(activeFilter) !== -1);
    });
    if (!list.length) {
      grid.innerHTML = '<div class="yb-empty"><div class="yb-empty-icon">💌</div><h3>' +
        (rows.length ? '该分类下暂无陪陪' : '暂无陪陪资料，欢迎入驻') +
        '</h3><p>' + (rows.length ? '换个擅长项目看看，或直接联系客服推荐。' : '陪陪登录后即可填写昵称、擅长类型并上传本人照片，展示给所有访客。') +
        '</p><button class="yb-btn yb-btn-primary" type="button" id="ybEmptyJoin">' +
        (session ? '填写我的资料' : '陪陪登录 / 入驻') + '</button></div>';
      var btn = document.getElementById('ybEmptyJoin');
      if (btn) btn.addEventListener('click', session ? openEditModal : openLoginModal);
      return;
    }
    grid.innerHTML = list.map(function (r) {
      var photo = safePhoto(r.photo_data);
      var tags = Array.isArray(r.tags) ? r.tags : [];
      var projects = Array.isArray(r.projects) ? r.projects : [];
      var isOff = r.status === '休息中';
      var mine = session && session.user && r.owner_id === session.user.id;
      var text = [
        '【悦伴一日陪 · 陪陪资料】',
        '昵称：' + (r.display_name || ''),
        '擅长类型：' + (tags.join('、') || '未填写'),
        '擅长项目：' + (projects.join('、') || '按套餐默认'),
        '所在区域：' + (r.city || '市区'),
        '可接单时段：' + (r.slots || '与客服确认'),
        '状态：' + (r.status || '可预约'),
        r.bio ? '自我介绍：' + r.bio : '',
        '官方客服 QQ：' + QQ
      ].filter(Boolean).join('\n');
      return '<article class="yb-comp-card">' +
        '<div class="yb-comp-photo">' +
        (photo ? '<img src="' + photo + '" alt="' + esc(r.display_name || '陪陪照片') + '" loading="lazy">' :
          '<div class="yb-comp-placeholder"><span class="yb-cam">📷</span><small>本人照片待上传</small></div>') +
        '<span class="yb-comp-status' + (isOff ? ' off' : '') + '">' + esc(r.status || '可预约') + '</span>' +
        '</div>' +
        '<div class="yb-comp-body">' +
        '<h3 class="yb-comp-name">' + esc(r.display_name || '未命名陪陪') + '</h3>' +
        '<div class="yb-comp-meta">' + esc(r.city || '市区') + ' · ' + esc(r.slots || '时段与客服确认') + '</div>' +
        (tags.length ? '<div class="yb-comp-tags">' + tags.map(function (t) { return '<span class="yb-tag">' + esc(t) + '</span>'; }).join('') + '</div>' : '') +
        (projects.length ? '<div class="yb-comp-tags">' + projects.map(function (p) { return '<span class="yb-tag proj">' + esc(p) + '</span>'; }).join('') + '</div>' : '') +
        (r.bio ? '<p class="yb-comp-bio">' + esc(r.bio) + '</p>' : '') +
        '<div class="yb-comp-foot">' +
        '<button class="yb-btn yb-btn-outline yb-btn-sm" type="button" data-yb-copy="' + esc(text) + '">复制资料问客服</button>' +
        (mine ? '<button class="yb-btn yb-btn-primary yb-btn-sm" type="button" data-yb-edit="1">编辑</button>' : '') +
        '</div></div></article>';
    }).join('');
    grid.querySelectorAll('[data-yb-copy]').forEach(function (b) {
      b.addEventListener('click', function () { copyText(b.dataset.ybCopy, '资料已复制，发给官方客服 QQ ' + QQ + ' 即可'); });
    });
    var editBtn = grid.querySelector('[data-yb-edit]');
    if (editBtn) editBtn.addEventListener('click', openEditModal);
  }

  async function loadRows() {
    var grid = document.getElementById('ybCompGrid');
    if (!cloud) return;
    try {
      var res = await cloud.database.from('companions').select('*').order('created_at', { ascending: false });
      if (res.error) {
        rows = [];
        if (grid) grid.innerHTML = '<div class="yb-empty"><div class="yb-empty-icon">⚠️</div><h3>资料加载失败</h3><p>' + esc(errText(res.error, '请稍后刷新重试')) + '</p></div>';
        return;
      }
      rows = Array.isArray(res.data) ? res.data : [];
      renderGrid();
    } catch (e) {
      rows = [];
      if (grid) grid.innerHTML = '<div class="yb-empty"><div class="yb-empty-icon">⚠️</div><h3>网络异常</h3><p>暂时无法连接云端，请检查网络后刷新。</p></div>';
    }
  }

  /* ---------- 登录弹窗：手机号 OTP（发送与验证分离） ---------- */
  function openLoginModal() {
    clearError(document.getElementById('ybLoginError'));
    document.getElementById('ybLoginOverlay').classList.add('open');
  }
  function closeOverlay(id) {
    var el = document.getElementById(id);
    if (el) el.classList.remove('open');
  }
  function startOtpCountdown(btn) {
    var sec = 60;
    btn.disabled = true;
    btn.textContent = sec + 's 后重发';
    if (otpTimer) clearInterval(otpTimer);
    otpTimer = setInterval(function () {
      sec--;
      if (sec <= 0) {
        clearInterval(otpTimer);
        otpTimer = null;
        btn.disabled = false;
        btn.textContent = '重新获取';
      } else btn.textContent = sec + 's 后重发';
    }, 1000);
  }
  function bindLogin() {
    var form = document.getElementById('ybLoginForm');
    var phoneEl = document.getElementById('ybPhone');
    var otpEl = document.getElementById('ybOtp');
    var sendBtn = document.getElementById('ybSendOtp');
    var errBox = document.getElementById('ybLoginError');

    phoneEl.addEventListener('input', function () { clearError(errBox); });
    sendBtn.addEventListener('click', async function () {
      clearError(errBox);
      var phone = phoneEl.value.trim();
      if (!/^1\d{10}$/.test(phone)) {
        showError(errBox, '请输入正确的 11 位手机号');
        return;
      }
      sendBtn.disabled = true;
      try {
        var sent = await cloud.auth.sendOtp({ phone: phone });
        if (sent.error) {
          sendBtn.disabled = false;
          showError(errBox, errText(sent.error, '验证码发送失败，请稍后重试'));
          return;
        }
        pendingOtp = { phone: phone, verificationId: sent.data.verificationId, isExistingUser: sent.data.isExistingUser };
        startOtpCountdown(sendBtn);
        toast('验证码已发送，请查收短信');
        otpEl.focus();
      } catch (e) {
        sendBtn.disabled = false;
        showError(errBox, '网络异常，验证码未发送，请重试');
      }
    });
    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      clearError(errBox);
      var phone = phoneEl.value.trim();
      var token = otpEl.value.trim();
      if (!pendingOtp || pendingOtp.phone !== phone) {
        showError(errBox, '请先获取当前手机号的验证码');
        return;
      }
      if (!token) {
        showError(errBox, '请输入短信验证码');
        return;
      }
      var submitBtn = document.getElementById('ybSubmitOtp');
      submitBtn.disabled = true;
      try {
        var done = await cloud.auth.verifyOtp({
          phone: pendingOtp.phone,
          verificationId: pendingOtp.verificationId,
          isExistingUser: pendingOtp.isExistingUser,
          token: token,
        });
        if (done.error) {
          showError(errBox, errText(done.error, '验证码不正确或已过期，请重试'));
          return;
        }
        pendingOtp = null;
        session = { user: done.data && done.data.user ? done.data.user : null };
        closeOverlay('ybLoginOverlay');
        otpEl.value = '';
        renderAuthArea();
        renderGrid();
        await openEditModal();
        toast('登录成功，可以填写资料啦');
      } catch (err) {
        showError(errBox, '网络异常，请稍后重试');
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  /* ---------- 资料编辑弹窗（Auth gate） ---------- */
  function renderPool(el, options, selected, onToggle) {
    el.innerHTML = options.map(function (t) {
      return '<button class="yb-pick" type="button" data-val="' + esc(t) + '" aria-pressed="' + (selected.indexOf(t) !== -1) + '">' + esc(t) + '</button>';
    }).join('');
    el.querySelectorAll('[data-val]').forEach(function (b) {
      b.addEventListener('click', function () { onToggle(b.dataset.val); });
    });
  }
  function renderEditPools() {
    renderPool(document.getElementById('ybTagPool'), TAG_OPTIONS, editing.tags, function (t) {
      var i = editing.tags.indexOf(t);
      if (i === -1) editing.tags.push(t); else editing.tags.splice(i, 1);
      renderEditPools();
    });
    renderPool(document.getElementById('ybProjectPool'), PROJECT_OPTIONS, editing.projects, function (t) {
      var i = editing.projects.indexOf(t);
      if (i === -1) editing.projects.push(t); else editing.projects.splice(i, 1);
      renderEditPools();
    });
  }
  function renderPhotoPreview() {
    var box = document.getElementById('ybPhotoPreview');
    if (!box) return;
    var photo = safePhoto(editing.photoData);
    box.innerHTML = photo ? '<img class="yb-photo-preview" src="' + photo + '" alt="本人照片预览">' :
      '<div class="yb-photo-placeholder">本人照片<br>待上传</div>';
  }
  function updateNamePreview() {
    var code = document.getElementById('ybCode').value.trim();
    var nick = document.getElementById('ybNick').value.trim();
    var el = document.getElementById('ybNamePreview');
    if (el) el.textContent = '展示昵称：' + (code || '01') + (nick || 'XX') + '陪陪';
  }
  async function openEditModal() {
    var gate = await cloud.auth.getSession();
    if (gate.error || !gate.data || !gate.data.session) {
      session = null;
      renderAuthArea();
      toast('请先登录后再编辑资料');
      openLoginModal();
      return;
    }
    session = gate.data.session;
    clearError(document.getElementById('ybEditError'));
    editing = {
      code: '01', nickname: '', tags: [], projects: [],
      city: '市区', slots: '全天可排', status: '可预约', bio: '', photoData: ''
    };
    try {
      var mine = await cloud.database.from('companions').select('*').eq('owner_id', session.user.id).maybeSingle();
      if (mine.error) {
        showError(document.getElementById('ybEditError'), errText(mine.error, '读取已有资料失败'));
      } else if (mine.data) {
        var d = mine.data;
        editing.code = d.code || '01';
        editing.nickname = d.nickname || '';
        editing.tags = Array.isArray(d.tags) ? d.tags.slice() : [];
        editing.projects = Array.isArray(d.projects) ? d.projects.slice() : [];
        editing.city = d.city || '市区';
        editing.slots = d.slots || '全天可排';
        editing.status = d.status || '可预约';
        editing.bio = d.bio || '';
        editing.photoData = safePhoto(d.photo_data);
      }
    } catch (e) {
      showError(document.getElementById('ybEditError'), '读取已有资料时网络异常');
    }
    document.getElementById('ybCode').value = editing.code;
    document.getElementById('ybNick').value = editing.nickname;
    document.getElementById('ybCity').value = editing.city;
    document.getElementById('ybSlots').value = editing.slots;
    document.getElementById('ybStatus').value = editing.status;
    document.getElementById('ybBio').value = editing.bio;
    document.getElementById('ybAgree').checked = false;
    document.getElementById('ybEditTitle').textContent = editing.nickname ? '编辑我的陪陪资料' : '填写我的陪陪资料';
    updateNamePreview();
    renderEditPools();
    renderPhotoPreview();
    document.getElementById('ybEditOverlay').classList.add('open');
  }

  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { reject(new Error('仅支持 JPG / PNG / WEBP 图片')); return; }
      if (file.size > 10 * 1024 * 1024) { reject(new Error('图片不能超过 10MB')); return; }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('读取图片失败')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('图片解析失败')); };
        img.onload = function () {
          var maxSide = 900;
          var scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          var w = Math.max(1, Math.round(img.width * scale));
          var h = Math.max(1, Math.round(img.height * scale));
          var canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          var q = 0.78;
          var data = canvas.toDataURL('image/jpeg', q);
          while (data.length > 260 * 1024 && q > 0.45) {
            q -= 0.1;
            data = canvas.toDataURL('image/jpeg', q);
          }
          if (data.length > 300 * 1024) { reject(new Error('图片过大，请换一张更小的照片')); return; }
          resolve(data);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function bindEdit() {
    var statusSel = document.getElementById('ybStatus');
    statusSel.innerHTML = STATUS_OPTIONS.map(function (s) { return '<option value="' + esc(s) + '">' + esc(s) + '</option>'; }).join('');
    document.getElementById('ybCode').addEventListener('input', updateNamePreview);
    document.getElementById('ybNick').addEventListener('input', updateNamePreview);
    document.getElementById('ybPhotoInput').addEventListener('change', async function (e) {
      var file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        editing.photoData = await compressImage(file);
        renderPhotoPreview();
        toast('照片已就绪，点保存后上传云端');
      } catch (err) {
        showError(document.getElementById('ybEditError'), err.message || '照片处理失败');
      }
      e.target.value = '';
    });
    document.getElementById('ybEditForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      var errBox = document.getElementById('ybEditError');
      clearError(errBox);
      var gate = await cloud.auth.getSession();
      if (gate.error || !gate.data || !gate.data.session) {
        showError(errBox, '登录已过期，请重新登录');
        return;
      }
      var user = gate.data.session.user;
      var code = document.getElementById('ybCode').value.trim();
      var nickname = document.getElementById('ybNick').value.trim();
      var display = code + nickname + '陪陪';
      if (!/^\d{2}$/.test(code)) { showError(errBox, '编号请填两位数字，例如 01'); return; }
      if (!nickname) { showError(errBox, '请填写昵称，例如 XX（展示为 ' + code + 'XX陪陪）'); return; }
      if (!editing.projects.length) { showError(errBox, '请至少选择一个擅长娱乐项目'); return; }
      if (!document.getElementById('ybAgree').checked) { showError(errBox, '请先勾选真实资料与合规确认'); return; }
      var payload = {
        code: code,
        nickname: nickname,
        display_name: display,
        tags: editing.tags,
        projects: editing.projects,
        city: document.getElementById('ybCity').value.trim() || '市区',
        slots: document.getElementById('ybSlots').value.trim() || '全天可排',
        status: document.getElementById('ybStatus').value,
        bio: document.getElementById('ybBio').value.trim(),
        photo_data: editing.photoData || null,
        updated_at: new Date().toISOString()
      };
      var btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        var existing = await cloud.database.from('companions').select('id').eq('owner_id', user.id).maybeSingle();
        if (existing.error) { showError(errBox, errText(existing.error, '查询资料失败')); return; }
        var res;
        if (existing.data && existing.data.id) {
          res = await cloud.database.from('companions').update(payload).eq('id', existing.data.id).select();
        } else {
          res = await cloud.database.from('companions').insert(payload).select();
        }
        if (res.error) { showError(errBox, errText(res.error, '保存失败，请重试')); return; }
        if (!Array.isArray(res.data) || res.data.length === 0) {
          showError(errBox, '未保存任何内容，请确认登录身份与权限'); return;
        }
        closeOverlay('ybEditOverlay');
        await loadRows();
        toast('资料已保存到云端，全站即时可见 ✓');
      } catch (err) {
        showError(errBox, '网络异常，资料未保存，请重试');
      } finally {
        btn.disabled = false;
      }
    });
    document.getElementById('ybDeleteMine').addEventListener('click', async function () {
      if (!window.confirm('确定删除你的陪陪资料与照片吗？此操作不可撤销。')) return;
      var gate = await cloud.auth.getSession();
      if (gate.error || !gate.data || !gate.data.session) { toast('请先登录'); return; }
      var res = await cloud.database.from('companions').delete().eq('owner_id', gate.data.session.user.id).select();
      if (res.error) { showError(document.getElementById('ybEditError'), errText(res.error, '删除失败')); return; }
      if (!Array.isArray(res.data) || res.data.length === 0) { toast('没有可删除的资料'); return; }
      closeOverlay('ybEditOverlay');
      await loadRows();
      toast('资料已删除');
    });
  }

  function bindClose() {
    document.querySelectorAll('[data-yb-close]').forEach(function (b) {
      b.addEventListener('click', function () { closeOverlay(b.dataset.ybClose); });
    });
    document.querySelectorAll('.yb-overlay').forEach(function (ov) {
      ov.addEventListener('click', function (e) { if (e.target === ov) ov.classList.remove('open'); });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') document.querySelectorAll('.yb-overlay.open').forEach(function (ov) { ov.classList.remove('open'); });
    });
  }

  async function start() {
    if (!mountSection()) return;
    renderFilters();
    var init = initCloud();
    if (!init.ok) {
      document.getElementById('ybCompGrid').innerHTML = '<div class="yb-empty"><div class="yb-empty-icon">⚠️</div><h3>云服务未就绪</h3><p>' + esc(init.msg) + '</p></div>';
      return;
    }
    bindClose();
    bindLogin();
    bindEdit();
    try {
      var r = await cloud.auth.getSession();
      session = !r.error && r.data ? r.data.session : null;
      if (cloud.auth.onAuthStateChange) {
        cloud.auth.onAuthStateChange(function (_event, s) {
          session = s || null;
          renderAuthArea();
          renderGrid();
        });
      }
    } catch (e) { session = null; }
    renderAuthArea();
    await loadRows();
  }

  function waitForLegacy() {
    if (document.getElementById('companions-legacy')) { start(); return; }
    var tries = 0;
    var obs = new MutationObserver(function () {
      if (document.getElementById('companions-legacy')) {
        obs.disconnect();
        start();
      } else if (++tries > 200) obs.disconnect();
    });
    obs.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', waitForLegacy);
  } else waitForLegacy();
})();
