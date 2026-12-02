const WIDTH = 154;
const HEIGHT = 64;
const GAP = 18;
const ports = {wifi:'Wi-Fi · wlan0', eth1:'Ethernet · eth1', usb:'USB Ethernet · flipusb0'};
const standards = {legacy:'Legacy', n:'Wi-Fi 4 (802.11n)', ac:'Wi-Fi 5 (802.11ac)', ax:'Wi-Fi 6 (802.11ax)'};
const traffic = {http:'HTTP requests', icmp:'ICMP ping', udp:'UDP datagrams'};
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function topology(state) {
  return [
    {id:'flipper', name:'Flipper One', kind:'device', label:'Handheld', attached:Boolean(state)},
    {id:'lab', name:'Flipper Lab', kind:'wifi', label:ports.wifi, attached:state?.wifi === 'lab',
      endpoint:'192.0.2.1', details:state?.wifiBackend === 'kernel' ? '2.4 GHz · Channel 1 · Open' : 'Built-in test access point', settings:{wifi:'lab'}},
    {id:'guest', name:'Flipper Guest', kind:'wifi', label:ports.wifi, attached:state?.wifi === 'guest',
      endpoint:'198.51.100.1', details:state?.wifiBackend === 'kernel' ? '5 GHz · Channel 36 · WPA2' : 'Built-in guest access point', settings:{wifi:'guest'}},
    {id:'uplink', name:'Internet', kind:'uplink', label:'Ethernet · ETH0', attached:state?.ethernet === true,
      details:'Virtual cable to the internet gateway', settings:{ethernet:true}},
    {id:'laptop', name:'Test laptop', kind:'laptop', label:state?.peer === 'usb' ? ports.usb : ports.eth1,
      attached:state?.peer === 'eth1' || state?.peer === 'usb', details:'Built-in wired test device',
      endpoint:'203.0.113.1', settings:{peer:state?.peer === 'usb' ? 'usb' : 'eth1'}},
    ...(state?.networks ?? []).flatMap(network => [
      {
        ...network, kind:network.port === 'wifi' ? 'wifi' : 'wired', label:ports[network.port],
        details:network.security === 'password' ? 'WPA2 Personal' : 'Open test network', custom:true,
      },
      ...(network.clients ?? []).map(client => ({
        ...client, id:network.id + '-' + client.id, clientId:client.id, parent:network.id,
        kind:'laptop', label:traffic[client.protocol], attached:client.connected, custom:true,
        details:network.port === 'wifi' ? 'Virtual Wi-Fi client' : 'Virtual Ethernet client',
      })),
    ]),
  ];
}

export function createNetworkLab(root, {changeNetwork, adjust, session, download}) {
  const find = id => root.querySelector('#' + id);
  const board = find('topology-board');
  const layer = find('topology-nodes');
  const scroll = board.parentElement;
  const canvas = find('topology-links');
  const pen = canvas.getContext('2d');
  const form = find('network-form');
  const inspector = find('topology-inspect');
  const actions = find('topology-actions');
  const output = find('network-result');
  const add = find('new-network');
  let nodes = [], state, ready = false, locked = false, selected = 'flipper', adding = false, editing;
  const captures = new Map();
  let storageKey, positions = {}, layout = new Map(), cards = new Map(), signature, drag, suppressClick;

  function readLayout() {
    const next = 'flopalab-topology-' + session();
    if (storageKey === next) return;
    storageKey = next;
    try {positions = JSON.parse(localStorage.getItem(next)) || {};} catch {positions = {};}
    selected = 'flipper';
    adding = false;
    editing = undefined;
    captures.clear();
    signature = undefined;
    output.textContent = '';
  }
  function saveLayout() {
    try {localStorage.setItem(storageKey, JSON.stringify(positions));} catch {}
  }
  function setPosition(id, x, y) {
    const left = clamp(x, GAP, board.clientWidth - WIDTH - GAP);
    const top = clamp(y, GAP, board.clientHeight - HEIGHT - GAP);
    layout.set(id, {left, top});
    const card = cards.get(id);
    card.style.transform = `translate(${left}px, ${top}px)`;
    drawLinks();
  }
  function storePosition(id) {
    const {left, top} = layout.get(id);
    positions[id] = {fraction:(left - GAP) / (board.clientWidth - WIDTH - 2 * GAP), top};
    saveLayout();
  }
  function drawLinks() {
    const width = board.clientWidth, height = board.clientHeight;
    if (!width || !height) return;
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    const pixelsWide = Math.round(width * scale), pixelsHigh = Math.round(height * scale);
    if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
      canvas.width = pixelsWide;
      canvas.height = pixelsHigh;
    }
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.clearRect(0, 0, width, height);

    for (const connected of [false, true]) {
      for (const item of nodes) {
        if (item.id === 'flipper' || item.attached !== connected || (!connected && item.custom && item.id !== selected)) continue;
        const hub = layout.get(item.parent ?? 'flipper');
        const target = layout.get(item.id);
        if (!hub || !target) continue;
        const dx = target.left - hub.left, dy = target.top - hub.top;
        const gapX = Math.abs(dx) - WIDTH, gapY = Math.abs(dy) - HEIGHT;
        const horizontal = gapX >= gapY;
        const direction = Math.sign(horizontal ? dx : dy) || 1;
        const x1 = hub.left + (horizontal ? WIDTH * (direction + 1) / 2 : WIDTH / 2);
        const y1 = hub.top + (horizontal ? HEIGHT / 2 : HEIGHT * (direction + 1) / 2);
        const x2 = target.left + (horizontal ? WIDTH * (1 - direction) / 2 : WIDTH / 2);
        const y2 = target.top + (horizontal ? HEIGHT / 2 : HEIGHT * (1 - direction) / 2);
        pen.beginPath();
        pen.moveTo(x1, y1);
        if (horizontal && y1 !== y2) {
          const bendX = (x1 + x2) / 2;
          pen.lineTo(bendX, y1);
          pen.lineTo(bendX, y2);
        } else if (!horizontal && x1 !== x2) {
          const bendY = (y1 + y2) / 2;
          pen.lineTo(x1, bendY);
          pen.lineTo(x2, bendY);
        }
        pen.lineTo(x2, y2);
        pen.lineJoin = 'miter';
        pen.setLineDash(connected ? [] : [5, 6]);
        pen.lineWidth = connected ? 2 : 1;
        pen.strokeStyle = connected ? '#ff9b56' : '#83614d';
        pen.shadowColor = '#ff8949';
        pen.shadowBlur = connected ? 8 : 0;
        pen.stroke();
        pen.shadowBlur = 0;
        if (!connected) continue;
        pen.fillStyle = '#ffc18e';
        for (const [x, y] of [[x1, y1], [x2, y2]]) {
          pen.beginPath();
          pen.arc(x, y, 3, 0, 2 * Math.PI);
          pen.fill();
        }
      }
    }
  }
  function arrange() {
    if (root.hidden) return;
    const width = board.clientWidth;
    const customRows = Math.ceil(Math.max(0, nodes.length - 5) / 3);
    board.style.height = Math.max(344, 330 + customRows * 92) + 'px';
    const center = (width - WIDTH) / 2;
    const right = width - WIDTH - GAP;
    layout.clear();
    nodes.forEach((item, index) => {
      const row = index - 5;
      const defaultPosition = [[center,130], [GAP,55], [GAP,187], [right,55], [right,187]][index] ??
        [[GAP,center,right][row % 3], 288 + Math.floor(row / 3) * 92];
      const saved = positions[item.id];
      const x = Number.isFinite(saved?.fraction) ? GAP + saved.fraction * (width - WIDTH - 2 * GAP) : defaultPosition[0];
      const y = Number.isFinite(saved?.top) ? saved.top : defaultPosition[1];
      const left = clamp(x, GAP, width - WIDTH - GAP);
      const top = clamp(y, GAP, board.clientHeight - HEIGHT - GAP);
      layout.set(item.id, {left, top});
      cards.get(item.id).style.transform = `translate(${left}px, ${top}px)`;
    });
    drawLinks();
  }
  function updateSelection() {
    for (const [id, card] of cards) card.setAttribute('aria-pressed', String(!adding && id === selected));
    add.setAttribute('aria-expanded', String(adding));
    drawLinks();
  }
  function select(id) {
    if (selected !== id) output.textContent = '';
    selected = id;
    adding = false;
    editing = undefined;
    updateSelection();
    renderInspector();
  }
  function renderCards() {
    const focused = document.activeElement?.dataset.topologyId;
    cards = new Map();
    layer.replaceChildren();
    for (const item of nodes) {
      const card = element('button', null, 'topology-node');
      card.type = 'button';
      card.dataset.topologyId = item.id;
      card.dataset.kind = item.kind;
      card.dataset.attached = String(item.attached);
      card.title = item.name;
      const icon = element('span', null, 'topology-icon');
      icon.setAttribute('aria-hidden', 'true');
      const labels = element('span', null, 'topology-labels');
      labels.append(element('strong', item.name), element('small', item.label));
      card.append(icon, labels);
      card.onclick = event => {
        if (suppressClick === item.id && event.detail) {suppressClick = undefined;return;}
        select(item.id);
      };
      card.onkeydown = event => {
        const offsets = {ArrowUp:[0,-14],ArrowDown:[0,14],ArrowLeft:[-14,0],ArrowRight:[14,0]};
        if (!event.shiftKey || !offsets[event.key] || !layout.has(item.id)) return;
        event.preventDefault();
        const {left, top} = layout.get(item.id);
        const [dx, dy] = offsets[event.key];
        setPosition(item.id, left + dx, top + dy);
        storePosition(item.id);
      };
      cards.set(item.id, card);
      layer.append(card);
    }
    updateSelection();
    arrange();
    if (focused && !root.hidden) cards.get(focused)?.focus({preventScroll:true});
  }
  function setOptions(select, entries, fallback) {
    const current = select.value;
    select.replaceChildren(...entries.map(([value, name]) => new Option(name, value)));
    select.value = entries.some(([value]) => value === current) ? current : fallback;
  }
  function networkSecurity() {
    const {port, protected:protection, password, band, channel, standard} = form.elements;
    const nativeRadio = state?.wifiBackend === 'kernel' && port.value === 'wifi';
    find('topology-radio-settings').hidden = !nativeRadio;
    const channels = band.value === '5' ? ['36','40','44','48'] : ['1','6','11'];
    setOptions(channel, channels.map(value => [value,value]), channels[0]);
    setOptions(standard, Object.entries(standards).filter(([id]) => id !== 'ac' || band.value === '5'), 'n');
    protection.disabled = port.value !== 'wifi';
    if (protection.disabled) protection.checked = false;
    find('network-create-secret').hidden = !protection.checked;
    password.required = protection.checked;
    password.disabled = !protection.checked;
    if (password.disabled) password.value = '';
  }
  function showEditor(item) {
    editing = item?.id;
    adding = true;
    output.textContent = '';
    form.reset();
    const fields = form.elements;
    fields.port.disabled = Boolean(item);
    fields.ssid.value = item?.name ?? '';
    fields.protected.checked = item?.security === 'password';
    fields.band.value = item?.channel >= 36 ? '5' : '2';
    networkSecurity();
    fields.channel.value = String(item?.channel ?? 1);
    fields.standard.value = item?.standard ?? 'n';
    form.querySelector('button').textContent = item ? 'Save settings' : 'Create network';
    updateSelection();
    renderInspector();
    fields.ssid.focus();
  }
  function actionButton(text, handler, className) {
    const button = element('button', text, className);
    button.type = 'button';
    button.onclick = handler;
    return button;
  }
  function clientForm(item) {
    const setup = element('form', null, 'topology-action-form');
    const heading = element('details', null, 'topology-client-add');
    heading.append(element('summary', '+ Add client'));
    const name = element('input');
    name.required = true;
    name.maxLength = 32;
    name.placeholder = 'Test browser';
    const protocol = element('select');
    setOptions(protocol,Object.entries(traffic),'http');
    const count = element('input');
    count.type = 'number';
    count.min = '1';
    count.max = '12';
    count.value = '4';
    count.required = true;
    for (const [label,input] of [['Client name',name],['Traffic type',protocol],['Requests per run',count]]) {
      const field = element('label',label);
      field.append(input);
      setup.append(field);
    }
    setup.append(element('button','Add client','primary'));
    setup.onsubmit = async event => {
      event.preventDefault();
      if (await changeNetwork({action:'client-add',networkId:item.id,name:name.value.trim(),protocol:protocol.value,count:count.valueAsNumber})) {
        setup.reset();
        heading.open = false;
      }
    };
    heading.append(setup);
    return heading;
  }
  function clientActions(item) {
    const parameters = {networkId:item.parent,clientId:item.clientId};
    actions.append(actionButton('Send test traffic',()=>changeNetwork({...parameters,action:'client-send'})));
    actions.append(actionButton('Capture & run',async()=>{
      const reply = await changeNetwork({...parameters,action:'client-capture'});
      if (!reply?.pcap) return;
      captures.set(item.id,reply);
      if (selected === item.id) renderInspector();
    },'primary'));
    const capture = captures.get(item.id);
    if (capture) {
      const trace = element('details',null,'topology-packets');
      trace.append(element('summary',capture.frames.length + ' packets'),element('pre',capture.frames.join('\n')));
      actions.append(trace,actionButton('Download PCAP',()=>{
        const bytes = Uint8Array.from(atob(capture.pcap),value=>value.charCodeAt(0));
        download(new Blob([bytes],{type:'application/vnd.tcpdump.pcap'}),item.id+'.pcap');
      }));
    }
    actions.append(actionButton('Delete client',async()=>{
      if (!window.confirm('Delete client “' + item.name + '”?')) return;
      if (await changeNetwork({...parameters,action:'client-remove'})) {
        captures.delete(item.id);
        delete positions[item.id];
        saveLayout();
      }
    },'topology-remove'));
  }
  function renderInspector() {
    const item = nodes.find(node => node.id === selected);
    inspector.replaceChildren(element('p', 'Inspector', 'topology-caption'));
    form.hidden = !adding || !ready;
    actions.replaceChildren();
    if (adding) {
      inspector.append(element('h3', editing ? 'Edit access point' : 'New network'));
      return;
    }
    if (!item) return;
    inspector.append(element('h3', item.name), element('p', item.details || 'The guest device in this session.'));
    const rows = element('dl', null, 'topology-properties');
    for (const [name, value] of [
      [item.clientId ? 'Traffic profile' : 'Interface', item.label],
      ['Status', !ready ? 'Powered off' : item.id === 'flipper' ? 'Online' : item.attached ? 'Connected' : 'Available'],
      ...(item.channel ? [['Radio', (item.channel >= 36 ? '5 GHz' : '2.4 GHz') + ' · Channel ' + item.channel + ' · 20 MHz'],['Standard', standards[item.standard]]] : []),
      ...(item.ip ? [['Lab address', item.ip],['Requests per run', String(item.count)]] : []),
      ...(item.endpoint ? [['Test endpoint', 'http://' + item.endpoint + ':8080/']] : []),
    ]) {
      rows.append(element('dt', name), element('dd', value));
    }
    inspector.append(rows);
    if (!ready) {
      inspector.append(element('p', 'Start Linux to connect or create networks.'));
      return;
    }
    if (item.id === 'flipper') return;
    if (item.clientId) {clientActions(item);return;}
    const controls = element('form', null, 'topology-action-form');
    if (!item.attached && item.security === 'password') {
      const label = element('label', 'Test password');
      const password = element('input');
      password.name = 'password';
      password.type = 'password';
      password.autocomplete = 'off';
      password.required = true;
      password.maxLength = 63;
      label.append(password);
      controls.append(label);
    }
    const link = element('button', item.attached ? 'Disconnect' : 'Connect', item.attached ? '' : 'primary');
    link.type = 'submit';
    link.setAttribute('aria-label', link.textContent + ' ' + item.name);
    controls.append(link);
    if (item.custom) {
      const remove = element('button', 'Delete network', 'topology-remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', 'Delete network ' + item.name);
      remove.onclick = async () => {
        if (!window.confirm('Delete lab network “' + item.name + '”?')) return;
        if (!await changeNetwork({action:'remove', networkId:item.id})) return;
        delete positions[item.id];
        saveLayout();
      };
      controls.append(remove);
    }
    controls.onsubmit = event => {
      event.preventDefault();
      if (item.custom) {
        const password = controls.elements.namedItem('password');
        const secret = password?.value ?? '';
        if (password) password.value = '';
        void changeNetwork({action:item.attached ? 'leave' : 'join', networkId:item.id, password:secret});
      } else {
        const disconnect = {
          lab:{wifi:'off'}, guest:{wifi:'off'}, uplink:{ethernet:false}, laptop:{peer:'off'},
        };
        void adjust(item.attached ? disconnect[item.id] : item.settings);
      }
    };
    actions.append(controls);
    if (state?.wifiBackend === 'kernel' && item.custom) {
      if (item.channel) actions.append(actionButton('Edit settings',()=>showEditor(item)));
      actions.append(clientForm(item));
    }
  }

  add.onclick = () => {
    if (adding && !editing) select(selected);
    else showEditor();
  };
  form.onchange = networkSecurity;
  networkSecurity();
  form.onsubmit = async event => {
    event.preventDefault();
    const {ssid, port, protected:protection, password, channel, standard} = form.elements;
    const name = ssid.value.trim(), operation = editing ? 'edit' : 'add';
    const request = {
      action:operation, networkId:editing, name, port:port.value, security:protection.checked ? 'password' : 'open',
      password:password.value, channel:Number(channel.value), standard:standard.value,
    };
    if (!await changeNetwork(request)) return;
    form.reset();
    networkSecurity();
    const target = nodes.find(item => item.custom && !item.clientId && item.name === name);
    select(target?.id ?? 'flipper');
    output.textContent = operation === 'edit' ? 'Settings saved.' : 'Network created.';
    if (target) {
      const card = cards.get(target.id);
      card.scrollIntoView({block:'nearest', inline:'nearest'});
      card.focus({preventScroll:true});
    }
  };
  find('reset-topology').onclick = () => {
    positions = {};
    saveLayout();
    arrange();
    scroll.scrollTo(0, 0);
  };
  layer.addEventListener('pointerdown', event => {
    const card = event.target.closest('.topology-node');
    if (!card || event.button !== 0 || !event.isPrimary) return;
    const id = card.dataset.topologyId;
    const initial = layout.get(id);
    if (!initial) return;
    suppressClick = undefined;
    drag = {id, pointer:event.pointerId, x:event.clientX, y:event.clientY, initial, moving:false};
    card.setPointerCapture(event.pointerId);
  });
  layer.addEventListener('pointermove', event => {
    if (!drag || drag.pointer !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moving && Math.hypot(dx,dy) < 5) return;
    drag.moving = true;
    cards.get(drag.id)?.classList.add('dragging');
    if (cards.has(drag.id)) setPosition(drag.id, drag.initial.left + dx, drag.initial.top + dy);
  });
  function endDrag(event) {
    if (!drag || drag.pointer !== event.pointerId) return;
    const {id, moving} = drag;
    drag = undefined;
    cards.get(id)?.classList.remove('dragging');
    if (moving && layout.has(id)) {
      suppressClick = id;
      storePosition(id);
      select(id);
    }
  }
  layer.addEventListener('pointerup', endDrag);
  layer.addEventListener('lostpointercapture', endDrag);
  new ResizeObserver(arrange).observe(scroll);

  return {
    show(visible) {
      root.hidden = !visible;
      if (visible) {this.update(state, ready, locked);arrange();}
    },
    update(next, online, busy) {
      state = next;
      ready = online;
      locked = busy;
      add.disabled = !ready || locked;
      if (root.hidden) return;
      readLayout();
      const model = topology(ready ? state : null);
      const key = JSON.stringify(model);
      if (signature === key) return;
      signature = key;
      nodes = model;
      if (!ready) adding = false;
      if (!nodes.some(item => item.id === selected)) selected = 'flipper';
      const count = nodes.filter(item => item.attached && item.id !== 'flipper').length;
      find('topology-status').textContent = ready ? count + (count === 1 ? ' active link' : ' active links') + (state?.wifiBackend === 'kernel' ? ' · Kernel Wi-Fi' : ' · Linux online') : 'Linux is powered off';
      renderCards();
      renderInspector();
    },
  };
}
