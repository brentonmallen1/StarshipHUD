{
  const $ = (i) => document.getElementById(i),
    calm = matchMedia('(prefers-reduced-motion: reduce)');
  const press = (box, b) =>
    box.querySelectorAll('[aria-pressed]').forEach((x) => x.setAttribute('aria-pressed', x === b));
  const on = (id, f) =>
    $(id).addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b && !b.disabled) f(b);
    });
  const LAY = {
    'c-guns': {
      r: 1.8969,
      w: [
        ['title', 'title', 0.0, 0.0, 100.0, 7.66, 24, 2],
        ['radar', 'radar', 0.0, 9.72, 53.65, 90.28, 13, 19],
        ['posture_display', 'posture_display', 54.74, 9.72, 45.26, 31.96, 11, 7],
        ['asset_display', 'asset_display', 54.74, 43.74, 45.26, 27.1, 11, 6],
        ['asset_display-2', 'asset_display', 54.74, 72.9, 45.26, 27.1, 11, 6],
      ],
    },
    'c-engine': {
      r: 1.8969,
      w: [
        ['title', 'title', 0.0, 0.0, 100.0, 7.66, 24, 2],
        ['arc_gauge', 'arc_gauge', 0.0, 9.72, 24.22, 31.96, 6, 7],
        ['health_bar', 'health_bar', 25.31, 9.72, 36.8, 12.52, 9, 3],
        ['task_queue', 'task_queue', 63.2, 9.72, 36.8, 90.28, 9, 19],
        ['waveform', 'waveform', 25.31, 24.3, 36.8, 17.38, 9, 4],
        ['system_dependencies', 'system_dependencies', 0.0, 43.74, 62.11, 56.26, 15, 12],
      ],
    },
    hero: {
      r: 1.8969,
      w: [
        ['title', 'title', 0.0, 0.0, 100.0, 7.66, 24, 2],
        ['power', 'arc_gauge', 0.0, 9.72, 24.22, 31.96, 6, 7],
        ['map', 'system_dependencies', 25.31, 9.72, 49.46, 61.12, 12, 13],
        ['shields', 'health_bar', 75.85, 9.72, 24.15, 27.1, 6, 6],
        ['engines', 'number_display', 75.85, 38.88, 24.15, 31.96, 6, 7],
        ['ring', 'shield_display', 0.0, 43.74, 24.22, 56.26, 6, 12],
        ['wave', 'waveform', 25.31, 72.9, 49.46, 27.1, 12, 6],
        ['air', 'status_display', 75.85, 72.9, 24.15, 27.1, 6, 6],
      ],
    },
    'c-freight': {
      r: 1.8969,
      w: [
        ['title', 'title', 0.0, 0.0, 100.0, 7.66, 24, 2],
        ['cargo_bay', 'cargo_bay', 0.0, 9.72, 57.92, 90.28, 14, 19],
        ['posture_display', 'posture_display', 59.01, 9.72, 40.99, 22.24, 10, 5],
        ['ticks', 'ticks', 59.01, 34.02, 40.99, 17.38, 10, 4],
        ['ship_log', 'ship_log', 59.01, 53.46, 40.99, 46.54, 10, 10],
      ],
    },
    'g-mystery': {
      r: 1.8969,
      w: [
        ['notes', 'notes', 0.0, 0.0, 41.07, 56.26, 10, 12],
        ['scene_clocks', 'scene_clocks', 42.16, 0.0, 57.84, 36.82, 14, 8],
        ['contact_tracker', 'contact_tracker', 42.16, 38.88, 57.84, 61.12, 14, 13],
        ['soundboard', 'soundboard', 0.0, 58.32, 41.07, 41.68, 10, 9],
      ],
    },
    'g-battle': {
      r: 1.8969,
      w: [
        ['turn_order', 'turn_order', 0.0, 0.0, 41.07, 61.12, 10, 13],
        ['posture_display', 'posture_display', 42.16, 0.0, 57.84, 31.96, 14, 7],
        ['system_status_overview', 'system_status_overview', 42.16, 34.02, 57.84, 36.82, 14, 8],
        ['quick_scenarios', 'quick_scenarios', 0.0, 63.18, 41.07, 36.82, 10, 8],
        ['countdown_timer', 'countdown_timer', 42.16, 72.9, 28.34, 27.1, 7, 6],
        ['scene_clocks', 'scene_clocks', 71.58, 72.9, 28.42, 27.1, 7, 6],
      ],
    },
    'g-long': {
      r: 1.8969,
      w: [
        ['crew_status', 'crew_status', 0.0, 0.0, 45.26, 75.7, 11, 16],
        ['task_queue', 'task_queue', 46.35, 0.0, 53.65, 65.98, 13, 14],
        ['scene_clocks', 'scene_clocks', 46.35, 68.04, 28.42, 31.96, 7, 7],
        ['countdown_timer', 'countdown_timer', 75.85, 68.04, 24.15, 31.96, 6, 7],
        ['ticks', 'ticks', 0.0, 77.76, 45.26, 22.24, 11, 5],
      ],
    },
  };
  const pos = (w) => `left:${w[2]}%;top:${w[3]}%;width:${w[4]}%;height:${w[5]}%`;
  const ST = { ok: ['Operational', '--ok'], low: ['Degraded', '--warn'], out: ['Critical', '--crit'] };
  const states = (names, cur, dis) =>
    Object.entries(ST)
      .map(
        ([k, v], i) =>
          `<button data-s="${k}" style="--c:var(${v[1]})" aria-pressed="${k === cur}"${dis && k !== 'ok' ? ' disabled' : ''}><i class="sh ${k}"></i>${names ? names[i] : v[0]}</button>`,
      )
      .join('');
  const hit = (el) => {
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
  };
  const NAME = {
    title: 'Title',
    arc_gauge: 'Arc Gauge',
    health_bar: 'Health Bar',
    number_display: 'Number Display',
    status_display: 'Status Display',
    waveform: 'Waveform',
    shield_display: 'Shield Display',
    system_dependencies: 'System Dependencies',
    system_status_overview: 'System Status Overview',
    ship_overview: 'Ship Overview',
    crew_status: 'Crew Status',
    holomap: 'Holomap',
    cargo_bay: 'Cargo Bay',
    asset_display: 'Asset Display',
    posture_display: 'Posture & ROE',
    data_table: 'Data Table',
    radar: 'Radar',
    contact_tracker: 'Contact Tracker',
    transmission_console: 'Transmission Console',
    alert_feed: 'Alert Feed',
    ship_log: 'Ship Log',
    task_queue: 'Task Queue',
    turn_order: 'Turn Order',
    quick_scenarios: 'Quick Scenarios',
    scene_clocks: 'Scene Clocks',
    soundboard: 'Soundboard',
    countdown_timer: 'Timers',
    notes: 'Notes',
    ticks: 'Ticks',
    radar_ping: 'Radar Ping',
    pulse: 'Pulse',
    scan_line: 'Scan Line',
    phase_bars: 'Phase Bars',
    gif_display: 'GIF Display',
    divider: 'Divider',
    spacer: 'Spacer',
  };
  const nm = (t) => NAME[t].replace('&', '&amp;');

  // Hero: one real console, photographed at three power levels
  const H = LAY.hero;
  $('hb').style.aspectRatio = H.r;
  $('hb').innerHTML = H.w
    .map(
      (w) =>
        `<div class="${{ title: 't', map: 'm', wave: 'w', ring: 'g' }[w[0]] || ''}" style="${pos(w)}"><img data-n="${w[0]}" src="img/hero-${w[0]}.webp" alt="${nm(w[1])}"></div>`,
    )
    .join('');
  $('hp').innerHTML = states(['Full', 'Low', 'Failing'], 'ok');
  const say = {
    ok: 'Change the power level to see the consoles respond.',
    low: 'Low power degrades every system on the grid.',
    out: 'The power grid fails, and so does everything it feeds. Every console shows it within a second.',
  };
  $('hr').textContent = say.ok;
  on('hp', (b) => {
    const s = b.dataset.s;
    press($('hp'), b);
    $('hr').textContent = say[s];
    $('hb')
      .querySelectorAll('img')
      .forEach((im, i) => {
        if (im.dataset.n !== 'title')
          setTimeout(
            () => {
              im.src = `img/hero-${im.dataset.n}${s === 'ok' ? '' : '-' + s}.webp`;
              hit(im);
            },
            calm.matches ? 0 : i * 80,
          );
      });
  });
  addEventListener('load', () =>
    ['low', 'out'].forEach((s) => H.w.forEach((w) => (new Image().src = `img/hero-${w[0]}-${s}.webp`))),
  );

  // How it plays: actions here are ones the app gives each side
  const im = (n, a) => `<img src="img/${n}.webp" alt="${a}">`;
  const P = [
    [
      'Power failure',
      ['System', 'Power grid: Critical'],
      'Damage one system. Everything that depends on it follows.',
      [
        ['hero-engines-out', 'Engines, critical'],
        ['hero-shields-out', 'Shields, critical'],
        ['hero-wave-out', 'Comms signal, noisy'],
      ],
      [['c-engine-task_queue', 'Task queue with repair jobs']],
      ['Claim a repair before its time runs out', 'Decide which system matters most'],
    ],
    [
      'Unknown ship',
      ['Sensor contact', 'Raider: Revealed'],
      'Place a contact ahead of time. Reveal it when the scene needs it.',
      [['c-guns-radar', 'Radar with a raider approaching']],
      [
        ['c-guns-asset_display-2', 'Torpedo bay controls'],
        ['c-guns-posture_display', 'Ship alert condition'],
      ],
      ['Mark it as friend or threat', 'Change the alert condition', 'Arm the torpedoes, and maybe fire'],
    ],
    [
      'Distress call',
      ['Transmission', 'Outpost Sigma: Sent'],
      'Write the message before the session. Send it at the right moment.',
      [['l-d-transmission_console', 'Distress call from Outpost Sigma']],
      [['g-mystery-contact_tracker', 'List of known contacts']],
      ['Decrypt it, if it is encrypted', 'Check who they have met before', 'Answer the call, or keep flying'],
    ],
  ];
  $('pt').innerHTML = P.map((p, i) => `<button data-i="${i}" aria-pressed="${!i}">${p[0]}</button>`).join('');
  const turn = (i) => {
    const [, a, why, see, can, acts] = P[i];
    $('pv').innerHTML =
      `<div><h3>The GM acts</h3><div class="act"><small>${a[0]}</small><b>${a[1]}</b></div><p>${why}</p></div><div><h3>The consoles show it</h3><div class="${see.length > 1 ? 'see' : ''}">${see.map((x) => im(...x)).join('')}</div></div><div><h3>The players respond</h3>${can.map((x) => im(...x)).join('')}<ul>${acts.map((x) => `<li>${x}</li>`).join('')}</ul></div>`;
  };
  on('pt', (b) => {
    press($('pt'), b);
    turn(+b.dataset.i);
  });
  turn(0);

  // Turn order: one player's console at four moments of a round
  const TO = [
    ['Waiting', 't-wait', 'Two turns to go. The tab opens to show who acts now and who comes next.'],
    ['On deck', 'd-turn-pl-0', 'The tab turns yellow when the gunner is next, so there is time to plan.'],
    ['Your turn', 'd-turn-pl-1', 'The tab fills with color. The gunner can act.'],
    ['Whole lineup', 't-list', 'Everyone in the round. Players tap their own name once, so the tab knows who they are.'],
  ];
  $('tt').innerHTML = TO.map((t, i) => `<button data-i="${i}" aria-pressed="${!i}">${t[0]}</button>`).join('');
  $('tv').innerHTML = TO.map(([, n], i) => `<img class="${i ? 'off' : ''}" loading="lazy" src="img/${n}.webp" alt="">`).join('');
  let shown = 0;
  const moment = (i) => {
    const pics = [...$('tv').children];
    shown = i;
    $('ti').textContent = TO[i][2];
    // The old picture stays until the new one can be drawn, so the screen is never empty. The last click wins
    pics[i]
      .decode()
      .catch(() => {})
      .then(
        () =>
          shown === i &&
          pics.forEach((x, j) => {
            x.classList.toggle('off', j !== i);
            x.alt = j === i ? `The gunner's console. ${TO[i][2]}` : '';
          }),
      );
  };
  on('tt', (b) => {
    press($('tt'), b);
    moment(+b.dataset.i);
  });
  moment(0);

  // Hands-on work: tries come from the app's difficulty settings
  const MG = [
    [
      'easy',
      'Piece together a message',
      'Encrypted message, easy',
      'The transmission arrived in fragments. Put them back in order to read it.',
      'Drag and drop',
      '5 before the message locks',
      'You write the message and set how hard it is to decrypt.',
      'transmission-console',
    ],
    [
      'medium',
      'Track a hopping signal',
      'Encrypted message, medium',
      'The sender keeps changing frequency. Stay on the signal long enough to decrypt it.',
      'Arrow keys',
      '3 before the message locks',
      'You write the message and set how hard it is to decrypt.',
      'transmission-console',
    ],
    [
      'hard',
      'Tune the receiver',
      'Encrypted message, hard',
      'The signal is buried in noise. Adjust rotation, gain and filter until it is clear, then hold it.',
      'Sliders',
      '2 before the message locks',
      'You write the message and set how hard it is to decrypt.',
      'transmission-console',
    ],
    [
      'cargo',
      'Load the hold',
      'Cargo',
      'Space is limited and every item has its own shape. Turn and move the cargo to fit it aboard.',
      'Mouse, and R to rotate',
      '',
      'You set the size of the hold and what needs to go in it.',
      'cargo-bay',
    ],
  ];
  $('mt').innerHTML = MG.map((g, i) => `<button data-i="${i}" aria-pressed="${!i}">${g[1]}</button>`).join('');
  const mini = (i) => {
    const [k, n, job, what, how, tries, gm, w] = MG[i];
    $('mv').src = `img/p-${k}.webp`;
    $('mv').alt = `${n}: ${what}`;
    $('mi').innerHTML =
      `<div><small>${job}</small><h3>${n}</h3></div><div>${what}</div><dl><dt>Controls</dt><dd>${how}</dd>${tries && `<dt>Attempts</dt><dd>${tries}</dd>`}<dt>As the GM</dt><dd>${gm}</dd></dl><a class="btn" href="#w-${w}">See the widget</a>`;
  };
  on('mt', (b) => {
    press($('mt'), b);
    mini(+b.dataset.i);
  });
  mini(0);

  // Builder: each block has one numbered slot, so nothing moves when one is added
  const EX = { 'c-engine': 'Engine Room', 'c-guns': 'Gunnery', 'c-freight': 'Freight Desk' };
  let ex = 'c-engine',
    placed = new Set([0, 1]),
    fresh = -1;
  $('bt').innerHTML = Object.entries(EX)
    .map(([k, v], i) => `<button data-k="${k}" aria-pressed="${!i}">${v}</button>`)
    .join('');
  function build() {
    const w = LAY[ex].w,
      next = w.findIndex((_, i) => !placed.has(i));
    $('bb').style.aspectRatio = LAY[ex].r;
    $('bb').innerHTML = w
      .map((x, i) =>
        placed.has(i)
          ? `<button class="slot full${i === fresh ? ' new hit' : ''}" data-i="${i}" style="${pos(x)}" aria-label="Remove ${i + 1}, ${nm(x[1])}"><img src="img/${ex}-${x[0]}.webp" alt=""></button>`
          : `<button class="slot${i === next ? ' next' : ''}" data-i="${i}" style="${pos(x)}" aria-label="Place ${i + 1}, ${nm(x[1])}"><b>${i + 1}</b>${x[5] > 10 ? `<small>${nm(x[1])}</small>` : ''}</button>`,
      )
      .join('');
    $('bl').innerHTML = w
      .map(
        (x, i) =>
          `<li><button data-i="${i}" aria-pressed="${placed.has(i)}"><i>${i + 1}</i>${nm(x[1])}<em>${placed.has(i) ? 'Placed' : 'Add'}</em></button></li>`,
      )
      .join('');
    $('bc').textContent = placed.size === w.length ? 'Console ready' : `${placed.size} of ${w.length} placed`;
  }
  const tog = (box, b) => {
    const i = +b.dataset.i;
    fresh = -1;
    if (!placed.delete(i)) {
      placed.add(i);
      fresh = i;
    }
    build();
    $(box).querySelector(`[data-i="${i}"]`).focus({ preventScroll: true });
  };
  on('bb', (b) => tog('bb', b));
  on('bl', (b) => tog('bl', b));
  on('bt', (b) => {
    press($('bt'), b);
    ex = b.dataset.k;
    placed = new Set([0, 1]);
    fresh = -1;
    build();
  });
  on('ba', () => {
    placed = new Set(LAY[ex].w.keys());
    fresh = -1;
    build();
  });
  on('bx', () => {
    placed.clear();
    fresh = -1;
    build();
  });
  for (const ev of ['mouseover', 'mouseout'])
    $('bl').addEventListener(ev, (e) => {
      const b = e.target.closest('button');
      if (b)
        $('bb')
          .querySelector(`[data-i="${b.dataset.i}"]`)
          ?.classList.toggle('hi', ev === 'mouseover');
    });
  build();

  const T = (t, s) =>
    `<a href="#w-${t.replaceAll('_', '-')}"><img loading="lazy" src="img/${s}.webp" alt=""><span>${nm(t)}</span></a>`;
  $('st').innerHTML =
    `<div>${T('radar', 'c-guns-radar')}${T('ticks', 'c-freight-ticks')}</div><div>${T('asset_display', 'c-guns-asset_display-2')}${T('waveform', 'l-c-wave-heartbeat')}${T('task_queue', 'g-long-task_queue')}</div><div>${T('arc_gauge', 'c-engine-arc_gauge')}${T('holomap', 'l-b-holomap')}</div>`;
  $('sg').innerHTML =
    `<div>${T('quick_scenarios', 'g-battle-quick_scenarios')}${T('countdown_timer', 'g-battle-countdown_timer')}</div><div>${T('scene_clocks', 'g-long-scene_clocks')}${T('soundboard', 'l-a2-soundboard')}</div>`;

  // Wire it: a system is never healthier than what feeds it
  const N = {
    reactor: ['Reactor', null, 9, 50, 23, 12],
    grid: ['Power grid', 'reactor', 34, 50, 23, 46],
    engines: ['Engines', 'grid', 63, 9, 76, 6],
    shields: ['Shields', 'grid', 63, 29.5, 76, 22],
    sensors: ['Sensors', 'grid', 63, 50, 76, 38],
    gravity: ['Gravity', 'grid', 63, 70.5, 76, 54],
    comms: ['Comms', 'grid', 63, 91, 76, 70],
    crypt: ['Encryption', 'comms', 91, 91, 76, 93],
    fuel: ['Fuel', '', 9, 91, 23, 93],
  };
  const broke = new Set(),
    phone = matchMedia('(max-width:640px)');
  const cause = (k) => {
    let r = broke.has(k) ? k : null;
    for (let p = N[k][1]; p; p = N[p][1]) if (broke.has(p)) r = r || p;
    return r;
  };
  function wire() {
    const a = phone.matches ? 4 : 2,
      P = (k) => [N[k][a], N[k][a + 1]];
    $('wd').innerHTML =
      `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${Object.keys(N)
        .filter((k) => N[k][1])
        .map((k) => {
          const [x1, y1] = P(N[k][1]),
            [x2, y2] = P(k),
            m = phone.matches ? 50 : (x1 + x2) / 2 - 1;
          return `<path class="${cause(N[k][1]) ? 'bad' : ''}" d="M${x1} ${y1}${x1 === x2 ? `V${y2}` : `H${m}V${y2}H${x2}`}"/>`;
        })
        .join('')}</svg>` +
      Object.keys(N)
        .map((k) => {
          const c = cause(k),
            [x, y] = P(k);
          return `<button class="node${broke.has(k) ? ' own' : ''}" data-k="${k}" aria-pressed="${broke.has(k)}" style="left:${x}%;top:${y}%;--c:var(${c ? '--crit' : '--ok'})"><i class="sh ${c ? 'out' : 'ok'}"></i>${N[k][0]}<small>${!c ? 'Operational' : c === k ? 'Failed' : 'Caused by ' + N[c][0].toLowerCase()}</small></button>`;
        })
        .join('');
  }
  on('wd', (b) => {
    const k = b.dataset.k;
    if (!broke.delete(k)) broke.add(k);
    wire();
    $('wd').querySelector(`[data-k=${k}]`).focus({ preventScroll: true });
  });
  on('wx', () => {
    broke.clear();
    wire();
  });
  phone.addEventListener('change', wire);
  wire();

  // Both sides of one GM action. Each picture is a real screen, taken before and after the click.
  // Boxes are percent of the picture: the control the GM clicks, and what changes for the player
  const D = [
    [
      'radar',
      'Reveal a ship',
      'Sensors',
      'Reveal the raider',
      ['You placed a raider before the session. It is still hidden.', 'You reveal the raider with one click.'],
      ['The radar shows only an ore hauler.', 'A raider appears on the radar.'],
      [25.8, 12.74, 4.0, 6.01],
      [44.1, 43.1, 8.6, 10],
    ],
    [
      'call',
      'Send a message',
      'Communications',
      'Transmit the distress call',
      ['You wrote a distress call before the session.', 'You transmit it when the scene needs it.'],
      ['No messages yet.', 'Outpost Sigma is calling for help. The crew decides whether to answer.'],
      [84.53, 42.9, 7.93, 4.96],
      [6.11, 42.92, 87.33, 21.27],
    ],
    [
      'alert',
      'Sound red alert',
      'Gunnery',
      'Run the Red Alert scenario',
      ['Your own panel has a button for each scenario you prepared.', 'You run Red Alert.'],
      ['Condition green. The weapon safeties are on.', 'Every console turns red, and the weapon safeties go off.'],
      [6.22, 45.68, 41.11, 8.38],
    ],
    [
      'turn',
      'Take turns',
      'Gunnery',
      'Go to the next turn',
      ['The pilot is acting, and the gunner is next.', 'The pilot is done, so you go to the next turn.'],
      ['The gunner is on deck and has time to plan.', "The console says it is the gunner's turn."],
      [18.56, 78.67, 36.67, 6.0],
      [3.56, 0, 16.67, 6.4],
    ],
  ];
  let dx = 0,
    done = false;
  const box = (p, c) =>
    p ? `<i class="${c}" style="left:${p[0]}%;top:${p[1]}%;width:${p[2]}%;height:${p[3]}%"></i>` : '';
  $('dt').innerHTML = D.map((d, i) => `<button data-i="${i}" aria-pressed="${!i}">${d[1]}</button>`).join('');
  $('dv').innerHTML =
    '<figure><figcaption><small>GM</small><b>Your screen</b></figcaption><div class="scr" id="dg"></div><p id="dgt"></p><button class="go" id="db"></button></figure>' +
    '<figure><figcaption><small>Player</small><b id="dn"></b></figcaption><div class="scr" id="dp"></div><p id="dpt" aria-live="polite"></p></figure>';
  // The after picture lies on top of the before picture, so the change is instant and never shows an empty screen,
  // even while the after picture is still loading
  const screen = (el, name, alt, mark) => {
    if (el.dataset.k !== name) {
      el.dataset.k = name;
      el.innerHTML = [0, 1].map((i) => `<img src="img/d-${name}-${i}.webp" alt="">`).join('');
    }
    el.querySelector('i')?.remove();
    el.insertAdjacentHTML('beforeend', mark);
    el.querySelectorAll('img').forEach((im, i) => {
      im.classList.toggle('off', i > +done);
      im.alt = i === +done ? alt : '';
    });
  };
  const duo = () => {
    const [k, , station, act, g, p, at, to] = D[dx],
      n = +done;
    screen($('dg'), k + '-gm', `The GM's screen. ${g[n]}`, done ? '' : box(at, 'tap'));
    screen($('dp'), k + '-pl', `The ${station} console. ${p[n]}`, done ? box(to, 'new') : '');
    $('dp').classList.toggle('lit', done);
    $('dn').textContent = `${station} console`;
    $('dgt').textContent = g[n];
    $('dpt').textContent = p[n];
    $('dpt').classList.toggle('on', done);
    $('db').textContent = done ? 'Start over' : act;
    $('db').classList.toggle('go', !done);
  };
  on('dt', (b) => {
    press($('dt'), b);
    dx = +b.dataset.i;
    done = false;
    duo();
  });
  const flip = () => {
    done = !done;
    duo();
  };
  $('db').addEventListener('click', flip);
  $('dg').addEventListener('click', (e) => e.target.matches('.tap') && flip());
  addEventListener('load', () =>
    D.slice(1).forEach(([k]) =>
      ['gm-0', 'gm-1', 'pl-0', 'pl-1'].forEach((s) => (new Image().src = `img/d-${k}-${s}.webp`)),
    ),
  );
  duo();

  // Script it: only effects that scenarios really have
  const F = [
    [
      'Right away',
      [
        ['System', 'Reactor goes critical'],
        ['Condition', 'Ship goes to red'],
        ['Sound', 'Klaxon'],
      ],
    ],
    [
      '10 seconds later',
      [
        ['Radar', 'A raider appears'],
        ['Alert', '"Contact, bearing 318"'],
      ],
    ],
    [
      '30 seconds later',
      [
        ['Hail', 'The raider calls you'],
        ['Deck plan', 'Boarders at airlock 3'],
      ],
    ],
  ];
  let trig = 'button',
    jobs = [];
  $('sf').innerHTML =
    `<li id="tg"><h4>Trigger</h4><button data-t="button" aria-pressed="true">You press a button</button><button data-t="timer" aria-pressed="false">A timer hits <span id="tc">00:03</span></button></li>` +
    F.map(
      ([h, x]) =>
        `<li><h4>${h}</h4>${x.map(([a, b]) => `<div class="fx"><small>${a}</small><b>${b}</b></div>`).join('')}</li>`,
    ).join('');
  const li = [...$('sf').children],
    reset = () => {
      jobs.forEach(clearTimeout);
      jobs = [];
      li.forEach((l) => l.classList.remove('lit'));
      $('tc').textContent = trig === 'timer' ? '00:03' : '00:00';
    };
  on('sf', (b) => {
    trig = b.dataset.t;
    press($('sf'), b);
    reset();
  });
  $('tc').textContent = '00:00';
  on('sr', () => {
    reset();
    let t = 0;
    const at = (ms, f) => jobs.push(setTimeout(f, ms));
    if (trig === 'timer') {
      for (let i = 1; i < 4; i++) at(i * 700, () => ($('tc').textContent = '00:0' + (3 - i)));
      t = 2100;
    }
    li.forEach((l, i) => at(t + i * 900, () => l.classList.add('lit')));
  });
  on('su', reset);

  // Run it: blocks shared by two panels move to their new place
  const G = { 'g-battle': 'Combat', 'g-mystery': 'Investigation', 'g-long': 'Travel' },
    types = [...new Set(Object.keys(G).flatMap((k) => LAY[k].w.map((w) => w[0])))];
  $('gt').innerHTML = Object.entries(G)
    .map(([k, v], i) => `<button data-k="${k}" aria-pressed="${!i}">${v}</button>`)
    .join('');
  $('gb').style.aspectRatio = LAY['g-battle'].r;
  $('gb').innerHTML = types.map((t) => `<div data-t="${t}" class="gone"><img alt="${nm(t)}"></div>`).join('');
  const gm = (k) =>
    types.forEach((t) => {
      const d = $('gb').querySelector(`[data-t=${t}]`),
        w = LAY[k].w.find((x) => x[0] === t);
      d.classList.toggle('gone', !w);
      if (w) {
        d.style.cssText = pos(w);
        d.firstChild.src = `img/${k}-${t}.webp`;
      }
    });
  on('gt', (b) => {
    press($('gt'), b);
    gm(b.dataset.k);
  });
  gm('g-battle');

  const L = {
    baseline: 'Baseline',
    amber: 'Amber Command',
    tactical: 'Tactical',
    phosphor: 'Amber Phosphor',
    holo: 'Holo Glass',
  };
  $('lk').innerHTML = Object.entries(L)
    .map(([k, v], i) => `<button data-k="${k}" aria-pressed="${!i}">${v}</button>`)
    .join('');
  $('lk').onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const k = b.dataset.k;
    press($('lk'), b);
    document.documentElement.dataset.look = k;
    $('lv').src = `img/theme-${k}.webp`;
    $('lv').alt = `Command console in the ${L[k]} theme`;
  };

  const M = [
    [
      'For players',
      [
        ['Status at a glance', 'Color, shape and motion show how each system is doing'],
        ['Contacts and sensors', 'Threat levels, dossiers, a radar and a hex sector map'],
        ['Transmissions', 'The crew has to decrypt them to read them'],
        ['Tasks', 'Jobs that players claim and complete'],
        ['Ship log', 'What has happened so far'],
        ['No scrolling', 'A console always fits its screen'],
      ],
    ],
    [
      'For GMs',
      [
        ['Scenarios', 'Timed steps, rehearsal and one-click undo'],
        ['Dependencies', 'Thresholds, links and cascading faults'],
        ['Draft, then reveal', 'Prepare alerts and messages in advance'],
        ['Session tools', 'Scene clocks, timers, soundboard, media library'],
        ['Several ships', 'Export one and import it elsewhere'],
        ['Player view', 'Check what each player sees'],
      ],
    ],
    [
      'Hosting',
      [
        ['One container', 'Docker or Unraid, one SQLite file'],
        ['Live', 'Changes reach every console within a second'],
        ['Trusted table', 'Without login, anyone with the link can open the GM side'],
        ['Optional login', 'The server then sends players only what you transmit'],
      ],
    ],
  ];
  M.forEach(
    ([, r], i) => ($('ls' + i).innerHTML = r.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')),
  );
  $('cp').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('cmd').textContent);
      $('cp').textContent = 'Copied';
    } catch {
      $('cp').textContent = 'Select the text to copy it';
    }
    setTimeout(() => ($('cp').textContent = 'Copy'), 1800);
  };

  // Library: type, line, default size, reads, for, [option, image, has states]
  const s3 = (n, i) => [n, i, 1],
    A = 0,
    one = 'One system';
  const C = [
    [
      'Systems',
      [
        [
          'arc_gauge',
          'A dial for the level of one system.',
          '5 × 7',
          one,
          A,
          [s3('270° sweep', 'b-f-arc'), ['180° sweep', 'l-c-arc-180']],
        ],
        [
          'health_bar',
          'A bar for the level of one system.',
          '8 × 6',
          one,
          A,
          [s3('Smooth', 'b-f-bar'), s3('Segmented', 'b-f-seg'), s3('Vertical', 'b-f-vert')],
        ],
        ['number_display', 'The level of one system as a large number.', '4 × 5', one, A, [s3('', 'b-f-num')]],
        ['status_display', 'The status of one system in one word.', '6 × 6', one, A, [s3('', 'b-f-stat')]],
        [
          'waveform',
          'A signal that gets noisier as its system fails.',
          '24 × 3',
          one,
          A,
          [
            s3('Sine', 'b-wave-comms'),
            s3('Heartbeat', 'b-f-wave'),
            ['Sawtooth', 'l-c-wave-sawtooth'],
            ['Square', 'l-c-wave-square'],
            ['Pulse', 'l-c-wave-pulse'],
          ],
        ],
        [
          'shield_display',
          'Shield and hull status on each side of the ship.',
          '8 × 12',
          'Several systems',
          A,
          [s3('', 'b-shield')],
        ],
        [
          'system_dependencies',
          'A map of which systems feed which, and where a failure started.',
          '12 × 24',
          'All systems',
          A,
          [s3('', 'b-deps')],
        ],
        [
          'system_status_overview',
          'A count of systems in each status.',
          '12 × 14',
          'All systems',
          A,
          [['', 'g-battle-system_status_overview']],
        ],
      ],
    ],
    [
      'Ship and crew',
      [
        [
          'posture_display',
          'The alert condition of the ship and the rules that go with it. Players can change it.',
          '8 × 18',
          'The ship',
          A,
          [['', 'c-guns-posture_display']],
        ],
        [
          'asset_display',
          'Controls for one weapon, drone or probe. Players arm it and fire it.',
          '6 × 12',
          'One asset',
          A,
          [
            ['Energy weapon', 'c-guns-asset_display'],
            ['Torpedoes', 'c-guns-asset_display-2'],
          ],
        ],
        [
          'holomap',
          'A deck plan with live markers for fires, breaches, hazards and crew.',
          '12 × 24',
          'Deck plans',
          A,
          [
            ['Command', 'l-b-holomap'],
            ['Operations', 'l-b-holomap-2'],
            ['Engineering', 'l-b-holomap-3'],
            ['Cargo', 'l-b-holomap-4'],
          ],
        ],
        [
          'cargo_bay',
          'A hold where players fit cargo of different shapes into limited space.',
          '14 × 20',
          'Cargo',
          A,
          [
            ['Hold', 'c-freight-cargo_bay'],
            ['Loading cargo', 'p-cargo'],
          ],
        ],
        [
          'crew_status',
          'The health and conditions of each crew member.',
          '10 × 24',
          'Crew',
          A,
          [['', 'g-long-crew_status']],
        ],
        [
          'ship_overview',
          'The name, class and key facts of the ship.',
          '12 × 14',
          'The ship',
          A,
          [['', 'l-b-ship_overview']],
        ],
        [
          'data_table',
          'A table of cargo, assets or contacts.',
          '12 × 24',
          'Cargo, assets or contacts',
          A,
          [['', 'l-a-data_table']],
        ],
      ],
    ],
    [
      'Contacts and messages',
      [
        ['radar', 'Nearby contacts by bearing and distance.', '12 × 24', 'Sensor contacts', A, [['', 'c-guns-radar']]],
        [
          'contact_tracker',
          'The people and ships the crew has met, with threat level and notes.',
          '10 × 24',
          'Contacts',
          A,
          [['', 'g-mystery-contact_tracker']],
        ],
        [
          'transmission_console',
          'Incoming messages. Players decrypt the encrypted ones to read them.',
          '12 × 24',
          'Transmissions',
          A,
          [
            ['Console', 'l-d-transmission_console'],
            ['Decrypting, easy', 'p-easy'],
            ['Decrypting, medium', 'p-medium'],
            ['Decrypting, hard', 'p-hard'],
          ],
        ],
        ['alert_feed', 'Recent alerts for the crew to acknowledge.', '12 × 24', 'Alerts', A, [['', 'l-a2-alert_feed']]],
      ],
    ],
    [
      'Crew tools',
      [
        [
          'task_queue',
          'Jobs that players claim and complete, with time limits.',
          '12 × 24',
          'Tasks',
          A,
          [['', 'c-engine-task_queue']],
        ],
        [
          'turn_order',
          'Who acts now and who is next. On a GM panel, it also runs the turns.',
          '10 × 16',
          'Turn order',
          A,
          [
            ['On a console', 'l-turn-player'],
            ['On a GM panel', 'g-battle-turn_order'],
          ],
        ],
        [
          'ship_log',
          'A record of what has happened to the ship.',
          '12 × 24',
          'Events',
          A,
          [['', 'c-freight-ship_log']],
        ],
        [
          'ticks',
          'A counter for fuel, rations or anything else.',
          '6 × 4',
          'A count you set',
          A,
          [
            ['Six', 'c-freight-ticks'],
            ['Eight', 'g-long-ticks'],
          ],
        ],
        [
          'notes',
          'Text notes with formatting. Also useful on a GM panel.',
          '8 × 8',
          'Your text',
          A,
          [['', 'g-mystery-notes']],
        ],
      ],
    ],
    [
      'Layout and decoration',
      [
        [
          'title',
          'A name for the console.',
          '12 × 6',
          'Your text',
          A,
          [
            ['Engine Room', 'c-engine-title'],
            ['Gunnery', 'c-guns-title'],
          ],
        ],
        ['gif_display', 'A picture or animated GIF that you upload.', '6 × 8', 'An image', A, [['', '']]],
        ['radar_ping', 'A decorative radar sweep.', '8 × 12', 'Decoration', A, [['', 'an-radar_ping']]],
        ['pulse', 'Decorative rings that spread from an edge or corner.', '8 × 8', 'Decoration', A, [['', 'an-pulse']]],
        ['scan_line', 'A decorative moving scan line.', '24 × 8', 'Decoration', A, [['', 'an-scan_line']]],
        ['phase_bars', 'Decorative bars that move out of step.', '8 × 6', 'Decoration', A, [['', 'an-phase_bars']]],
        ['divider', 'A line between parts of a console.', '24 × 4', 'Layout', A, [['', '']]],
        ['spacer', 'An empty space in the layout.', '4 × 6', 'Layout', A, [['', '']]],
      ],
    ],
    [
      'Session tools',
      [
        [
          'quick_scenarios',
          'Start a prepared scenario with one click.',
          '12 × 14',
          'Scenarios',
          A,
          [['', 'g-battle-quick_scenarios']],
        ],
        [
          'scene_clocks',
          'Track how close something is to happening, such as a hull giving way or a rescue arriving.',
          '8 × 10',
          'Clocks you set',
          A,
          [['', 'g-long-scene_clocks']],
        ],
        [
          'countdown_timer',
          'Countdowns and stopwatches. A countdown can start a scenario when it ends.',
          '8 × 6',
          'Timers',
          A,
          [['', 'g-battle-countdown_timer']],
        ],
        [
          'soundboard',
          'Buttons for sound effects and ambience.',
          '6 × 6',
          'Your audio files',
          A,
          [['', 'l-a2-soundboard']],
        ],
      ],
    ],
  ];
  const GM = C.length - 1;
  const id = (t) => 'w-' + t.replaceAll('_', '-'),
    all = {};
  const still = (s) => (calm.matches && s.startsWith('an-') ? s.replace('an-', 'l-d-') : s);
  const FX = {
    gif_display: '<div class="faux">Your picture here</div>',
    divider: '<hr style="width:80%;border:0;border-top:1px solid var(--line)">',
    spacer: '<div class="faux">Empty space</div>',
  };
  $('cat').innerHTML = C.map(
    ([h, ws]) =>
      `<div class="grp"><h2>${h}</h2>${ws
        .map((w) => {
          const [t, line, size, reads, , v] = w;
          all[t] = { w, v: 0, s: 'ok' };
          const st = v.some((x) => x[2]);
          return `<article id="${id(t)}" data-t="${t}"><div class="head"><div><h3>${nm(t)}</h3><p>${line}</p></div></div><div class="demo"><div class="stage">${v[0][1] ? `<img loading="lazy" src="img/${still(v[0][1])}${st ? '-ok' : ''}.webp" alt="${nm(t)}">` : FX[t]}</div>${st || v.length > 1 ? `<div class="bar">${v.length > 1 ? `<div class="row vs" role="group" aria-label="Option">${v.map((x, i) => `<button data-v="${i}" aria-pressed="${!i}">${x[0]}</button>`).join('')}</div>` : ''}${st ? `<div class="row pw" role="group" aria-label="State">${states(null, 'ok')}</div>` : ''}</div>` : ''}</div><dl class="facts"><div><dt>Shows</dt><dd>${reads}</dd></div><div><dt>Starts at</dt><dd>${size} grid cells</dd></div></dl></article>`;
        })
        .join('')}</div>`,
  ).join('');
  $('toc').innerHTML = C.map(
    ([h, ws]) => `<div><b>${h}</b>${ws.map((w) => `<a href="#${id(w[0])}">${nm(w[0])}</a>`).join('')}</div>`,
  ).join('');
  on('cat', (b) => {
    const a = b.closest('article'),
      o = all[a.dataset.t];
    if (b.dataset.v) o.v = +b.dataset.v;
    else o.s = b.dataset.s;
    const x = o.w[5][o.v];
    if (!x[2]) o.s = 'ok';
    press(b.parentNode, b);
    const p = a.querySelector('.pw');
    if (p) p.innerHTML = states(null, o.s, !x[2]);
    // The old picture stays until the new one can be drawn, so nothing flickers. The last click wins
    const im = (o.next = new Image());
    im.src = `img/${x[1]}${x[2] ? '-' + o.s : ''}.webp`;
    im.alt = `${NAME[a.dataset.t]}, ${x[0]}${x[2] ? ' ' + ST[o.s][0] : ''}`;
    im.decode()
      .catch(() => {})
      .then(() => o.next === im && a.querySelector('.stage img').replaceWith(im));
    if (b.dataset.s) p.querySelector(`[data-s=${o.s}]`).focus({ preventScroll: true });
  });
  let set = 0; // 0 = player and ship widgets, 1 = GM widgets
  const HEAD = [
    ['Player and ship widgets', 'What the crew reads and operates. You can put these on GM panels too.'],
    ['GM widgets', 'What you use to run the session. Put them on a GM panel, apart from the player consoles.'],
  ];
  function show() {
    const q = $('q').value.trim().toLowerCase();
    let n = 0;
    C.forEach(([, ws], g) => {
      let k = 0;
      ws.forEach((w) => {
        const y = (NAME[w[0]] + ' ' + w[1]).toLowerCase().includes(q);
        $(id(w[0])).hidden = !y;
        $('toc').querySelector(`[href="#${id(w[0])}"]`).hidden = !y;
        k += y;
      });
      $('cat').children[g].hidden = $('toc').children[g].hidden = !k || (!q && (g === GM) !== !!set);
      n += k;
    });
    $('none').hidden = !!n;
    $('lh').textContent = q ? 'Search results' : HEAD[set][0];
    $('lp').textContent = q ? 'From player, ship and GM widgets.' : HEAD[set][1];
    [...$('tb').children].forEach((a, i) => a.classList.toggle('on', !q && i === set));
  }
  $('q').oninput = show;
  $('tb').onclick = () => {
    $('q').value = '';
    show();
  };

  // Pages in one file: the hash names a page, or a section and so the page that holds it
  const nav = [...document.querySelectorAll('nav a[href^="#"]')],
    mains = [...document.querySelectorAll('main')];
  let here = null,
    back = null;
  function spy() {
    if (!here) return;
    const as = [...here.querySelectorAll('.toc a')].filter((a) => a.offsetParent && !a.hidden),
      end = innerHeight + scrollY >= document.documentElement.scrollHeight - 4;
    if (!as.length) return;
    // The bottom of a page can leave its last sections below the line, so a section picked by its link wins there while it is in view
    let cur = as.filter((a) => $(a.hash.slice(1)).getBoundingClientRect().top <= innerHeight * 0.35).pop() || as[0];
    if (end && scrollY)
      cur =
        as.find(
          (a) => a.hash === location.hash && $(a.hash.slice(1)).getBoundingClientRect().bottom > innerHeight * 0.2,
        ) || as.at(-1);
    if (cur.classList.contains('on')) return;
    here.querySelectorAll('.toc a').forEach((a) => {
      a.classList.toggle('on', a === cur);
      a === cur ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current');
    });
    const t = cur.closest('.toc'),
      box = t.scrollWidth > t.clientWidth ? t : t.parentElement;
    if (box === t) t.scrollLeft += cur.getBoundingClientRect().left - t.getBoundingClientRect().left - 16;
    else {
      const c = cur.getBoundingClientRect(),
        b = box.getBoundingClientRect();
      if (c.top < b.top || c.bottom > b.bottom) box.scrollTop += c.top - b.top - b.height / 2;
    }
  }
  function route() {
    const h = location.hash.slice(1),
      all_ = h === 'widgets' || h === 'gm-widgets',
      lib = all_ || h.startsWith('w-'),
      el = all_ || h === 'top' || !h ? null : $(h),
      was = here;
    here = lib ? $('library') : el?.closest('main') || $('home');
    mains.forEach((m) => (m.hidden = m !== here));
    document.title =
      (here.id === 'home' ? '' : (lib ? 'Widgets' : here.querySelector('h1').textContent) + ' | ') + 'Starship HUD';
    nav.forEach((a) => {
      const on = a.hash === (lib ? '#widgets' : '#' + here.id);
      a.classList.toggle('on', on);
      on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
    });
    if (lib) {
      set = +(h === 'gm-widgets' || C[GM][1].some((w) => id(w[0]) === h));
      $('q').value = '';
      show();
    }
    if (was && was !== here) {
      // The link that was followed is hidden now, so keyboard and screen reader users continue from the new heading
      const heading = (el && el !== here && el.querySelector('h2,h3')) || here.querySelector('h1');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
    if (back !== null) scrollTo({ top: back, behavior: 'instant' });
    else if (el && el !== here)
      el.scrollIntoView({ behavior: lib || was !== here || calm.matches ? 'instant' : 'smooth' });
    else if (h || was) scrollTo({ top: 0, behavior: 'instant' });
    back = null;
    spy();
  }
  // Back returns to the place the reader left, which is kept with the history entry when a link is followed
  history.scrollRestoration = 'manual';
  document.addEventListener('click', (e) => {
    if (e.target.closest('a[href^="#"]')) history.replaceState({ y: scrollY }, '');
  });
  addEventListener('popstate', (e) => (back = e.state?.y ?? null));
  addEventListener('hashchange', route);
  route();
  addEventListener('scroll', () => requestAnimationFrame(spy), { passive: true });
  addEventListener('resize', spy);
}
