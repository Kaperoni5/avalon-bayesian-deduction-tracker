(() => {
  const API = 'http://127.0.0.1:5000';
  const ME  = 'S3ccNoBleedingOrClogging';

  // seat order: index 0 = seat 1, index 1 = seat 10, index 2 = seat 9 ... index 9 = seat 2
  function seatNumber(i) {
    if (i === 0) return 1;
    return 11 - i;
  }
  // get name at a given seat number
  function nameAtSeat(seat) {
    const idx = state.names.findIndex((_, i) => seatNumber(i) === seat);
    return idx !== -1 ? state.names[idx] : null;
  }
  // sorted indices by seat number 1..10
  function sortedIndices() {
    return [0,9,8,7,6,5,4,3,2,1]; // seat 1,2,3,...10
  }

  let state = {
    names: [],
    activePovs: new Set(),
    meIsRes: false,
    selectedReader: null,
    softConstraints: {},
    hardConstraints: [],
    summary: null,
    expandedPlayers: new Set(),
    // hard info modal state
    modal: null,  // 'mission' | 'claim' | 'card'
    missionTeam: new Set(),
    cardCarder: null,
    cardTarget: null,
  };

  // ── seat/name resolution ───────────────────────────────────────────────────
  function resolvePlayer(token) {
    token = String(token).trim();
    const n = parseInt(token);
    if (!isNaN(n)) {
      const name = nameAtSeat(n === 0 ? 10 : n);
      if (name) return name;
    }
    return token;
  }
  function resolvePlayersInConstraint(obj) {
    if (!obj || typeof obj !== 'object') return obj;
    const o = { ...obj };
    if (o.player) o.player = resolvePlayer(o.player);
    if (o.players) o.players = o.players.map(resolvePlayer);
    if (o.constraint) o.constraint = resolvePlayersInConstraint(o.constraint);
    if (o.antecedent) o.antecedent = resolvePlayersInConstraint(o.antecedent);
    if (o.consequent) o.consequent = resolvePlayersInConstraint(o.consequent);
    if (o.constraints) o.constraints = o.constraints.map(resolvePlayersInConstraint);
    return o;
  }

  // ── api ────────────────────────────────────────────────────────────────────
  async function api(method, path, body) {
    try {
      const res = await fetch(API + path, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      return await res.json();
    } catch (e) {
      console.error('Avalon API error:', e);
      return null;
    }
  }

  async function addHard(constraint, text, label) {
    label = label || `hard_${Date.now()}`;
    const data = await api('POST', '/add_hard', { label, constraint });
    if (!data || data.error) { alert(data?.error || 'Server error'); return false; }
    state.hardConstraints.push({ label, text });
    renderHardConstraints();
    await refreshSummary();
    return true;
  }

  async function refreshSummary() {
    const povArr = [...state.activePovs];
    if (povArr.length === 0) {
      state.summary = await api('GET', '/summary');
    } else if (povArr.length === 1) {
      state.summary = await api('GET', `/summary?pov=${encodeURIComponent(povArr[0])}`);
    } else {
      const results = await Promise.all(povArr.map(p =>
        api('GET', `/summary?pov=${encodeURIComponent(p)}`)
      ));
      const base = JSON.parse(JSON.stringify(results[0]));
      base.world_count = Math.min(...results.map(r => r.world_count));
      for (const name of state.names) {
        const avg = results.reduce((s,r) => s + (r.players[name]?.spy_prob||0), 0) / results.length;
        base.players[name].spy_prob = avg;
        base.players[name].alignment = avg>0.66?'Spy':avg<0.34?'Res':'Unsure';
      }
      state.summary = base;
    }
    renderAllPlayers();
  }

  // ── quick read ─────────────────────────────────────────────────────────────
  async function logRead(reader, target, alignment) {
    const label = `${reader}_reads_${target}_${alignment}_${Date.now()}`;
    const text  = `${reader} ${alignment==='Spy'?'spy':'res'} ${target}`;
    const data  = await api('POST', '/add_soft', {
      player: reader, label,
      constraint: { type:'IsAlignment', player:target, alignment }
    });
    if (!data || data.error) { alert(data?.error||'Server error'); return; }
    state.softConstraints[reader].push({ label, text });
    const div = document.querySelector(`.av-player[data-name="${CSS.escape(reader)}"]`);
    if (div) renderDropdown(div, reader);
    clearSelection();
    await refreshSummary();
  }

  // ── selection ──────────────────────────────────────────────────────────────
  function selectReader(name) {
    state.selectedReader = name;
    document.querySelectorAll('.av-player').forEach(d =>
      d.classList.toggle('av-selected', d.dataset.name === name));
    renderAllPlayers();
  }
  function clearSelection() {
    state.selectedReader = null;
    document.querySelectorAll('.av-player').forEach(d => d.classList.remove('av-selected'));
    renderAllPlayers();
  }

  // ── build panel ────────────────────────────────────────────────────────────
  function buildPanel() {
    const panel = document.createElement('div');
    panel.id = 'avalon-tracker';
    panel.innerHTML = `
      <div id="avalon-header">
        <span id="avalon-title">⚔ Avalon</span>
        <div id="avalon-header-right">
          <label id="avalon-me-res-wrap">
            <input type="checkbox" id="avalon-me-res"> Me=Res
          </label>
          <span id="avalon-minimize">−</span>
        </div>
      </div>
      <div id="avalon-body">
        <div id="avalon-init-form">
          <div style="font-size:11px;color:#a0c4ff;margin-bottom:4px;">Detected players:</div>
          <div id="avalon-detected" style="font-size:11px;color:#aaa;padding:4px 0;"></div>
          <button id="avalon-init-btn">Start Game</button>
        </div>
        <div id="avalon-game" style="display:none;">
          <div id="avalon-hard-btns">
            <button class="av-hard-action-btn" id="btn-mission">Mission</button>
            <button class="av-hard-action-btn" id="btn-claim">Claim</button>
            <button class="av-hard-action-btn" id="btn-card">Card</button>
          </div>
          <div id="avalon-hard-list"></div>
          <div id="avalon-players"></div>
        </div>
      </div>
      <div id="avalon-modal" style="display:none;"></div>
    `;
    document.body.appendChild(panel);
    makeDraggable(panel, document.getElementById('avalon-header'));
    bindHeaderEvents();
  }

  // ── header events ──────────────────────────────────────────────────────────
  function bindHeaderEvents() {
    document.getElementById('avalon-minimize').addEventListener('click', () => {
      const body = document.getElementById('avalon-body');
      body.classList.toggle('hidden');
      document.getElementById('avalon-minimize').textContent =
        body.classList.contains('hidden') ? '+' : '−';
    });

    function detectNames() {
      return [...document.querySelectorAll('p.username-p')]
        .map(p => p.textContent.trim()).filter(Boolean);
    }
    function updateDetected() {
      const names = detectNames();
      const el  = document.getElementById('avalon-detected');
      const btn = document.getElementById('avalon-init-btn');
      if (names.length === 10) {
        // show in seat order
        const ordered = [0,1,2,3,4,5,6,7,8,9].sort((a,b)=>seatNumber(a)-seatNumber(b));
        el.innerHTML = ordered.map(i => `<div>${seatNumber(i)}. ${names[i]}</div>`).join('');
        btn.disabled = false;
      } else {
        el.textContent = names.length===0
          ? 'No players found — join a game first.'
          : `Found ${names.length}/10 players...`;
        btn.disabled = true;
      }
    }
    updateDetected();
    setInterval(updateDetected, 2000);

    document.getElementById('avalon-init-btn').addEventListener('click', async () => {
      const names = detectNames();
      if (names.length !== 10) { alert('Need exactly 10 players'); return; }
      const data = await api('POST', '/init', { names });
      if (!data) return;
      state.names = names;
      state.softConstraints = Object.fromEntries(names.map(n=>[n,[]]));
      state.hardConstraints = [];
      state.activePovs = new Set();
      state.meIsRes = false;
      state.selectedReader = null;
      state.expandedPlayers = new Set();
      document.getElementById('avalon-init-form').style.display = 'none';
      document.getElementById('avalon-game').style.display = 'block';
      buildPlayerRows();
      bindHardInfoButtons();
      await refreshSummary();
    });

    document.getElementById('avalon-me-res').addEventListener('change', async (e) => {
      state.meIsRes = e.target.checked;
      const label = '__me_is_res__';
      if (state.meIsRes) {
        await addHard({ type:'IsAlignment', player:ME, alignment:'Res' }, `${ME} is Res (me)`, label);
      } else {
        await api('DELETE', '/remove_hard', { label });
        state.hardConstraints = state.hardConstraints.filter(c=>c.label!==label);
        renderHardConstraints();
        await refreshSummary();
      }
    });
  }

  // ── hard info buttons ──────────────────────────────────────────────────────
  function bindHardInfoButtons() {
    document.getElementById('btn-mission').addEventListener('click', () => openModal('mission'));
    document.getElementById('btn-claim').addEventListener('click',   () => openModal('claim'));
    document.getElementById('btn-card').addEventListener('click',    () => openModal('card'));
  }

  function openModal(type) {
    state.modal = type;
    state.missionTeam = new Set();
    state.cardCarder = null;
    state.cardTarget = null;
    const modal = document.getElementById('avalon-modal');
    modal.style.display = 'block';
    modal.innerHTML = buildModalHTML(type);
    bindModalEvents(type);
  }

  function closeModal() {
    state.modal = null;
    document.getElementById('avalon-modal').style.display = 'none';
  }

  function buildModalHTML(type) {
    const playerButtons = sortedIndices().map(i => {
      const name = state.names[i];
      const seat = seatNumber(i);
      return `<button class="av-modal-player" data-name="${name}">${seat}. ${name}</button>`;
    }).join('');

    if (type === 'mission') return `
      <div class="av-modal-title">Mission Result</div>
      <div class="av-modal-hint">Click players who went on mission</div>
      <div class="av-modal-players">${playerButtons}</div>
      <div class="av-modal-row">
        <label style="font-size:11px;color:#aaa;">Fails:</label>
        <select id="modal-fails" class="av-modal-select">
          <option>0</option><option>1</option><option>2</option>
          <option>3</option><option>4</option><option>5</option>
        </select>
      </div>
      <div class="av-modal-row">
        <input type="checkbox" id="modal-crit"> 
        <label for="modal-crit" style="font-size:11px;color:#aaa;">Critical pass (≥4 Res)</label>
      </div>
      <div class="av-modal-row">
        <button class="av-modal-confirm">Confirm</button>
        <button class="av-modal-cancel">Cancel</button>
      </div>
    `;

    if (type === 'claim') return `
      <div class="av-modal-title">Role Claim</div>
      <div class="av-modal-hint">Click all players claiming the same role</div>
      <div class="av-modal-players">${playerButtons}</div>
      <div class="av-modal-row">
        <label style="font-size:11px;color:#aaa;">Role:</label>
        <select id="modal-role" class="av-modal-select">
          <option>Percival</option><option>Lover</option>
        </select>
      </div>
      <div class="av-modal-row">
        <button class="av-modal-confirm">Confirm</button>
        <button class="av-modal-cancel">Cancel</button>
      </div>
    `;

    if (type === 'card') return `
      <div class="av-modal-title">Card</div>
      <div class="av-modal-hint">Click the player who used the card</div>
      <div class="av-modal-players" id="modal-carder-players">${playerButtons}</div>
      <div id="modal-card-step2" style="display:none;">
        <div class="av-modal-hint">Now click who they investigated</div>
        <div class="av-modal-players" id="modal-target-players">${playerButtons}</div>
        <div class="av-modal-row">
          <label style="font-size:11px;color:#aaa;">Saw:</label>
          <select id="modal-card-result" class="av-modal-select">
            <option>Spy</option><option>Res</option>
          </select>
        </div>
        <div class="av-modal-row">
          <button class="av-modal-confirm">Confirm</button>
          <button class="av-modal-cancel">Cancel</button>
        </div>
      </div>
    `;
  }

  function bindModalEvents(type) {
    const modal = document.getElementById('avalon-modal');
    modal.querySelector('.av-modal-cancel')?.addEventListener('click', closeModal);

    if (type === 'mission') {
      modal.querySelectorAll('.av-modal-player').forEach(btn => {
        btn.addEventListener('click', () => {
          const name = btn.dataset.name;
          if (state.missionTeam.has(name)) { state.missionTeam.delete(name); btn.classList.remove('active'); }
          else { state.missionTeam.add(name); btn.classList.add('active'); }
        });
      });
      modal.querySelector('.av-modal-confirm').addEventListener('click', async () => {
        const team = [...state.missionTeam];
        const fails = parseInt(modal.querySelector('#modal-fails').value);
        if (team.length === 0) { alert('Select at least one player'); return; }
        const crit = modal.querySelector('#modal-crit').checked;
        if (fails > 0) {
          const text = `Mission: ≥${fails} spy among [${team.join(', ')}]`;
          await addHard({ type:'AtLeastXAlignment', players:team, x:fails, alignment:'Spy' }, text);
        } else {
          const text = `Mission passed: 0 spy among [${team.join(', ')}]`;
          await addHard({ type:'AtLeastXAlignment', players:team, x:team.length, alignment:'Res' }, text);
        }
        if (crit) {
          const text = `Critical pass: ≥4 Res among [${team.join(', ')}]`;
          await addHard({ type:'AtLeastXAlignment', players:team, x:4, alignment:'Res' }, text);
        }
        closeModal();
      });
    }

    if (type === 'claim') {
      modal.querySelectorAll('.av-modal-player').forEach(btn => {
        btn.addEventListener('click', () => {
          const name = btn.dataset.name;
          if (state.missionTeam.has(name)) { state.missionTeam.delete(name); btn.classList.remove('active'); }
          else { state.missionTeam.add(name); btn.classList.add('active'); }
        });
      });
      modal.querySelector('.av-modal-confirm').addEventListener('click', async () => {
        const claimants = [...state.missionTeam];
        const role = modal.querySelector('#modal-role').value;
        if (claimants.length < 1) { alert('Select at least 1 claimant'); return; }
        // exactly one is real, rest are spies
        const text1 = `Claim: exactly 1 ${role} among [${claimants.join(', ')}]`;
        await addHard({ type:'ExactlyOneIs', players:claimants, role }, text1);
        if (claimants.length > 1) {
          const spyCount = claimants.length - 1;
          const text2 = `Claim: ≥${spyCount} spy among claimants [${claimants.join(', ')}]`;
          await addHard({ type:'AtLeastXAlignment', players:claimants, x:spyCount, alignment:'Spy' }, text2);
        }
        closeModal();
      });
    }

    if (type === 'card') {
      // step 1: pick carder
      modal.querySelectorAll('#modal-carder-players .av-modal-player').forEach(btn => {
        btn.addEventListener('click', () => {
          state.cardCarder = btn.dataset.name;
          modal.querySelectorAll('#modal-carder-players .av-modal-player')
            .forEach(b => b.classList.toggle('active', b.dataset.name === state.cardCarder));
          modal.querySelector('#modal-card-step2').style.display = 'block';
          // bind cancel now that step2 is visible
          modal.querySelector('.av-modal-cancel').addEventListener('click', closeModal);
        });
      });
      // step 2: pick target + result
      modal.querySelectorAll('#modal-target-players .av-modal-player').forEach(btn => {
        btn.addEventListener('click', () => {
          state.cardTarget = btn.dataset.name;
          modal.querySelectorAll('#modal-target-players .av-modal-player')
            .forEach(b => b.classList.toggle('active', b.dataset.name === state.cardTarget));
        });
      });
      modal.querySelector('.av-modal-confirm').addEventListener('click', async () => {
        if (!state.cardCarder || !state.cardTarget) { alert('Select carder and target'); return; }
        const result = modal.querySelector('#modal-card-result').value;
        const carder = state.cardCarder, target = state.cardTarget;
        const opposite = result === 'Spy' ? 'Res' : 'Spy';
        // Res never lie on card: if target is NOT what carder claimed, carder must be Spy
        const text = `Card: ${carder} says ${target} is ${result}`;
        await addHard({
          type: 'Implies',
          antecedent: { type:'IsAlignment', player:target, alignment:opposite },
          consequent: { type:'IsAlignment', player:carder, alignment:'Spy' }
        }, text);
        closeModal();
      });
    }
  }

  // ── render hard constraints list ───────────────────────────────────────────
  function renderHardConstraints() {
    const el = document.getElementById('avalon-hard-list');
    if (!el) return;
    el.innerHTML = '';
    state.hardConstraints.forEach(({ label, text }) => {
      const row = document.createElement('div');
      row.className = 'av-constraint-row';
      row.innerHTML = `
        <span class="av-constraint-text" title="${text}">🔒 ${text}</span>
        <button class="av-delete-btn">×</button>
      `;
      row.querySelector('.av-delete-btn').addEventListener('click', async () => {
        const data = await api('DELETE', '/remove_hard', { label });
        if (data?.error) { alert(data.error); return; }
        state.hardConstraints = state.hardConstraints.filter(c=>c.label!==label);
        renderHardConstraints();
        await refreshSummary();
      });
      el.appendChild(row);
    });
  }

  // ── build player rows ──────────────────────────────────────────────────────
  function buildPlayerRows() {
    const container = document.getElementById('avalon-players');
    container.innerHTML = '';
    // display in seat order 1,2,3...10
    sortedIndices().forEach(i => {
      const name = state.names[i];
      const seat = seatNumber(i);
      const div  = document.createElement('div');
      div.className  = 'av-player';
      div.dataset.name = name;
      div.dataset.seat = seat;
      div.innerHTML = `
        <div class="av-player-top">
          <span class="av-seat">${seat}</span>
          <span class="av-name" title="${name}">${name}</span>
          <div class="av-bar-wrap"><div class="av-bar" style="width:50%"></div></div>
          <span class="av-spy-prob">50%</span>
          <div class="av-read-btns" style="display:none;">
            <button class="av-spy-btn">S</button>
            <button class="av-res-btn">R</button>
          </div>
          <button class="av-pov-btn" title="Toggle POV">👁</button>
          <button class="av-expand-btn">▸</button>
        </div>
        <div class="av-dropdown" style="display:none;">
          <div class="av-probs"></div>
          <div class="av-constraints-list"></div>
          <div class="av-custom-form" style="display:none;">
            <input class="av-custom-input" type="text" placeholder='e.g. IsAlignment(3,"Spy")'/>
            <div class="av-input-form-row">
              <button class="av-submit-btn">Add</button>
              <button class="av-cancel-btn">Cancel</button>
            </div>
          </div>
          <button class="av-add-btn">+ custom constraint</button>
        </div>
      `;
      container.appendChild(div);
      bindPlayerEvents(div, name);
    });
  }

  function bindPlayerEvents(div, name) {
    div.querySelector('.av-player-top').addEventListener('click', e => {
      if (e.target.closest('button')) return;
      if (state.selectedReader === name) clearSelection();
      else selectReader(name);
    });
    div.querySelector('.av-spy-btn').addEventListener('click', e => {
      e.stopPropagation();
      if (state.selectedReader && state.selectedReader !== name)
        logRead(state.selectedReader, name, 'Spy');
    });
    div.querySelector('.av-res-btn').addEventListener('click', e => {
      e.stopPropagation();
      if (state.selectedReader && state.selectedReader !== name)
        logRead(state.selectedReader, name, 'Res');
    });
    div.querySelector('.av-pov-btn').addEventListener('click', e => {
      e.stopPropagation();
      if (state.activePovs.has(name)) { state.activePovs.delete(name); div.querySelector('.av-pov-btn').classList.remove('active'); }
      else { state.activePovs.add(name); div.querySelector('.av-pov-btn').classList.add('active'); }
      refreshSummary();
    });
    div.querySelector('.av-expand-btn').addEventListener('click', e => {
      e.stopPropagation();
      const dd   = div.querySelector('.av-dropdown');
      const open = dd.style.display !== 'none';
      dd.style.display = open ? 'none' : 'block';
      div.querySelector('.av-expand-btn').textContent = open ? '▸' : '▾';
      if (!open) { state.expandedPlayers.add(name); renderDropdown(div, name); }
      else state.expandedPlayers.delete(name);
    });
    div.querySelector('.av-add-btn').addEventListener('click', () => {
      div.querySelector('.av-custom-form').style.display = 'block';
      div.querySelector('.av-add-btn').style.display = 'none';
      div.querySelector('.av-custom-input').focus();
    });
    div.querySelector('.av-cancel-btn').addEventListener('click', () => {
      div.querySelector('.av-custom-form').style.display = 'none';
      div.querySelector('.av-add-btn').style.display = 'block';
      div.querySelector('.av-custom-input').value = '';
    });
    div.querySelector('.av-submit-btn').addEventListener('click', async () => {
      const input = div.querySelector('.av-custom-input');
      const text  = input.value.trim();
      if (!text) return;
      let constraint;
      try { constraint = resolvePlayersInConstraint(parseConstraintText(text)); }
      catch (ex) { alert('Parse error: ' + ex.message); return; }
      const label = `${name}_custom_${Date.now()}`;
      const data  = await api('POST', '/add_soft', { player:name, label, constraint });
      if (!data || data.error) { alert(data?.error||'Server error'); return; }
      state.softConstraints[name].push({ label, text });
      input.value = '';
      div.querySelector('.av-custom-form').style.display = 'none';
      div.querySelector('.av-add-btn').style.display = 'block';
      renderDropdown(div, name);
      await refreshSummary();
    });
  }

  // ── render all players ─────────────────────────────────────────────────────
  function renderAllPlayers() {
    if (!state.summary) return;
    state.names.forEach(name => {
      const div  = document.querySelector(`.av-player[data-name="${CSS.escape(name)}"]`);
      if (!div) return;
      const info = state.summary.players[name];
      if (!info) return;
      const { spy_prob, alignment } = info;
      div.querySelector('.av-bar').style.width = (spy_prob*100).toFixed(1)+'%';
      div.querySelector('.av-spy-prob').textContent = (spy_prob*100).toFixed(0)+'%';
      div.classList.remove('av-sure-res','av-sure-spy','av-unsure','av-res','av-spy');
      if (alignment==='Res')      div.classList.add('av-sure-res','av-res');
      else if (alignment==='Spy') div.classList.add('av-sure-spy','av-spy');
      else                        div.classList.add('av-unsure');
      const readBtns = div.querySelector('.av-read-btns');
      readBtns.style.display =
        (state.selectedReader && state.selectedReader !== name) ? 'flex' : 'none';
      if (state.expandedPlayers.has(name)) renderDropdown(div, name);
    });
  }

  // ── render dropdown ────────────────────────────────────────────────────────
  function renderDropdown(div, name) {
    const probsEl = div.querySelector('.av-probs');
    if (state.summary?.players[name]) {
      const { spy_prob } = state.summary.players[name];
      probsEl.innerHTML =
        `<div class="av-prob-row"><span>Spy</span><span>${(spy_prob*100).toFixed(1)}%</span></div>` +
        `<div class="av-prob-row"><span>Res</span><span>${((1-spy_prob)*100).toFixed(1)}%</span></div>`;
    }
    const listEl = div.querySelector('.av-constraints-list');
    listEl.innerHTML = '';
    state.softConstraints[name].forEach(({ label, text }) => {
      const row = document.createElement('div');
      row.className = 'av-constraint-row';
      row.innerHTML = `<span class="av-constraint-text" title="${text}">${text}</span><button class="av-delete-btn">×</button>`;
      row.querySelector('.av-delete-btn').addEventListener('click', async () => {
        const data = await api('DELETE', '/remove_soft', { player:name, label });
        if (data?.error) { alert(data.error); return; }
        state.softConstraints[name] = state.softConstraints[name].filter(c=>c.label!==label);
        renderDropdown(div, name);
        await refreshSummary();
      });
      listEl.appendChild(row);
    });
  }

  // ── constraint parser ──────────────────────────────────────────────────────
  function parseConstraintText(text) {
    try { const p=JSON.parse(text); if(p.type) return p; } catch(_) {}
    function parseCall(s) {
      s=s.trim();
      const m=s.match(/^(\w+)\((.+)\)$/s);
      if(!m) throw new Error(`Cannot parse: ${s}`);
      const fn=m[1], args=splitArgs(m[2]);
      if(fn==='IsRole')            return {type:'IsRole',player:unquote(args[0]),role:unquote(args[1])};
      if(fn==='IsAlignment')       return {type:'IsAlignment',player:unquote(args[0]),alignment:unquote(args[1])};
      if(fn==='AtLeastXAlignment') return {type:'AtLeastXAlignment',players:parseList(args[0]),x:parseInt(args[1]),alignment:unquote(args[2])};
      if(fn==='ExactlyOneIs')      return {type:'ExactlyOneIs',players:parseList(args[0]),role:unquote(args[1])};
      if(fn==='Not')               return {type:'Not',constraint:parseCall(args[0])};
      if(fn==='Implies')           return {type:'Implies',antecedent:parseCall(args[0]),consequent:parseCall(args[1])};
      if(fn==='Or')                return {type:'Or',constraints:args.map(parseCall)};
      if(fn==='And')               return {type:'And',constraints:args.map(parseCall)};
      throw new Error(`Unknown function: ${fn}`);
    }
    function unquote(s){return s.trim().replace(/^["']|["']$/g,'');}
    function parseList(s){return s.trim().replace(/^\[|\]$/g,'').split(',').map(unquote);}
    function splitArgs(s){
      const a=[];let d=0,c='';
      for(const ch of s){
        if(ch==='('||ch==='[')d++;else if(ch===')'||ch===']')d--;
        if(ch===','&&d===0){a.push(c.trim());c='';}else c+=ch;
      }
      if(c.trim())a.push(c.trim());return a;
    }
    return parseCall(text);
  }

  // ── draggable ──────────────────────────────────────────────────────────────
  function makeDraggable(el, handle) {
    let ox=0,oy=0;
    handle.addEventListener('mousedown', e=>{
      e.preventDefault();
      ox=e.clientX-el.getBoundingClientRect().left;
      oy=e.clientY-el.getBoundingClientRect().top;
      const move=e=>{el.style.left=e.clientX-ox+'px';el.style.top=e.clientY-oy+'px';el.style.bottom='auto';el.style.right='auto';};
      const up=()=>{document.removeEventListener('mousemove',move);document.removeEventListener('mouseup',up);};
      document.addEventListener('mousemove',move);
      document.addEventListener('mouseup',up);
    });
  }

  buildPanel();
})();
