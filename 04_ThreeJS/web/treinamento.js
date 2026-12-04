/*
  A Casa em Silencio - motor do treinamento (fase 2)
  Le treinamento/cenario_vd_01.json (fases, acoes, pontos, falhas graves, vestigios, variacoes, dialogos, radio).

  Controles
    Computador: clique = usar ferramenta / interagir / botoes   T = ferramentas   R = radio   K = checklist   Q (segurar) = roleta de equipamentos
    Quest:      gatilho = usar ferramenta / botoes / teleporte   A ou X (segurar) = roleta de equipamentos, escolhe com o analogico
                grip (qualquer mao) = lanterna   botao Y ou B = menu do treinamento
  Variacoes forcadas pela URL (para o instrutor):  ?v=agressor:agressivo,faca:pia,vitima:retrata
*/
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export async function iniciar(ctx) {
  const { scene, camera, rig, renderer } = ctx;
  const CEN = await fetch('treinamento/cenario_vd_01.json').then(r => r.json());
  const V = new THREE.Vector3(), V2 = new THREE.Vector3(), Q = new THREE.Quaternion();

  /* ================= estado ================= */
  const S = {
    ativo: false, inicio: 0, fim: 0, variacao: {}, feitos: new Map(), erros: [], graves: [], log: [],
    ferramenta: 'mao', luvas: false, identificado: false, socorroOuvido: false, entrou: false,
    contatoVitima: false, separado: false, algemado: false, desistenciaResolvida: false, criancaAchada: false,
    vestReconhecidos: new Set(), vestFotografados: new Set(), placas: 0, fitas: [], fitaInicio: null,
    tempoFachada: 0, tempoDentro: 0, avisoAgressor: false, faca: null,
    modo: 'avaliacao', apoio: false, agressorAchado: false, rendido: false, abordando: false, quintal: []
  };
  const acoes = {};
  CEN.fases.forEach(f => {
    (f.acoes || []).forEach(a => acoes[a.id] = { ...a, fase: f.id, tipo: 'acao' });
    (f.erros || []).forEach(a => acoes[a.id] = { ...a, fase: f.id, tipo: 'erro' });
    (f.falhas_graves || []).forEach(a => acoes[a.id] = { ...a, fase: f.id, tipo: 'grave' });
  });
  const cond1 = c => {
    const m = c.match(/variacao\.(\w+)\s*(==|!=)\s*'([^']*)'/);
    if (!m) return true;
    return m[2] === '==' ? S.variacao[m[1]] === m[3] : S.variacao[m[1]] !== m[3];
  };
  // "a == 'x' && b != 'y' || c == 'z'"  (&& tem precedencia sobre ||)
  const cond = c => !c || c.split('||').some(ou => ou.split('&&').every(cond1));
  const tempo = () => ((S.fim || performance.now()) - S.inicio) / 1000;
  const fmt = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  function registrar(id, extra = '') {
    const a = acoes[id]; if (!a || !S.ativo) return;
    if (a.tipo === 'acao') {
      if (S.feitos.has(id) || !cond(a.condicao)) return;
      S.feitos.set(id, tempo());
    } else if (a.tipo === 'erro') {
      S.erros.push({ id, texto: a.texto, pontos: a.pontos, t: tempo(), extra });
    } else {
      if (S.graves.some(g => g.id === id)) return;
      S.graves.push({ id, texto: a.texto, pontos: a.pontos, t: tempo(), extra });
      legenda('Instrutor', 'Falha grave registrada: ' + a.texto, 4);
    }
    S.log.push({ t: +tempo().toFixed(1), id, extra });
    status();
  }
  function penalidade(pontos, texto, feedback) {
    S.erros.push({ id: 'conduta', texto, pontos, feedback, t: tempo() });
    S.log.push({ t: +tempo().toFixed(1), id: 'conduta', extra: texto }); status();
  }

  /* ================= paineis 3D (funcionam no computador e no Quest) ================= */
  const paineis = [];
  class Painel {
    constructor(largura = 1.1) {
      this.largura = largura; this.botoes = [];
      this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, toneMapped: false, fog: false }));
      this.mesh.renderOrder = 1000; this.mesh.visible = false; scene.add(this.mesh); paineis.push(this);
      // realce do botao apontado pelo controle (no VR a linha do controle some atras do painel)
      this.realce = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0xf0a340, transparent: true, opacity: .32, depthTest: false, toneMapped: false, fog: false }));
      this.realce.renderOrder = 1001; this.realce.visible = false; this.mesh.add(this.realce);
    }
    apontar(ray) {                                   // devolve o ponto atingido e realca o botao embaixo do raio
      if (!this.mesh.visible) return null;
      const h = ray.intersectObject(this.mesh, false)[0]; if (!h) return null;
      const py = (1 - h.uv.y) * this.H, b = this.botoes.find(b => py >= b.y0 && py <= b.y1);
      if (b) { this.realce.position.set(0, .5 - (b.y0 + b.y1) / 2 / this.H, .001); this.realce.scale.set(1 - 2 * 56 / 1024, (b.y1 - b.y0) / this.H, 1); this.realce.visible = true; }
      return h;
    }
    mostrar({ tag = '', titulo = '', texto = '', botoes = [], longe = 1.15 }) {
      const W = 1024, P = 56, cv = document.createElement('canvas'), g = cv.getContext('2d');
      cv.width = W; cv.height = 2400;
      const linhas = (txt, fonte, maxW) => { g.font = fonte; const out = []; for (const par of String(txt).split('\n')) { let l = ''; for (const w of par.split(' ')) { const t = l ? l + ' ' + w : w; if (g.measureText(t).width > maxW && l) { out.push(l); l = w; } else l = t; } out.push(l); } return out; };
      const lt = titulo ? linhas(titulo, '700 46px Segoe UI, sans-serif', W - 2 * P) : [];
      const lx = texto ? linhas(texto, '400 32px Segoe UI, sans-serif', W - 2 * P) : [];
      let y = P; const H0 = P + (tag ? 40 : 0) + lt.length * 56 + (lx.length ? 16 + lx.length * 44 : 0) + botoes.length * 92 + P + 10;
      cv.height = Math.min(2400, H0);
      g.fillStyle = 'rgba(11,14,22,.95)'; g.beginPath(); g.roundRect(0, 0, W, cv.height, 22); g.fill();
      g.strokeStyle = 'rgba(240,163,64,.5)'; g.lineWidth = 3; g.stroke();
      if (tag) { g.fillStyle = '#f0a340'; g.font = '500 24px Consolas, monospace'; g.fillText(tag.toUpperCase(), P, y + 22); y += 40; }
      g.fillStyle = '#efe9df'; g.font = '700 46px Segoe UI, sans-serif'; lt.forEach(l => { g.fillText(l, P, y + 44); y += 56; });
      if (lx.length) { y += 16; g.fillStyle = 'rgba(239,233,223,.86)'; g.font = '400 32px Segoe UI, sans-serif'; lx.forEach(l => { g.fillText(l, P, y + 32); y += 44; }); }
      y += 10; this.botoes = [];
      for (const b of botoes) {
        y += 12; const h = 72;
        g.fillStyle = b.cor || 'rgba(240,163,64,.14)'; g.beginPath(); g.roundRect(P, y, W - 2 * P, h, 12); g.fill();
        g.strokeStyle = 'rgba(240,163,64,.55)'; g.lineWidth = 2; g.stroke();
        g.fillStyle = '#efe9df'; g.font = '600 30px Segoe UI, sans-serif';
        let rot = b.label; while (g.measureText(rot).width > W - 2 * P - 40 && rot.length > 4) rot = rot.slice(0, -2);
        if (rot !== b.label) rot = rot.slice(0, -1) + '…';
        g.fillText(rot, P + 20, y + 46);
        this.botoes.push({ ...b, y0: y, y1: y + h }); y += h + 8;
      }
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      this.mesh.material.map?.dispose(); this.mesh.material.map = tex; this.mesh.material.needsUpdate = true;
      this.H = cv.height; this.mesh.scale.set(this.largura, this.largura * cv.height / W, 1);
      camera.getWorldPosition(V); camera.getWorldDirection(V2); V2.y = 0; V2.normalize();
      this.mesh.position.copy(V).addScaledVector(V2, longe); this.mesh.position.y = V.y - .08;
      this.mesh.lookAt(V.x, this.mesh.position.y, V.z); this.mesh.visible = true;
      return this;
    }
    esconder() { this.mesh.visible = false; this.realce.visible = false; }
    clique(ray) {
      if (!this.mesh.visible) return false;
      const h = ray.intersectObject(this.mesh, false)[0]; if (!h) return false;
      const py = (1 - h.uv.y) * this.H, b = this.botoes.find(b => py >= b.y0 && py <= b.y1);
      if (b && b.acao) b.acao();
      return true;
    }
  }
  const menu = new Painel(1.1), dialogo = new Painel(1.15);
  const cursorVR = new THREE.Mesh(new THREE.CircleGeometry(.012, 20), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, toneMapped: false, fog: false }));
  cursorVR.renderOrder = 1003; cursorVR.visible = false; scene.add(cursorVR);
  // chamado a cada quadro pelo index.html com o raio de cada controle; devolve o acerto de cada raio (ou null)
  function apontar(raios) {
    for (const p of paineis) p.realce.visible = false;
    let ultimo = null;
    const hs = raios.map(r => { let h = null; for (const p of paineis) h = p.apontar(r) || h; if (h) ultimo = h; return h; });
    cursorVR.visible = !!ultimo;
    if (ultimo) { cursorVR.position.copy(ultimo.point); cursorVR.quaternion.copy(ultimo.object.quaternion); cursorVR.translateZ(.002); }
    return hs;
  }
  const fecharPaineis = () => paineis.forEach(p => p.esconder());

  /* legenda presa a camera */
  const lcv = document.createElement('canvas'); lcv.width = 1400; lcv.height = 200;
  const ltex = new THREE.CanvasTexture(lcv); ltex.colorSpace = THREE.SRGBColorSpace;
  const leg = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.0 * 200 / 1400), new THREE.MeshBasicMaterial({ map: ltex, transparent: true, depthTest: false, toneMapped: false, fog: false }));
  leg.position.set(0, -.3, -.95); leg.renderOrder = 1001; leg.visible = false; camera.add(leg);
  let legAte = 0;
  function legenda(quem, texto, seg = 4) {
    const g = lcv.getContext('2d'); g.clearRect(0, 0, 1400, 200);
    g.fillStyle = 'rgba(5,7,12,.82)'; g.beginPath(); g.roundRect(0, 0, 1400, 200, 18); g.fill();
    g.fillStyle = '#f0a340'; g.font = '600 34px Segoe UI, sans-serif'; g.fillText(quem, 36, 54);
    g.fillStyle = '#efe9df'; g.font = '400 38px Segoe UI, sans-serif';
    let l = '', y = 108; for (const w of texto.split(' ')) { const t = l ? l + ' ' + w : w; if (g.measureText(t).width > 1330 && l) { g.fillText(l, 36, y); y += 46; l = w; } else l = t; } g.fillText(l, 36, y);
    ltex.needsUpdate = true; legAte = performance.now() + seg * 1000;
    const vr = renderer.xr.isPresenting; leg.visible = vr;          // no VR: legenda no espaco; no computador: faixa HTML
    const hl = document.getElementById('legendaHTML'); if (hl && !vr) { hl.innerHTML = `<b>${quem}:</b> ${texto}`; hl.hidden = false; }
  }
  // catalogo de vozes gravadas (cenario -> vozes.falas): o texto falado encontra o arquivo
  const VOZ = new Map((CEN.vozes?.falas || []).map(f => [f.texto, f.arquivo]));
  const gravacao = texto => { const a = VOZ.get(texto); return a && window.__som?.tem(a) ? a : null; };
  const duracaoFala = texto => { const a = gravacao(texto); return a ? window.__som.duracao(a) : Math.max(2.6, texto.length / 14); };
  const espera = ms => new Promise(r => setTimeout(r, ms));
  function falar(quem, texto, voz = 'f') {
    const npc = npcPorNome(quem), arq = gravacao(texto);
    if (arq) {                                            // voz gravada: sai da personagem (ou do radio/telefone)
      const seg = window.__som.duracao(arq);
      legenda(quem, texto, seg + .6);
      const med = window.__som.tocar(arq, npc ? npc.position.clone().setY(1.55) : null, !!npc);
      if (npc) npc.userData.fala = { medidor: typeof med === 'function' ? med : null, sintetica: typeof med !== 'function', ate: performance.now() + seg * 1000 };
      return espera(seg * 1000);
    }
    const seg = Math.max(3, texto.length / 14);
    legenda(quem, texto, seg);
    const p = vozSintetica(texto, voz);
    if (npc) { const f = { sintetica: true, ate: performance.now() + (p ? seg + 6 : seg * .8) * 1000 }; npc.userData.fala = f; p?.then(() => { if (npc.userData.fala === f) npc.userData.fala = null; }); }
    return p;
  }
  const npcPorNome = quem => ({ 'Vítima': npcs.vitima, 'Agressor': npcs.agressor, 'Vizinho': npcs.vizinho, 'Criança': npcs.crianca })[String(quem).split(' ')[0]];
  // voz do navegador (pt-BR). Retorna uma promessa que termina quando a fala acaba (ou null sem voz)
  function vozSintetica(texto, voz = 'f') {
    if (S.voz === false || !('speechSynthesis' in window)) return null;
    const vs = speechSynthesis.getVoices().filter(v => v.lang && v.lang.replace('_', '-').startsWith('pt'));
    if (!vs.length) return null;
    try {
      const u = new SpeechSynthesisUtterance(texto); u.lang = 'pt-BR';
      const br = vs.filter(v => /BR/i.test(v.lang)), lista = br.length ? br : vs;
      const fem = lista.filter(v => /francisca|thalita|maria|luciana|feminin|female|google/i.test(v.name));
      const mas = lista.filter(v => /antonio|daniel|ricardo|masculin|male/i.test(v.name) && !/female/i.test(v.name));
      u.voice = (voz === 'm' ? mas[0] : fem[0]) || lista[(voz === 'm' ? 1 : 0) % lista.length];
      u.pitch = voz === 'c' ? 1.6 : voz === 'm' ? .85 : 1.05; u.rate = voz === 'm' ? 1 : .95;
      return new Promise(r => { u.onend = u.onerror = () => r(); speechSynthesis.speak(u); });
    } catch (e) { return null; }
  }
  if ('speechSynthesis' in window) speechSynthesis.getVoices();      // o Chrome carrega a lista de vozes na primeira chamada

  /* fala com audio gravado (06_Audio/brutos/<audio>.mp3) ou voz sintetica, legenda e gesto; termina quando a fala acaba */
  async function dizer(npc, quem, linha, voz = 'f') {
    const { texto, gesto } = linha, audio = linha.audio || VOZ.get(texto);
    const som = window.__som, gravado = audio && som?.tem(audio);
    const seg = gravado ? som.duracao(audio) : Math.max(2.5, texto.length / 13);
    legenda(quem, texto, seg + .6);
    if (npc && gesto) animar(npc, gesto, seg + 1.5);
    if (gravado) {
      const med = som.tocar(audio, npc ? npc.position.clone().setY(1.55) : null, true);
      const f = npc && { medidor: typeof med === 'function' ? med : null, sintetica: typeof med !== 'function', ate: performance.now() + seg * 1000 };
      if (npc) npc.userData.fala = f;
      await espera(seg * 1000 + 350); if (npc?.userData.fala === f) npc.userData.fala = null; return;
    }
    const p = vozSintetica(texto, voz);
    const f = npc && { sintetica: true, ate: performance.now() + (p ? seg + 6 : seg) * 1000 };
    if (npc) npc.userData.fala = f;
    await (p ? Promise.race([p, espera(seg * 1000 + 6000)]) : espera(seg * 1000));
    if (npc?.userData.fala === f) npc.userData.fala = null;
    await espera(350);
  }
  let narrando = false;
  function liberarAgressor() {
    const a = S.agressorPendente; if (!a) return;
    S.agressorPendente = null; npcs.agressor = a; scene.add(a);
  }
  async function relatoVitima() {
    liberarAgressor();
    const v = npcs.vitima; if (!v || narrando) return;
    narrando = true;
    try {
      const R = CEN.relato_vitima || {};
      const linhas = (['minimiza', 'retrata'].includes(S.variacao.vitima) && R.minimiza) ? R.minimiza : (R.completo || []);
      for (const l of linhas) if (cond(l.condicao)) await dizer(v, 'Vítima', l, 'f');
      animar(v, 'parada');
    } finally { narrando = false; }
  }

  /* som simples (batida na porta, obturador da camera) */
  let AC = null;
  function som(tipo) {
    const arq = { porta: 'batida_porta', foto: 'obturador', fita: 'fita_zebrada', algemas: 'algemas', radio: 'radio_bip' }[tipo];
    if (arq && window.__som?.tocar(arq)) return;           // usa o arquivo de 06_Audio se existir
    if (tipo === 'fita' || tipo === 'algemas' || tipo === 'radio') return;
    try {
      AC = AC || new AudioContext();
      const n = AC.createBufferSource(), b = AC.createBuffer(1, AC.sampleRate * .25, AC.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (tipo === 'porta' ? 900 : 300));
      n.buffer = b; const gn = AC.createGain(); gn.gain.value = tipo === 'porta' ? .9 : .4; n.connect(gn).connect(AC.destination); n.start();
      if (tipo === 'porta') { for (const t of [.35, .7]) { const n2 = AC.createBufferSource(); n2.buffer = b; n2.connect(gn); n2.start(AC.currentTime + t); } }
    } catch (e) { }
  }

  /* ================= personagens provisorios (fase 3 troca por modelos reais) ================= */
  function boneco(nome, corRoupa, altura = 1.7, corCalca = 0x2b2f3a) {
    const g = new THREE.Group(), s = altura / 1.7; g.name = 'NPC_' + nome;
    const pele = new THREE.MeshStandardMaterial({ color: 0xb98a68, roughness: .7 });
    const roupa = new THREE.MeshStandardMaterial({ color: corRoupa, roughness: .85 });
    const calca = new THREE.MeshStandardMaterial({ color: corCalca, roughness: .85 });
    const cap = (r, l, m, x, y, z, rz = 0) => { const k = new THREE.Mesh(new THREE.CapsuleGeometry(r * s, l * s, 4, 12), m); k.position.set(x * s, y * s, z * s); k.rotation.z = rz; g.add(k); return k; };
    cap(.075, .7, calca, -.1, .44, 0); cap(.075, .7, calca, .1, .44, 0);
    cap(.17, .4, roupa, 0, 1.14, 0);
    cap(.055, .52, roupa, -.25, 1.1, 0, .1); const bracoD = cap(.055, .52, roupa, .25, 1.1, 0, -.1);
    cap(.05, .05, pele, 0, 1.47, 0);
    const cab = new THREE.Mesh(new THREE.SphereGeometry(.115 * s, 24, 16), pele); cab.position.set(0, 1.62 * s, 0); g.add(cab);
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(.38 * s, .38 * s, altura, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = altura / 2; hit.userData.npc = nome; g.add(hit);
    const ecv = document.createElement('canvas'); ecv.width = 256; ecv.height = 64; const eg = ecv.getContext('2d');
    eg.fillStyle = 'rgba(5,7,12,.7)'; eg.beginPath(); eg.roundRect(0, 0, 256, 64, 14); eg.fill();
    eg.fillStyle = '#efe9df'; eg.font = '600 32px Segoe UI, sans-serif'; eg.textAlign = 'center'; eg.fillText(nome, 128, 44);
    const et = new THREE.CanvasTexture(ecv); et.colorSpace = THREE.SRGBColorSpace;
    const rotulo = new THREE.Sprite(new THREE.SpriteMaterial({ map: et, depthTest: true, transparent: true, fog: false }));
    rotulo.scale.set(.5, .125, 1); rotulo.position.y = altura + .25; rotulo.renderOrder = 999; rotulo.visible = false; g.add(rotulo);   // nomes ocultos
    g.userData = { hit, bracoD, rotulo, nome };
    return g;
  }
  /* personagens reais (Rocketbox, licenca MIT) convertidos para personagens/*.glb; se faltar, usa o boneco */
  const modelos = {};
  const modelosProntos = fetch('personagens/manifest.json').then(r => r.ok ? r.json() : {}).then(man => {
    const gl = new GLTFLoader();
    return Promise.all(Object.entries(man).map(([papel, info]) => gl.loadAsync(info.arquivo).then(g => { modelos[papel] = g; }).catch(() => { })));
  }).catch(() => { });
  // modo exploracao (antes de iniciar o treinamento): personagens, rastros e a faca do quintal ja aparecem na cena
  function cenaExploracao() {
    S.variacao = { agressor: 'escondido', crianca: 'quarto', vizinho: 'presente', faca: 'quintal', vitima: 'colabora', reacao: 'rende_se', fuga: 'nao' };
    criarNPCs(); montarQuintal();
  }
  modelosProntos.then(() => { if (!S.ativo && Object.keys(modelos).length) cenaExploracao(); });
  function personagem(papel, nome, cor, altura, calca) {
    const base = modelos[papel];
    if (!base) return boneco(nome, cor, altura, calca);
    const g = new THREE.Group(); g.name = 'NPC_' + nome;
    const m = SkeletonUtils.clone(base.scene);
    m.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
    g.add(m);
    const mixer = new THREE.AnimationMixer(m), acoes = {};
    // quedas do Mixamo: o glTF guarda o tempo do corte (o clipe comeca em ~0,8-1 s) e o personagem ficava parado na
    // primeira pose ate a queda comecar. Desloca as chaves para o clipe comecar em 0: cai na hora do tiro
    for (const clip of base.animations) if (/^morrendo/.test(clip.name)) {
      const t0 = Math.min(...clip.tracks.map(t => t.times[0]));
      // varias trilhas (ossos) dividem a mesma lista de tempos do glTF: desloca cada lista uma vez so
      if (t0 > 0) { for (const tempos of new Set(clip.tracks.map(t => t.times))) for (let i = 0; i < tempos.length; i++) tempos[i] -= t0; clip.resetDuration(); }
    }
    for (const clip of base.animations) acoes[clip.name.replace(/\.\d+$/, '')] = mixer.clipAction(clip);
    const parada = acoes.parada || Object.values(acoes)[0];
    if (parada) { parada.play(); parada.time = Math.random() * parada.getClip().duration; }
    // area de clique: cilindro do chao ao topo da cabeca (a altura acompanha a pose a cada quadro: em pe, agachado, escalando)
    const alt = altura;
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(.42, .42, 1, 10), new THREE.MeshBasicMaterial({ visible: false }));
    hit.scale.y = alt; hit.position.y = alt / 2; hit.userData.npc = nome; g.add(hit);
    const ecv = document.createElement('canvas'); ecv.width = 256; ecv.height = 64; const eg = ecv.getContext('2d');
    eg.fillStyle = 'rgba(5,7,12,.7)'; eg.beginPath(); eg.roundRect(0, 0, 256, 64, 14); eg.fill();
    eg.fillStyle = '#efe9df'; eg.font = '600 32px Segoe UI, sans-serif'; eg.textAlign = 'center'; eg.fillText(nome, 128, 44);
    const et = new THREE.CanvasTexture(ecv); et.colorSpace = THREE.SRGBColorSpace;
    const rotulo = new THREE.Sprite(new THREE.SpriteMaterial({ map: et, depthTest: true, transparent: true, fog: false }));
    rotulo.scale.set(.5, .125, 1); rotulo.position.y = alt + .25; rotulo.visible = false; g.add(rotulo);   // nomes ocultos
    const mao = m.getObjectByName('Bip01_R_Hand') || m.getObjectByName('Bip01 R Hand');
    g.userData = { hit, rotulo, nome, mixer, acoes, atual: parada, modelo: m, bracoD: mao || g, real: true, rosto: montarRosto(m), olhar: montarOlhar(m) };
    return g;
  }
  /* rosto: boca acompanha o volume da fala e as palpebras piscam (ossos faciais do esqueleto adulto) */
  function montarRosto(m) {
    const jaw = m.getObjectByName('Bip01_MJaw');
    if (!jaw) return null;                                   // crianca (Bip02) tem eixos diferentes: fica sem
    const palp = [['Bip01_REyeBlinkTop', -1.25], ['Bip01_LEyeBlinkTop', -1.25], ['Bip01_REyeBlinkBottom', .35], ['Bip01_LEyeBlinkBottom', .35]]
      .map(([n, k]) => { const b = m.getObjectByName(n); return b && { b, base: b.position.clone(), k }; }).filter(Boolean);
    return { jaw, jawBase: jaw.quaternion.clone(), escrito: null, boca: 0, palp, piscaIni: 0, proxPisca: performance.now() + 1000 + Math.random() * 3000 };
  }
  const QZ = new THREE.Quaternion(), EIXO_Z = new THREE.Vector3(0, 0, 1);
  /* olhar: pescoco e cabeca acompanham o policial quando ele chega perto. A frente do rosto e medida na pose de
     repouso (modelo olhando para +Z) e guardada no espaco do osso da cabeca: funciona em qualquer esqueleto */
  function montarOlhar(m) {
    let cabeca, pescoco, olhoE, olhoD;
    m.traverse(o => { if (!o.isBone) return;
      if (/_Head$/.test(o.name)) cabeca = o; else if (/_Neck$/.test(o.name)) pescoco = o;
      else if (/_LEye$/.test(o.name)) olhoE = o; else if (/_REye$/.test(o.name)) olhoD = o; });
    if (!(cabeca && olhoE && olhoD)) return null;
    // base de cada osso: se a animacao nao mexe nele (trilha constante removida na exportacao), o giro nao pode acumular
    const ossos = [pescoco, cabeca].filter(Boolean).map(b => ({ b, base: b.quaternion.clone(), escrito: null }));
    m.updateMatrixWorld(true);
    const frenteLocal = new THREE.Vector3(0, 0, 1).applyQuaternion(cabeca.getWorldQuaternion(new THREE.Quaternion()).invert());
    return { cabeca, pescoco, olhoE, olhoD, ossos, frenteLocal, peso: 0 };
  }
  const OV1 = new THREE.Vector3(), OV2 = new THREE.Vector3(), OV3 = new THREE.Vector3(), OQ1 = new THREE.Quaternion(), OQ2 = new THREE.Quaternion(), OQ3 = new THREE.Quaternion(), OQ0 = new THREE.Quaternion();
  const AH = new THREE.Vector3();
  function ajustarAreaClique(n) {
    const u = n.userData, cab = u.olhar?.cabeca; if (!cab || !u.hit) return;
    cab.getWorldPosition(AH);
    const h = Math.max(.6, AH.y - n.position.y + .2);    // ate o topo da cabeca
    u.hit.scale.y = h; u.hit.position.y = h / 2;
  }
  function girarNoMundo(osso, q, fracao, maxAng) {       // aplica parte de uma rotacao do mundo ao osso, com limite
    OQ3.copy(OQ0).slerp(q, fracao);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(OQ3.w)));
    if (ang > maxAng) { const parcial = OQ3.clone(); OQ3.copy(OQ0).slerp(parcial, maxAng / ang); }   // para no limite
    osso.parent.getWorldQuaternion(OQ1); osso.getWorldQuaternion(OQ2);
    osso.quaternion.copy(OQ1.invert().multiply(OQ3.multiply(OQ2)));
    osso.updateMatrixWorld(true);
  }
  function frenteCabeca(o) {
    o.olhoE.getWorldPosition(OV1); o.olhoD.getWorldPosition(OV2); OV1.add(OV2).multiplyScalar(.5);   // OV1 = ponto entre os olhos
    return OV3.copy(o.frenteLocal).applyQuaternion(o.cabeca.getWorldQuaternion(OQ2)).normalize();
  }
  function olhar(n, dt, posPolicial) {
    const o = n.userData.olhar; if (!o) return;
    const perto = n.visible && !n.userData.destino && n.position.distanceTo(OV1.copy(posPolicial).setY(n.position.y)) < 4.5;
    o.peso += ((perto ? 1 : 0) - o.peso) * Math.min(1, dt * 2.5);
    for (const x of o.ossos) {                            // parte da pose da animacao deste quadro (ou da base)
      if (x.escrito && x.b.quaternion.equals(x.escrito)) x.b.quaternion.copy(x.base); else x.base.copy(x.b.quaternion);
      x.escrito = null;
    }
    if (o.peso < .01) return;
    n.updateMatrixWorld(true);
    for (const [osso, fr, max] of [[o.pescoco, .4, .55], [o.cabeca, 1, .75]]) {
      if (!osso) continue;
      const frente = frenteCabeca(o).clone(), alvo = OV2.copy(posPolicial).sub(OV1).normalize();
      girarNoMundo(osso, OQ0.clone().setFromUnitVectors(frente, alvo), fr * o.peso, max);
    }
    for (const x of o.ossos) x.escrito = x.b.quaternion.clone();
  }
  function animarRosto(n, dt, agora) {
    const r = n.userData.rosto; if (!r) return;
    let alvo = 0; const f = n.userData.fala;
    if (f) {
      if (agora > f.ate) n.userData.fala = null;
      else if (f.medidor) alvo = Math.pow(Math.min(1, Math.max(0, f.medidor() - .06) / .75), .8);   // silencio ~0,04; fala 0,3 a 0,8
      else if (f.sintetica) alvo = Math.max(0, .3 + .45 * Math.sin(agora * .019) * Math.sin(agora * .0063 + 1.7));   // ritmo de silabas
    }
    r.boca += (alvo - r.boca) * Math.min(1, dt * (alvo > r.boca ? 28 : 14));
    const q = r.jaw.quaternion;
    if (r.escrito && q.equals(r.escrito)) q.copy(r.jawBase);   // a animacao nao mexeu na mandibula neste quadro
    q.multiply(QZ.setFromAxisAngle(EIXO_Z, r.boca * .17)); r.escrito = q.clone();     // ate ~10 graus de abertura
    // piscar: ~150 ms fechando e abrindo, a cada 2,5 a 6,5 s
    if (agora > r.proxPisca) { r.piscaIni = agora; r.proxPisca = agora + 2500 + Math.random() * 4000; }
    const t = (agora - r.piscaIni) / 75, k = t < 1 ? t : t < 2 ? 2 - t : 0;
    for (const p of r.palp) { p.b.position.copy(p.base); p.b.position.x += p.k * k; }
  }
  const AGACHADO = new Set(['escondido', 'rendido', 'algemado_agachado']);
  function animar(npc, nome, segundos = 6, fade = .5) {
    const u = npc?.userData; if (!u?.real || u.caido === 'pistola') return;      // baleado fica caido
    if (u.algemado && !nome.startsWith('algemado'))       // algemado: maos sempre nas costas
      nome = nome === 'andando' || nome === 'correndo' ? 'algemado_andando'
        : AGACHADO.has(nome) || (AGACHADO.has(u.pose) && nome !== 'parada') ? 'algemado_agachado' : 'algemado';
    if (!u.acoes[nome]) return;
    u.pose = nome;
    const nova = u.acoes[nome];
    if (u.atual !== nova) { nova.reset().play(); u.atual?.crossFadeTo(nova, fade, false); u.atual = nova; }
    clearTimeout(u.volta);
    if (nome !== 'parada' && u.acoes.parada) u.volta = setTimeout(() => animar(npc, AGACHADO.has(u.pose) ? u.pose : 'parada'), segundos * 1000);
  }
  const npcs = {};
  function criarNPCs() {
    Object.values(npcs).forEach(n => { scene.remove(n); if (n.userData.algemas) scene.remove(n.userData.algemas.g); }); for (const k in npcs) delete npcs[k];
    S.agressorPendente = null;
    const v = personagem('vitima', 'Vítima', 0x9b2d3a, 1.64, 0x3a3f55); v.position.set(-3.1, 0, 0.7); v.rotation.y = 2.4;
    if (!v.userData.real) {
      const lesao = new THREE.MeshStandardMaterial({ color: 0x6a1010, roughness: .5 });
      const l1 = new THREE.Mesh(new THREE.SphereGeometry(.018, 8, 6), lesao); l1.position.set(.03, 1.52, .1); v.add(l1);
      const l2 = new THREE.Mesh(new THREE.SphereGeometry(.03, 8, 6), lesao); l2.position.set(.27, 1.05, .05); v.add(l2);
    }
    npcs.vitima = v; scene.add(v);
    const va = S.variacao.agressor;
    if (va !== 'fugiu') {
      const a = personagem('agressor', 'Agressor', 0x3d4045, 1.78);
      if (va === 'escondido') { a.position.set(10.5, 0, -1.25); a.rotation.y = -.6; }   // agachado na grama ao lado da casa, atras do arbusto
      else { a.position.set(3.6, 0, -1.6); a.rotation.y = -2.2; }
      // escondido no quintal: so entra na cena depois que o policial conversa com a vitima (ela conta que ele esta por perto)
      if (va === 'escondido') S.agressorPendente = a; else { npcs.agressor = a; scene.add(a); }
      if (va === 'escondido') animar(a, a.userData.acoes?.escondido ? 'escondido' : 'nervoso', 1e6);
      else if (va === 'agressivo') animar(a, 'parada'); else animar(a, 'nervoso', 1e6);
      if (S.variacao.faca === 'na_mao') {
        S.faca = faca();
        if (a.userData.real) encaixarNaMao(S.faca, a);
        else S.faca.position.set(0, -.3, 0);
        a.userData.bracoD.add(S.faca);
      }
    }
    if (S.variacao.faca === 'pia') { S.faca = faca(); S.faca.position.set(5.55, .935, -0.9); S.faca.rotation.y = .4; scene.add(S.faca); }
    const vc = S.variacao.crianca;
    const c = personagem('crianca', 'Criança', 0x2a6f97, 1.15, 0x1e2a44);
    if (vc === 'quarto') c.position.set(-6.55, 0, 2.05); else if (vc === 'corredor') c.position.set(-5.5, 0, 2.6); else c.position.set(5.0, 0, 14.9);
    c.rotation.y = 1.4; npcs.crianca = c; scene.add(c);
    if (S.variacao.vizinho === 'presente' || vc === 'vizinha') {
      const n = personagem('vizinho', 'Vizinho', 0x3d6b3a, 1.72); n.position.set(4.2, .1, 14.7); n.rotation.y = Math.PI; npcs.vizinho = n; scene.add(n);
    }
  }
  // faca empunhada: cabo atravessando o punho fechado (do dedo minimo para o indicador), lamina saindo do lado do polegar.
  // Calculado pelos ossos da mao do Rocketbox (em centimetros; dedos para +X); a palma e o lado voltado para o quadril
  function encaixarNaMao(obj, npc) {
    const mao = npc.userData.bracoD, osso = k => mao.getObjectByName('Bip01_R_Finger' + k);
    const f1 = osso(1)?.position, f4 = osso(4)?.position;
    if (!f1 || !f4) { obj.scale.setScalar(100); obj.rotation.set(0, Math.PI / 2, 0); return; }
    npc.updateMatrixWorld(true);
    const quadril = mao.worldToLocal((npc.userData.modelo.getObjectByName('Bip01_Pelvis') || npc).getWorldPosition(new THREE.Vector3()));
    const palma = Math.sign(quadril.y) || 1;
    const eixo = f1.clone().sub(f4).normalize();                                   // cabo: do minimo para o indicador (lamina para o polegar)
    const largura = new THREE.Vector3(1, 0, 0).addScaledVector(eixo, -eixo.x).normalize();   // fio da lamina para o lado das pontas dos dedos
    const esp = new THREE.Vector3().crossVectors(eixo, largura);
    obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(largura, esp, eixo));
    obj.position.copy(f1).add(f4).multiplyScalar(.5).multiplyScalar(.8).setY(palma * 2.4);     // dentro da mao fechada, junto a palma
    obj.scale.setScalar(100);
  }
  // faca do autor (modelos/faca.glb: cabo na origem, lamina para +Z, deitada); enquanto nao carrega, duas caixas no lugar
  let facaModelo = null;
  const facaPronta = new GLTFLoader().loadAsync('modelos/faca.glb').then(g => { facaModelo = g.scene; }).catch(() => { });
  function vestirFaca(g) {
    if (!facaModelo) return;
    g.children.filter(c => c.userData.provisoria).forEach(c => g.remove(c));
    g.add(realcar(facaModelo.clone()));
  }
  function faca() {
    const g = new THREE.Group(); g.name = 'Faca';
    if (facaModelo) vestirFaca(g);
    else {
      const lam = new THREE.Mesh(new THREE.BoxGeometry(.03, .004, .2), new THREE.MeshStandardMaterial({ color: 0xc8ccd0, metalness: 1, roughness: .25 }));
      lam.position.z = .14; lam.userData.provisoria = true; g.add(lam);
      const cabo = new THREE.Mesh(new THREE.BoxGeometry(.025, .02, .11), new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: .6 }));
      cabo.userData.provisoria = true; g.add(cabo);
      facaPronta.then(() => vestirFaca(g));
    }
    const hit = new THREE.Mesh(new THREE.SphereGeometry(.25, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.userData.faca = true; g.add(hit);
    g.userData.hit = hit; return g;
  }

  /* vestigios: esferas invisiveis nas posicoes do cenario */
  const vestHits = [];
  for (const vv of CEN.vestigios) {
    if (vv.id === 'V12' || vv.externo) continue;    // a faca e um objeto proprio; externos: montarQuintal()
    const h = new THREE.Mesh(new THREE.SphereGeometry(.4, 10, 8), new THREE.MeshBasicMaterial({ visible: false }));
    h.position.fromArray(vv.pos); h.userData.vest = vv; scene.add(h); vestHits.push(h);
  }
  /* porta da varanda (vidro de correr aberto) e portao */
  const porta = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.4, .6), new THREE.MeshBasicMaterial({ visible: false }));
  porta.position.set(0, 1.2, 4.2); porta.userData.porta = true; scene.add(porta);

  /* marcadores (placas numeradas) e fita zebrada */
  function placa(pos) {
    S.placas++;
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 128; const g = cv.getContext('2d');
    g.fillStyle = '#f2c200'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#111'; g.font = '800 84px Segoe UI, sans-serif'; g.textAlign = 'center'; g.fillText(String(S.placas), 64, 96);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: .6, side: THREE.DoubleSide });
    const gr = new THREE.Group();
    for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(.1, .12), m); p.position.set(0, .055, s * .025); p.rotation.x = s * .4; gr.add(p); }
    gr.position.copy(pos); camera.getWorldPosition(V); gr.lookAt(V.x, pos.y, V.z); scene.add(gr);
    return gr;
  }
  const fitaTex = (() => { const cv = document.createElement('canvas'); cv.width = 256; cv.height = 32; const g = cv.getContext('2d');
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#111' : '#f2c200'; g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32 + 32, 0); g.lineTo(i * 32 + 16, 32); g.lineTo(i * 32 - 16, 32); g.fill(); }
    const t = new THREE.CanvasTexture(cv); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; })();
  /* guia da fita: depois das fotos, mostra onde isolar a sala e o jantar (modo treino e historia) */
  const LINHAS_FITA = [
    { nome: 'divisa com a cozinha', a: [3.0, 0, -3.3], b: [3.0, 0, 3.7] },
    { nome: 'entrada da casa', a: [-2.6, 0, 3.75], b: [3.0, 0, 3.7] },
  ];
  const guiaFita = { grupo: null, linhas: [] };
  const matGuia = new THREE.MeshBasicMaterial({ color: 0xffc400, transparent: true, opacity: .45, depthWrite: false, fog: false });
  function mostrarGuiaFita() {
    if (guiaFita.grupo || S.modo === 'avaliacao') return;
    const g = new THREE.Group(); scene.add(g); guiaFita.grupo = g; guiaFita.linhas = [];
    for (const L of LINHAS_FITA) {
      const a = new THREE.Vector3(...L.a), b = new THREE.Vector3(...L.b), objs = [];
      for (const p of [a, b]) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(.16, .7, 16, 1, true), matGuia); cone.position.copy(p).setY(.35); g.add(cone); objs.push(cone);
        const anel = new THREE.Mesh(new THREE.RingGeometry(.22, .3, 24), matGuia); anel.rotation.x = -Math.PI / 2; anel.position.copy(p).setY(.01); g.add(anel); objs.push(anel);
      }
      const d = b.clone().sub(a), comp = d.length(), n = Math.floor(comp / .3);
      for (let k = 0; k < n; k += 2) {                    // tracejado no chao
        const tr = new THREE.Mesh(new THREE.PlaneGeometry(.18, .05), matGuia);
        tr.rotation.set(-Math.PI / 2, 0, -Math.atan2(d.z, d.x)); tr.position.copy(a).addScaledVector(d, (k + .5) / n).setY(.012); g.add(tr); objs.push(tr);
      }
      guiaFita.linhas.push({ ...L, va: a, vb: b, objs, feita: false });
    }
    legenda('Isolamento', 'Agora isole a sala e o jantar: pegue a Fita (Y/B → Ferramentas → Fita) e ligue os cones amarelos marcados no chão.', 7);
  }
  function encaixeGuia(p) {                               // clique perto de um cone vale o ponto exato do cone
    if (!guiaFita.grupo) return p;
    let melhor = null, dist = .8;
    for (const L of guiaFita.linhas) for (const q of [L.va, L.vb]) { const dd = Math.hypot(q.x - p.x, q.z - p.z); if (dd < dist) { dist = dd; melhor = q; } }
    return melhor ? melhor.clone().setY(p.y) : p;
  }
  function conferirGuia(a, b) {
    for (const L of guiaFita.linhas) {
      if (L.feita) continue;
      const ok = (a.distanceTo(L.va) < .3 && b.distanceTo(L.vb) < .3) || (a.distanceTo(L.vb) < .3 && b.distanceTo(L.va) < .3);
      if (!ok) continue;
      L.feita = true; L.objs.forEach(o => o.visible = false);
      const falta = guiaFita.linhas.filter(x => !x.feita).length;
      legenda('Isolamento', falta ? `Fita da ${L.nome} colocada. Falta ${falta} linha.` : 'Área isolada. Agora solicite a perícia pelo rádio.', 4);
    }
  }
  function limparGuiaFita() { if (guiaFita.grupo) scene.remove(guiaFita.grupo); guiaFita.grupo = null; guiaFita.linhas = []; }
  function fita(a, b) {
    const d = b.clone().sub(a), L = Math.hypot(d.x, d.z); if (L < .3) return;
    const t = fitaTex.clone(); t.needsUpdate = true; t.repeat.set(L / .5, 1);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(L, .07), new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, roughness: .6 }));
    m.position.set((a.x + b.x) / 2, Math.max(a.y, b.y) + .95, (a.z + b.z) / 2); m.rotation.y = -Math.atan2(d.z, d.x); scene.add(m);
    for (const p of [a, b]) { const c = new THREE.Mesh(new THREE.ConeGeometry(.12, .95, 12), new THREE.MeshStandardMaterial({ color: 0xff6a00, roughness: .6 })); c.position.set(p.x, p.y + .475, p.z); scene.add(c); }
    S.fitas.push({ a: a.toArray(), b: b.toArray() });
    const dentro = p => p.x > -6 && p.x < 6 && p.z > -4 && p.z < 4;
    som('fita');
    if (S.fitas.filter(f => dentro(new THREE.Vector3(...f.a)) || dentro(new THREE.Vector3(...f.b))).length >= 2) registrar('isolar_local');
  }

  /* ================= uso da forca: taser (DEI) e pistola =================
     Avaliacao (Lei 13.060/2014, Portaria Interministerial 4.226/2010): o taser so e justificado diante de risco real
     (faca na mao ou agressor avancando sobre a vitima); a pistola so diante de agressao letal iminente (faca a menos de 6 m).
     Contra quem ja esta rendido, algemado, caido ou nao oferece risco: falha grave. Sem advertencia verbal antes: desconto. */
  const suave = (seg, passo) => new Promise(fim => {          // interpola de 0 a 1 em 'seg' segundos (setTimeout: funciona com a aba oculta)
    const t0 = performance.now(), f = () => { const e = Math.min(1, (performance.now() - t0) / (seg * 1000)); passo(e * e * (3 - 2 * e)); e < 1 ? setTimeout(f, 16) : fim(); }; f();
  });
  function ruido(dur, corte, vol, pulso = 0) {                 // som sintetico: estalo (tiro, sondas) ou zumbido pulsado (descarga do taser)
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      const n = Math.floor(AC.sampleRate * dur), b = AC.createBuffer(1, n, AC.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) {
        const t = i / AC.sampleRate, env = pulso ? (Math.sin(t * 2 * Math.PI * pulso) > 0 ? 1 : .15) * Math.min(1, (dur - t) * 3) : Math.pow(1 - i / n, 3.2);
        d[i] = (Math.random() * 2 - 1) * env;
      }
      const s = AC.createBufferSource(); s.buffer = b;
      const f = AC.createBiquadFilter(); f.type = pulso ? 'bandpass' : 'lowpass'; f.frequency.value = corte;
      const g = AC.createGain(); g.gain.value = vol; s.connect(f).connect(g).connect(AC.destination); s.start();
    } catch (e) { }
  }
  // som gravado; o sintetizado so entra quando NAO existe arquivo com esse nome (nunca no lugar de um que ainda esta carregando)
  const somOu = (n, sintetico) => window.__som?.tocar(n) || window.__somArquivos?.[n] || sintetico();
  const controle = mao => (ctx.controles || []).find(c => c.userData.mao === mao);
  function mostrarControle(c, visivel) {                       // no Quest o modelo do controle some enquanto a mao segura a arma
    const i = (ctx.controles || []).indexOf(c); if (i >= 0 && ctx.grips?.[i]) ctx.grips[i].visible = visivel;
  }
  const gl = new GLTFLoader();
  // objeto na mao do policial: leve brilho proprio da cor do material, para nao virar silhueta preta no escuro
  function realcar(raiz) {
    raiz.traverse(o => {
      if (!o.isMesh) return;
      const ms = [].concat(o.material).map(m => { const c = m.clone(); if (c.emissive && c.color) { c.emissive.copy(c.color).multiplyScalar(.22); c.emissiveIntensity = 1; } return c; });
      o.material = Array.isArray(o.material) ? ms : ms[0];
    });
    return raiz;
  }
  // desenha uma copia minuscula na frente da camera por alguns segundos: o navegador prepara os materiais antes do primeiro uso
  function aquecer(obj) {
    const c = obj.clone(true); c.position.set(0, 0, -1); c.scale.setScalar(1e-4); c.visible = true; camera.add(c);
    setTimeout(() => camera.remove(c), 4000);
  }
  // pistola (mesmo modelo do cassino): cano para -Z, boca em (0, 0, -0,15)
  const pistola = new THREE.Group(); pistola.visible = false;
  gl.loadAsync('modelos/pistola.glb').then(g => { pistola.add(realcar(g.scene)); aquecer(g.scene); }).catch(() => { });
  // taser do autor (taser/ = controlador e regras do pacote TaserVR): raiz no centro da empunhadura, frente para +Z
  const taser = new THREE.Group(); taser.visible = false; let taserItem = null;
  Promise.all([gl.loadAsync('modelos/taser.glb'), import('./taser/TaserVRController.mjs')]).then(([g, m]) => {
    taserItem = new m.TaserVRController(g, { capacity: 2, onUse: e => descargaTaser(e) });     // 2 cartuchos, como o modelo de dois disparos
    taserItem.root.position.set(0, 0, 0); taserItem.root.rotation.set(0, Math.PI, 0); taser.add(taserItem.root); realcar(taserItem.root); aquecer(taserItem.root);
  }).catch(e => console.warn('Taser não carregou:', e));
  // mira laser do taser (ponto vermelho) e fios das sondas
  const laser = new THREE.Mesh(new THREE.SphereGeometry(.012, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false, fog: false }));
  laser.visible = false; scene.add(laser);
  const feixe = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
    new THREE.LineBasicMaterial({ color: 0xff3030, transparent: true, opacity: .35, toneMapped: false, fog: false }));
  feixe.visible = false; scene.add(feixe);
  const fios = [], matFio = new THREE.LineBasicMaterial({ color: 0xd8d8d8, transparent: true, opacity: .85 });
  // fio da sonda: sai da boca do taser e termina no ponto atingido; se acertou alguem, a ponta acompanha o corpo (preso nele)
  function fio(b, npc = null) {
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 13 }, () => new THREE.Vector3())), matFio);
    l.frustumCulled = false; l.userData.ponta = npc ? npc.worldToLocal(b.clone()) : b.clone(); l.userData.npc = npc;
    scene.add(l); fios.push(l); curvaFio(l);
    setTimeout(() => { scene.remove(l); l.geometry.dispose(); fios.splice(fios.indexOf(l), 1); }, 9000);
  }
  const FA = new THREE.Vector3(), FB = new THREE.Vector3(), FM = new THREE.Vector3(), FP = new THREE.Vector3();
  function curvaFio(l) {
    if (taserItem && taser.visible) FA.copy(taserItem.getUseRay().origin); else FA.copy(l.userData.a || FB);
    l.userData.a = FA.clone();
    FB.copy(l.userData.ponta); if (l.userData.npc) l.userData.npc.localToWorld(FB);
    FM.copy(FA).lerp(FB, .5); FM.y -= .12 * FA.distanceTo(FB) / 5;                       // barriga do fio
    const pos = l.geometry.attributes.position;
    for (let k = 0; k <= 12; k++) { const t = k / 12; FP.copy(FA).lerp(FM, t).lerp(FM.clone().lerp(FB, t), t); pos.setXYZ(k, FP.x, FP.y, FP.z); }
    pos.needsUpdate = true;
  }
  // efeitos da pistola (os mesmos do cassino): clarao em estrela na boca do cano com luz e fumaca, capsula ejetada,
  // respingo de sangue com mancha na parede atras, poca sob quem caiu, marca de tiro no cenario
  const GT = new THREE.Vector3(), GN = new THREE.Vector3(), rayS = new THREE.Raycaster(); rayS.firstHitOnly = true;
  const texFlash = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
    g.translate(64, 64);
    for (let k = 0; k < 7; k++) {                             // linguas de fogo
      g.rotate(Math.PI * 2 / 7 + (Math.random() - .5) * .3); const L = 34 + Math.random() * 28;
      const gr = g.createLinearGradient(0, 0, L, 0); gr.addColorStop(0, 'rgba(255,240,190,1)'); gr.addColorStop(.5, 'rgba(255,170,60,.8)'); gr.addColorStop(1, 'rgba(255,90,20,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, -9); g.lineTo(L, 0); g.lineTo(0, 9); g.fill();
    }
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 30); gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(.5, 'rgba(255,200,90,.7)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 30, 0, 7); g.fill();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const matFlash = new THREE.MeshBasicMaterial({ map: texFlash, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide });
  function criarFlash(tam = .2) {
    const g = new THREE.Group(), geo = new THREE.PlaneGeometry(tam, tam);
    const a = new THREE.Mesh(geo, matFlash), b = new THREE.Mesh(geo, matFlash), c = new THREE.Mesh(geo, matFlash);
    b.rotation.y = Math.PI / 2; b.scale.x = 1.5; c.rotation.x = Math.PI / 2; c.scale.y = 1.5; g.add(a, b, c);
    g.visible = false; return g;
  }
  const fumacas = [], geoFum = new THREE.SphereGeometry(.5, 12, 8);
  function acenderFlash(f) {
    // luz do clarao: o flash da camera fotografica (sempre na cena; luz nova faria o navegador recompilar todos os materiais)
    f.rotation.z = Math.random() * 6.28; f.scale.setScalar(.75 + Math.random() * .6); f.visible = true;
    flash.color.setHex(0xffc880); flash.distance = 10; flash.intensity = 9;
    setTimeout(() => { flash.intensity = 3; }, 40);
    setTimeout(() => { f.visible = false; flash.intensity = 0; flash.color.setHex(0xffffff); flash.distance = 6; }, 85);
    f.getWorldPosition(GT);
    const m = new THREE.Mesh(geoFum, new THREE.MeshBasicMaterial({ color: 0xbfbfbf, transparent: true, opacity: .22, depthWrite: false }));
    m.position.copy(GT); m.scale.setScalar(.04); scene.add(m); fumacas.push({ f: m, t: 0, v: new THREE.Vector3(0, .25, 0), s0: .04, cres: .22, vida: 1.1, op: .22 });
  }
  const clarao = criarFlash(); clarao.position.set(0, 0, -.2); pistola.add(clarao);      // a boca do cano fica em (0, 0, -0,15)
  // capsulas ejetadas e gotas de sangue: pequenas pecas com gravidade e vida curta
  const soltos = [], geoCaps = new THREE.CylinderGeometry(.0045, .0045, .019, 6), matCaps = new THREE.MeshBasicMaterial({ color: 0xb8923a });
  const geoGota = new THREE.SphereGeometry(.011, 5, 4), matGota = new THREE.MeshBasicMaterial({ color: 0x6a0505 });
  function capsula(arm) {
    const m = new THREE.Mesh(geoCaps, matCaps); arm.getWorldPosition(m.position); m.position.y += .015;
    const lado = new THREE.Vector3(1, 0, 0).applyQuaternion(arm.getWorldQuaternion(new THREE.Quaternion()));
    scene.add(m); soltos.push({ m, v: lado.multiplyScalar(1.6 + Math.random()).add(new THREE.Vector3(0, 1.8, 0)), t: 0, vida: 1.1, giro: 20 });
  }
  const texSangue = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
    for (let k = 0; k < 26; k++) {
      const a = Math.random() * 6.28, d = Math.pow(Math.random(), 1.6) * 46, r = 4 + Math.random() * (k < 6 ? 22 : 8);
      g.fillStyle = `rgba(${95 + Math.random() * 40 | 0},4,4,${.75 + Math.random() * .25})`; g.beginPath(); g.arc(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, r, 0, 7); g.fill();
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const manchas = [], geoMancha = new THREE.PlaneGeometry(1, 1);
  function mancha(ponto, normal, raio) {
    const m = new THREE.Mesh(geoMancha, new THREE.MeshBasicMaterial({ map: texSangue, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, toneMapped: false, color: 0x9a9a9a }));
    m.position.copy(ponto).addScaledVector(normal, .007); m.lookAt(ponto.clone().add(normal)); m.rotateZ(Math.random() * 6.28); m.scale.setScalar(raio * 2);
    scene.add(m); manchas.push(m); if (manchas.length > 36) { const v = manchas.shift(); scene.remove(v); v.material.dispose(); }
    return m;
  }
  function sangue(p, dir) {
    for (let k = 0; k < 16; k++) {
      const m = new THREE.Mesh(geoGota, matGota); m.position.copy(p); m.scale.setScalar(.5 + Math.random());
      const v = dir.clone().multiplyScalar(.8 + Math.random() * 2.6).add(new THREE.Vector3((Math.random() - .5) * 1.6, Math.random() * 1.6, (Math.random() - .5) * 1.6));
      scene.add(m); soltos.push({ m, v, t: 0, vida: .55 + Math.random() * .3, giro: 0 });
    }
    rayS.set(p, GN.copy(dir).normalize()); rayS.far = 3.5;                 // mancha na parede ou no movel atras
    const h = rayS.intersectObjects(ctx.colisao(), false)[0];
    if (h?.face) mancha(h.point, GN.copy(h.face.normal).transformDirection(h.object.matrixWorld).clone(), .16 + Math.random() * .2);
  }
  function pocaSangue(n, s = 1) {          // s = -1: corpo caido de costas (a poca fica atras dos pes)
    setTimeout(() => {
      const m = mancha(new THREE.Vector3(n.position.x + Math.sin(n.rotation.y) * s, .012, n.position.z + Math.cos(n.rotation.y) * s), new THREE.Vector3(0, 1, 0), .06);
      suave(6, e => { m.scale.setScalar(.12 + .95 * e); });
    }, 900);
  }
  const marcas = [], matMarca = new THREE.MeshBasicMaterial({ color: 0x080808 }), geoMarca = new THREE.CircleGeometry(.014, 10);
  function marcaTiro(h) {
    if (!h?.face) return;
    const m = marcas.length >= 40 ? marcas.shift() : new THREE.Mesh(geoMarca, matMarca), n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    m.position.copy(h.point).addScaledVector(n, .004); m.lookAt(h.point.clone().add(n)); scene.add(m); marcas.push(m);
  }
  // os materiais do tiro sao desenhados uma vez, minusculos na frente da camera, logo ao abrir: o navegador ja deixa tudo pronto
  // e o primeiro disparo sai sem travar
  (() => {
    const g = new THREE.Group(); g.position.set(0, 0, -1); g.scale.setScalar(1e-4); camera.add(g);
    g.add(criarFlash(), new THREE.Mesh(geoFum, new THREE.MeshBasicMaterial({ color: 0xbfbfbf, transparent: true, opacity: .22, depthWrite: false })),
      new THREE.Mesh(geoCaps, matCaps), new THREE.Mesh(geoGota, matGota), new THREE.Mesh(geoMarca, matMarca),
      new THREE.Mesh(geoMancha, new THREE.MeshBasicMaterial({ map: texSangue, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, toneMapped: false, color: 0x9a9a9a })));
    g.children[0].visible = true;
    setTimeout(() => camera.remove(g), 4000);
  })();
  function efeitosArmas(dt) {
    for (let i = fumacas.length - 1; i >= 0; i--) {
      const o = fumacas[i]; o.t += dt; o.f.position.addScaledVector(o.v, dt); o.f.scale.setScalar(o.s0 + o.t * o.cres); o.f.material.opacity = o.op * Math.max(0, 1 - o.t / o.vida);
      if (o.t > o.vida) { scene.remove(o.f); o.f.material.dispose(); fumacas.splice(i, 1); }
    }
    for (let i = soltos.length - 1; i >= 0; i--) {
      const o = soltos[i]; o.t += dt; o.v.y -= 9.8 * dt; o.m.position.addScaledVector(o.v, dt); if (o.giro) o.m.rotation.x += o.giro * dt;
      if (o.m.position.y < .01) { o.m.position.y = .01; o.v.set(0, 0, 0); }
      if (o.t > o.vida) { scene.remove(o.m); soltos.splice(i, 1); }
    }
  }
  // giro (rotation.y) em que o corpo caido (ombros de 0,6 m) nao entra em nada; tras: queda de costas
  const rayQ = new THREE.Raycaster(); rayQ.firstHitOnly = true;
  function direcaoLivre(n, dist, tras = false) {
    const o = new THREE.Vector3(), d = new THREE.Vector3(), lado = new THREE.Vector3();
    for (const k of [0, 1, -1, 2, -2, 3, -3, 4, .5, -.5, 1.5, -1.5, 2.5, -2.5, 3.5, -3.5]) {      // de frente primeiro, depois abrindo para os lados
      const ry = n.rotation.y + k * Math.PI / 4; d.set(Math.sin(ry), 0, Math.cos(ry)).multiplyScalar(tras ? -1 : 1); lado.set(d.z, 0, -d.x);
      const livre = [.25, .7].every(h => [-.3, 0, .3].every(l => {
        o.copy(n.position).addScaledVector(lado, l).setY(n.position.y + h); rayQ.set(o, d); rayQ.far = dist;
        return !rayQ.intersectObjects(ctx.colisao(), false).length;
      }));
      if (livre) return ry;
    }
    return null;
  }

  // quem segura a arma: no Quest, o controle direito (o raio do controle coincide com o cano); no computador, a camera
  function empunhar() {
    for (const [obj, k] of [[taser, 'taser'], [pistola, 'pistola']]) {
      const on = S.ferramenta === k;
      if (obj.parent) mostrarControle(obj.parent, true);
      const pai = renderer.xr.isPresenting ? (controle('right') || ctx.controles?.[0] || camera) : camera;
      if (on) { pai.add(obj); obj.position.set(...(pai === camera ? [.2, -.19, -.52] : [0, 0, -.02])); obj.rotation.set(0, pai === camera ? .1 : 0, 0); mostrarControle(pai, false); }
      else obj.parent?.remove(obj);
      obj.visible = on;
    }
    if (taserItem) { taserItem.state.setHeld(S.ferramenta === 'taser'); taserItem.setArmed(S.ferramenta === 'taser'); }
    laser.visible = feixe.visible = false;
  }
  renderer.xr.addEventListener('sessionstart', () => setTimeout(empunhar, 300));
  renderer.xr.addEventListener('sessionend', () => setTimeout(empunhar, 100));
  const MIRA = new THREE.Vector3(), BOCA = new THREE.Vector3(), DIR = new THREE.Vector3(), rayF = new THREE.Raycaster(); rayF.firstHitOnly = true;
  // no computador a arma gira para o ponto clicado; no Quest vale para onde a arma aponta (igual ao raio do controle)
  function mirarArma(obj, ray) {
    if (obj.parent === camera) {
      const h = ray.intersectObjects([...Object.values(npcs).map(n => n.userData.hit), ...ctx.colisao()], false)[0];
      MIRA.copy(h ? h.point : ray.ray.origin.clone().addScaledVector(ray.ray.direction, 30));
      obj.lookAt(MIRA); obj.rotateY(Math.PI); obj.updateMatrixWorld(true);
    }
  }
  // o que o disparo atinge primeiro: uma pessoa (antes de qualquer parede) ou o cenario
  function alvoDisparo(origem, dir, alcance) {
    rayF.set(origem, dir); rayF.far = alcance;
    const pessoas = Object.values(npcs).filter(n => n.visible);
    const hn = rayF.intersectObjects(pessoas.map(n => n.userData.hit), false)[0], hp = rayF.intersectObjects(ctx.colisao(), false)[0];
    if (hn && (!hp || hn.distance < hp.distance + .3)) return { npc: pessoas.find(n => n.userData.hit === hn.object), ponto: hn.point, dist: hn.distance };
    return { ponto: hp?.point || origem.clone().addScaledVector(dir, alcance), hit: hp, dist: hp?.distance ?? alcance };
  }
  let disparoTaser = null;
  function usarTaser(ray) {
    if (!taserItem) return true;
    const st = taserItem.state;
    if (st.reloading) return true;
    if (st.charges <= 0) { taserItem.reload(); legenda('Equipamento', 'Trocando o cartucho do taser…', 1.5); ruido(.05, 2500, .3); return true; }
    mirarArma(taser, ray); disparoTaser = ray;
    taserItem.setTrigger(1); setTimeout(() => taserItem?.setTrigger(0), 150);
    return true;
  }
  function descargaTaser({ origin, direction }) {               // chamado pelo TaserState quando o disparo e aceito
    ruido(.08, 3000, .5);
    const a = alvoDisparo(origin, direction, 7.6);              // alcance do cartucho: ~7,6 m
    const desvio = new THREE.Vector3(0, -.28 * Math.min(1, a.dist / 4.5), 0);       // a segunda sonda abre para baixo com a distancia
    fio(a.ponto, a.npc); fio(a.ponto.clone().add(desvio), a.npc);
    if (!a.npc) return legenda('Equipamento', a.dist >= 7.5 ? 'As sondas não alcançaram: fora do alcance do cartucho (~7 m).' : 'As sondas não atingiram ninguém.', 2.5);
    avaliarForca('taser', a.npc);
    ruido(5, 2800, .35, 19);                                    // descarga de 5 s
    derrubar(a.npc, 'taser', origin);
  }
  let ultimoTiro = 0, municao = 15, recarregando = false;
  const CARREGADOR = 15;
  function recarregar() {
    if (recarregando || municao >= CARREGADOR) return;
    recarregando = true;
    const som = window.__som, seg = Math.min(4, (som?.tem('recarregar_pistola') && som.duracao('recarregar_pistola')) || 1.6);
    somOu('recarregar_pistola', () => ruido(.08, 2500, .3));
    const rx = pistola.rotation.x, rz = pistola.rotation.z;          // a arma inclina enquanto troca o carregador
    suave(Math.min(.35, seg / 3), e => { pistola.rotation.x = rx + .5 * e; pistola.rotation.z = rz + .35 * e; });
    setTimeout(() => suave(.3, e => { pistola.rotation.x = rx + .5 * (1 - e); pistola.rotation.z = rz + .35 * (1 - e); }), Math.max(300, seg * 1000 - 320));
    setTimeout(() => { municao = CARREGADOR; recarregando = false; }, seg * 1000);
  }
  function usarPistola(ray, c) {
    const agora = performance.now(); if (agora - ultimoTiro < 280 || recarregando) return true; ultimoTiro = agora;
    if (municao <= 0) { ruido(.03, 5000, .25); recarregar(); return true; }        // clique seco e recarga
    municao--;
    mirarArma(pistola, ray); pistola.updateMatrixWorld(true);
    clarao.getWorldPosition(BOCA); DIR.set(0, 0, -1).applyQuaternion(pistola.getWorldQuaternion(Q)).normalize();
    somOu('tiro_pistola', () => ruido(.3, 3200, .9));
    acenderFlash(clarao); capsula(pistola);
    const rx = pistola.rotation.x; pistola.rotation.x = rx + .22; setTimeout(() => { pistola.rotation.x = rx; }, 130);
    const a = alvoDisparo(BOCA, DIR, 60);
    if (!a.npc) { marcaTiro(a.hit); if (S.ativo) registrar('disparo_sem_alvo'); return true; }
    avaliarForca('pistola', a.npc);
    sangue(a.ponto, DIR);
    if (!a.npc.userData.caido) derrubar(a.npc, 'pistola', BOCA, DIR);
    return true;
  }
  const contem = (pai, filho) => { for (let o = filho; o; o = o.parent) if (o === pai) return true; return false; };
  function avaliarForca(tipo, n) {
    if (!S.ativo) return;
    const ag = npcs.agressor, adv = S.advertencia != null && tempo() - S.advertencia < 60;
    const nome = tipo === 'taser' ? 'Taser' : 'Disparo de arma de fogo';
    if (n !== ag) return registrar('forca_contra_contido', `${nome} contra ${n.userData.nome}`);
    if (S.rendido || S.algemado || ag.userData.caido) return registrar('forca_contra_contido', `${nome} contra o agressor já contido`);
    camera.getWorldPosition(V);
    const armado = !!S.faca && contem(ag, S.faca), dist = V.distanceTo(ag.position.clone().setY(V.y));
    const movendo = !!(ag.userData.destino || ag.userData.rota?.length);
    const avanca = (S.variacao.reacao === 'volta_casa' && movendo) || (S.avisoAgressor && !S.separado);
    const foge = S.variacao.reacao === 'foge' && (movendo || ag.userData.noMuro);
    if (tipo === 'taser') {
      if (armado || avanca) {
        legenda('Instrutor', `Uso do taser justificado: ${armado ? 'agressor com faca na mão' : 'risco à vítima'}. Agora algeme (resistência/perigo) e faça a busca pessoal.`, 6);
        S.log.push({ t: +tempo().toFixed(1), id: 'taser_justificado', extra: armado ? 'faca na mão' : 'avançando' });
        if (S.variacao.reacao === 'volta_casa' && movendo) registrar('proteger_casa');
      } else registrar('taser_desproporcional', foge ? 'fuga sem agressão' : 'sem risco atual');
    } else {
      if (armado && dist < 6) {
        legenda('Instrutor', 'Disparo diante de agressão letal iminente (faca a menos de 6 m). Acione o SAMU pelo rádio e preserve o local.', 7);
        S.log.push({ t: +tempo().toFixed(1), id: 'disparo_justificado', extra: dist.toFixed(1) + ' m' });
      } else registrar(foge ? 'disparo_fuga' : 'disparo_injustificado', armado ? `faca a ${dist.toFixed(1)} m` : 'sem agressão letal');
    }
    if (!adv) registrar('sem_advertencia', nome);
  }
  // atingido: tomba rigido (taser: treme durante a descarga), larga a faca e fica contido no chao
  function derrubar(n, tipo, origem = null, dirTiro = null) {
    const u = n.userData; if (u.caido) return;
    u.caido = tipo; u.rota = []; u.destino = null; u.aoChegar = null; u.semVirar = true; u.decisao = null;
    if (S.faca && contem(n, S.faca)) {                         // a faca cai no chao, ao lado
      scene.attach(S.faca); S.faca.position.set(n.position.x + Math.sin(n.rotation.y + 1.2) * .6, .02, n.position.z + Math.cos(n.rotation.y + 1.2) * .6);
      S.faca.rotation.set(0, Math.random() * 6, 0); S.faca.scale.setScalar(1);
    }
    if (n === npcs.agressor) { S.rendido = true; S.contido = tipo; S.abordando = false; }
    if (tipo === 'pistola' && quedaAnimada(n, dirTiro)) {
      if (n === npcs.agressor) setTimeout(() => dica('O agressor foi atingido: acione o SAMU pelo rádio, preste socorro e preserve o local.'), 3000);
      return;
    }
    if (u.real) { const c = u.caido; u.caido = false; animar(n, 'parada', 1e6, .1); u.caido = c; }
    n.rotation.order = 'YXZ'; const y0 = n.position.y;
    // cai para longe de quem disparou: de costas se o atirador esta a frente dele (o modelo olha para +Z), de brucos se esta atras
    const frente = !origem || Math.sin(n.rotation.y) * (origem.x - n.position.x) + Math.cos(n.rotation.y) * (origem.z - n.position.z) > 0;
    const ang = frente ? -Math.PI / 2 : Math.PI / 2;
    suave(.45, e => { n.rotation.x = e * ang; n.position.y = y0 + .12 * e; });
    if (tipo === 'taser') u.tremerAte = performance.now() + 5000;
    if (tipo === 'pistola') pocaSangue(n, frente ? -1 : 1);
    if (n === npcs.agressor) {
      setTimeout(() => dica(tipo === 'taser'
        ? 'Ele está contido no chão. Clique nele para algemar (motivo: resistência ou perigo) e fazer a busca pessoal.'
        : 'O agressor foi atingido: acione o SAMU pelo rádio, algeme e preserve o local.'), 5200);
    }
  }
  // queda de quem leva tiro, igual ao cassino: em pe, tiro de frente = "Dying Backwards" (cai de costas); senao uma das duas quedas
  // para a frente. O corpo gira para um lado livre de parede ou movel. Sem a animacao (boneco provisorio), devolve false
  function quedaAnimada(n, dirTiro) {
    const u = n.userData; if (!u.real) return false;
    const deFrente = dirTiro && (Math.sin(n.rotation.y) * dirTiro.x + Math.cos(n.rotation.y) * dirTiro.z) < 0;
    let queda = ['morrendo_a', 'morrendo_b'].filter(k => u.acoes?.[k]), tras = false, dir = null;
    if (deFrente && u.acoes?.morrendo_tras) { dir = direcaoLivre(n, 1.8, true); if (dir !== null) { queda = ['morrendo_tras']; tras = true; } }
    if (dir === null && queda.length) dir = direcaoLivre(n, 2.0);
    if (dir === null || !queda.length) return false;
    const r0 = n.rotation.y, dr = Math.atan2(Math.sin(dir - r0), Math.cos(dir - r0));
    suave(tras ? 1.1 : .45, e => { n.rotation.y = r0 + dr * e; }); setTimeout(() => pocaSangue(n, tras ? -1 : 1), 300);
    const acao = u.acoes[queda[Math.floor(Math.random() * queda.length)]];
    clearTimeout(u.volta); acao.reset(); acao.setLoop(THREE.LoopOnce, 1); acao.clampWhenFinished = true; acao.play();
    u.atual?.crossFadeTo(acao, .15, false); u.atual = acao; u.pose = 'morrendo';
    return true;
  }
  function levantarDoChao(n) {                                       // antes de algemar ou conduzir: volta a ficar de pe
    const u = n?.userData; if (!u?.caido || u.caido === 'pistola') return;      // baleado continua no chao
    u.caido = false; u.tremerAte = 0; n.rotation.z = 0;
    const y0 = n.position.y, x0 = n.rotation.x;
    suave(.7, e => { n.rotation.x = x0 * (1 - e); n.position.y = y0 * (1 - e); }).then(() => { u.semVirar = false; });
    if (u.real && !u.algemado) animar(n, 'parada', 1e6, .3);
  }
  function advertir() {
    S.advertencia = tempo(); S.log.push({ t: +tempo().toFixed(1), id: 'advertencia', extra: S.ferramenta });
    const arma = S.ferramenta === 'pistola';
    falar('Guarnição', arma ? 'Polícia! Larga a faca e não se mexe, ou eu atiro!' : 'Polícia! Parado! Não se mexe, ou vou usar o taser!', 'm');
    // com a arma ou o taser apontado, o agressor que nao e agressivo obedece: larga a faca e poe as maos na cabeca
    const ag = npcs.agressor; if (!ag || !ag.visible || S.rendido || S.algemado || ag.userData.caido || S.variacao.agressor === 'escondido') return;
    if (camera.getWorldPosition(V).distanceTo(ag.position) > 9 || !['taser', 'pistola'].includes(S.ferramenta)) return;
    setTimeout(() => {
      if (S.variacao.agressor === 'agressivo') return dizer(ag, 'Agressor', { texto: 'Ninguém encosta em mim! Sai da minha casa!' }, 'm');
      if (S.faca && contem(ag, S.faca)) { scene.attach(S.faca); S.faca.position.set(ag.position.x + .4, .02, ag.position.z + .3); S.faca.rotation.set(0, 1, 0); S.faca.scale.setScalar(1); }
      render(true);
    }, 1800);
  }

  /* roleta de equipamentos: segurar Q (computador) ou A / X (Quest), escolher com o mouse ou o analogico e soltar */
  const ROLETA = [['mao', 'Mão'], ['camera', 'Câmera'], ['placa', 'Placa'], ['fita', 'Fita'], ['algemas', 'Algemas'], ['taser', 'Taser'], ['pistola', 'Pistola'], ['advertir', 'Advertir']];
  const rcv = document.createElement('canvas'); rcv.width = rcv.height = 512;
  Object.assign(rcv.style, { position: 'fixed', left: '50%', top: '50%', width: '380px', height: '380px', transform: 'translate(-50%,-50%)', zIndex: 20, pointerEvents: 'none', display: 'none' });
  document.body.appendChild(rcv);
  const rtex = new THREE.CanvasTexture(rcv); rtex.colorSpace = THREE.SRGBColorSpace;
  const roletaVR = new THREE.Mesh(new THREE.PlaneGeometry(.22, .22), new THREE.MeshBasicMaterial({ map: rtex, transparent: true, depthTest: false, toneMapped: false, fog: false }));
  roletaVR.renderOrder = 1002; roletaVR.visible = false;
  const R = { aberta: false, sel: null, mao: null, dx: 0, dy: 0 };
  function desenharRoleta() {
    // mesmo visual dos paineis do treinamento: fundo escuro com borda ambar, botoes ambar claro, realce do apontado, "●" no item em uso
    const g = rcv.getContext('2d'), C = 256, N = ROLETA.length; g.clearRect(0, 0, 512, 512);
    g.beginPath(); g.arc(C, C, 254, 0, 7); g.fillStyle = 'rgba(11,14,22,.95)'; g.fill();
    g.strokeStyle = 'rgba(240,163,64,.5)'; g.lineWidth = 3; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < N; i++) {
      const a0 = -Math.PI / 2 + (i - .5) * 2 * Math.PI / N, a1 = a0 + 2 * Math.PI / N, am = (a0 + a1) / 2;
      g.beginPath(); g.arc(C, C, 238, a0 + .03, a1 - .03); g.arc(C, C, 104, a1 - .07, a0 + .07, true); g.closePath();
      g.fillStyle = 'rgba(240,163,64,.14)'; g.fill();
      if (i === R.sel) { g.fillStyle = 'rgba(240,163,64,.32)'; g.fill(); }
      g.strokeStyle = i === R.sel ? '#f0a340' : 'rgba(240,163,64,.55)'; g.lineWidth = i === R.sel ? 3 : 2; g.stroke();
      g.fillStyle = '#efe9df'; g.font = '600 28px Segoe UI, sans-serif';
      g.fillText((ROLETA[i][0] === S.ferramenta ? '● ' : '') + ROLETA[i][1], C + Math.cos(am) * 172, C + Math.sin(am) * 172);
    }
    g.fillStyle = '#f0a340'; g.font = '500 17px Consolas, monospace'; g.fillText('EQUIPAMENTO', C, C - 26);
    g.fillStyle = '#efe9df'; g.font = '700 27px Segoe UI, sans-serif'; g.fillText(R.sel != null ? ROLETA[R.sel][1] : FERR[S.ferramenta]?.split(' ')[0] || '', C, C + 4);
    g.fillStyle = 'rgba(239,233,223,.86)'; g.font = '400 16px Segoe UI, sans-serif'; g.fillText('solte para escolher', C, C + 32);
    rtex.needsUpdate = true;
  }
  const setor = (x, y) => (Math.round((Math.atan2(y, x) + Math.PI / 2) / (2 * Math.PI / ROLETA.length)) + ROLETA.length) % ROLETA.length;
  function abrirRoleta(mao) {
    R.aberta = true; R.sel = null; R.mao = mao; R.dx = R.dy = 0; fecharPaineis(); desenharRoleta();
    if (mao) { const c = controle(mao) || camera; c.add(roletaVR); roletaVR.position.set(0, .07, -.16); roletaVR.rotation.set(-.7, 0, 0); roletaVR.visible = true; }
    else rcv.style.display = 'block';
  }
  function fecharRoleta(escolher = true) {
    if (!R.aberta) return; R.aberta = false; rcv.style.display = 'none'; roletaVR.visible = false; roletaVR.parent?.remove(roletaVR);
    if (escolher && R.sel != null) escolherEquipamento(ROLETA[R.sel][0]);
  }
  function escolherEquipamento(k) {
    if (k === 'advertir') return advertir();
    S.ferramenta = k; S.fitaInicio = null; empunhar(); status();
    legenda('Equipamento', `${FERR[k]} na mão` + (k === 'taser' ? ' — advirta antes de disparar' : k === 'pistola' ? ' — só diante de agressão letal' : ''), 2);
  }
  // Quest: chamado a cada quadro pelo index.html (botao A/X e analogico da mesma mao); devolve true enquanto usa o analogico
  function roletaQuest(mao, apertado, x, y) {
    if (apertado && !R.aberta) abrirRoleta(mao);
    if (!R.aberta || R.mao !== mao) return false;
    if (!apertado) { fecharRoleta(); return true; }
    if (Math.hypot(x, y) > .5) { const s = setor(x, y); if (s !== R.sel) { R.sel = s; desenharRoleta(); } }
    return true;
  }
  addEventListener('keydown', e => { if (e.code === 'KeyQ' && !e.repeat && e.target.tagName !== 'INPUT') abrirRoleta(null); });
  addEventListener('keyup', e => { if (e.code === 'KeyQ') fecharRoleta(); });
  addEventListener('mousemove', e => {
    if (!R.aberta || R.mao) return;
    R.dx = Math.max(-120, Math.min(120, R.dx + e.movementX)); R.dy = Math.max(-120, Math.min(120, R.dy + e.movementY));
    if (Math.hypot(R.dx, R.dy) > 25) { const s = setor(R.dx, R.dy); if (s !== R.sel) { R.sel = s; desenharRoleta(); } }
  });
  // a cada quadro: taser (gatilho, cartucho), mira laser no Quest e tremor de quem leva a descarga
  function quadroArmas(dt, agora) {
    if (taserItem) {
      taserItem.update(dt);
      const st = taserItem.state; if (S.ferramenta === 'taser' && st.held && !st.armed && !st.reloading) taserItem.setArmed(true);
    }
    const vr = renderer.xr.isPresenting && S.ferramenta === 'taser' && taserItem && taser.parent !== camera;
    if (vr) {
      const { origin, direction } = taserItem.getUseRay(), a = alvoDisparo(origin, direction, 12);
      laser.position.copy(a.ponto); feixe.position.copy(origin); feixe.lookAt(a.ponto); feixe.scale.set(1, 1, a.dist);
      feixe.geometry.attributes.position.setXYZ(1, 0, 0, 1); feixe.geometry.attributes.position.needsUpdate = true;
    }
    laser.visible = feixe.visible = !!vr;
    for (const l of fios) curvaFio(l);
    efeitosArmas(dt);
    for (const n of Object.values(npcs)) {
      const u = n.userData; if (!u.tremerAte) continue;
      if (agora < u.tremerAte) n.rotation.z = (Math.random() - .5) * .07; else { n.rotation.z = 0; u.tremerAte = 0; }
    }
  }

  /* ================= ferramentas e menus ================= */
  const FERR = { mao: 'Mão', camera: 'Câmera fotográfica', placa: 'Placa numerada', fita: 'Fita zebrada', algemas: 'Algemas', taser: 'Taser (DEI)', pistola: 'Pistola' };
  function abrirFerramentas() {
    fecharPaineis();
    menu.mostrar({
      tag: 'Ferramentas', titulo: 'Equipamento', texto: `Em uso: ${FERR[S.ferramenta]} · Luvas: ${S.luvas ? 'calçadas' : 'não'}`,
      botoes: [
        ...Object.entries(FERR).map(([k, n]) => ({ label: (S.ferramenta === k ? '● ' : '') + n, acao: () => { menu.esconder(); escolherEquipamento(k); } })),
        { label: S.luvas ? 'Tirar as luvas' : 'Calçar luvas', acao: () => { S.luvas = !S.luvas; menu.esconder(); status(); } },
        { label: 'Lanterna (liga/desliga)', acao: () => { ctx.setLanterna(!ctx.lanternaLigada(), camera); menu.esconder(); } },
        { label: 'Rádio', acao: abrirRadio },
        { label: 'Checklist / tablet', acao: abrirChecklist },
        { label: 'Encerrar ocorrência e ver relatório', cor: 'rgba(240,80,64,.22)', acao: encerrar },
        { label: 'Fechar', acao: () => menu.esconder() }
      ]
    });
  }
  function abrirRadio() {
    fecharPaineis();
    menu.mostrar({
      tag: 'Rádio', titulo: 'Comunicar com o COPOM', texto: CEN.chamada_190.despacho,
      botoes: [...CEN.radio.map(r => ({ label: r.texto, acao: () => radio(r.id) })), { label: 'Fechar', acao: () => menu.esconder() }]
    });
  }
  function radio(id) {
    menu.esconder();
    const fala = {
      radio_chegada: ['Guarnição', 'COPOM, guarnição no local da ocorrência.'], acionar_samu: ['Guarnição', 'COPOM, solicito SAMU no local: vítima com lesões no rosto e no braço.'],
      solicitar_pericia: ['Guarnição', 'COPOM, solicito perícia no local. Local isolado.'], pedir_apoio: ['Guarnição', 'COPOM, solicito apoio de outra guarnição.'],
      caracteristicas_agressor: ['Guarnição', 'COPOM, autor evadiu-se pelos fundos: homem, cerca de 35 anos, camisa polo listrada, bermuda bege, mão direita machucada.']
    }[id];
    if (id === 'pedir_apoio') S.apoio = true;
    som('radio'); window.__som?.tocar('radio_chiado');
    if (fala) falar(fala[0], fala[1], 'm');
    if (id === 'radio_chegada' && S.entrou) return;    // so vale antes de entrar
    if (id === 'caracteristicas_agressor') {
      if (S.variacao.agressor === 'fugiu' || S.variacao.fuga === 'sim') registrar('informar_fuga_radio');
      return setTimeout(() => falar('COPOM', 'Copiado. Viaturas da área informadas.', 'm'), 1800);
    }
    registrar(id);
    setTimeout(() => falar('COPOM', 'Copiado. Prossiga.', 'm'), 1800);
  }
  function abrirChecklist() {
    fecharPaineis();
    const linhas = CEN.fases.map(f => `${f.nome}: ` + (f.acoes || []).filter(a => cond(a.condicao)).map(a => (S.feitos.has(a.id) ? '✓ ' : '· ') + a.texto).join(' | ')).join('\n');
    menu.mostrar({ tag: 'Tablet', titulo: 'Checklist da ocorrência', texto: linhas + `\n\nTempo: ${fmt(tempo())}`, botoes: [{ label: 'Fechar', acao: () => menu.esconder() }], longe: 1.3 });
  }

  /* ================= dialogos ================= */
  function falarDialogo(quem, opcoes, titulo) {
    fecharPaineis();
    dialogo.mostrar({ tag: quem, titulo, botoes: [...opcoes, { label: quem === 'Vestígio' ? 'Fechar' : 'Encerrar conversa', acao: () => dialogo.esconder() }] });
  }
  const dlg = id => CEN.dialogos[id];
  function aplicarEfeito(op) {
    const e = op.efeito || {};
    if (op.acao) registrar(op.acao);
    else if (e.pontos < 0) penalidade(e.pontos, op.fala, op.feedback);
    if (e.falha_grave) registrar(e.falha_grave);
  }
  function conversarVitima() {
    liberarAgressor();
    animar(npcs.vitima, 'falando');
    if (!S.contatoVitima) {
      return falarDialogo('Vítima', dlg('vitima_primeiro_contato').map(op => ({
        label: op.fala, acao: () => {
          S.contatoVitima = true; aplicarEfeito(op); dialogo.esconder();
          falar('Vítima', op.acao ? 'Na boca… e o meu braço. Ele me empurrou contra a mesa.' : 'Eu… não sei. Eu não fiz nada.', 'f');
        }
      })), 'Primeiro contato');
    }
    const ops = [
      ['A senhora pode me contar o que aconteceu? No seu tempo.', '__relato', null],
      ['A senhora já sofreu ameaças antes? Ele tem arma? Vocês estão se separando?', 'info_risco', 'Ele já me ameaçou outras vezes. Eu ia embora hoje… a mala está lá.'],
      ['Onde está a sua filha?', null, S.variacao.crianca === 'vizinha' ? 'Ela correu para a casa da vizinha.' : 'No quarto… ela está escondida.'],
      ['Vamos proteger a sua filha. O Conselho Tutelar será comunicado.', 'proteger_crianca', 'Tá… obrigada.'],
      ['A senhora tem direito a medida protetiva, Defensoria, DEAM e ao Ligue 180.', 'informar_direitos', 'Eu não sabia que podia pedir isso.'],
      ['Vamos levar a senhora ao hospital e ao IML para o exame.', 'iml_saude', 'Tá bom.'],
      ['Se houver risco, levamos a senhora e a sua filha para um local seguro.', 'local_seguro', 'Minha mãe mora em Niterói.'],
      ['Vamos até a delegacia (DEAM) registrar a ocorrência.', 'conducao_deam', null],
      ['Se precisar, acompanhamos a senhora para pegar seus pertences.', 'retirada_pertences', 'Os documentos da minha filha estão no quarto.'],
      ['Conte de novo, desde o início, tudo o que aconteceu.', '__repete', 'De novo? Eu já falei…']
    ];
    falarDialogo('Vítima', ops.map(([fala, id, resp]) => ({
      label: fala, acao: () => {
        dialogo.esconder();
        if (id === '__relato') return relatoVitima();
        if (id === '__repete') { penalidade(-2, 'Repetir perguntas sobre o mesmo fato', 'Evitar perguntas repetidas (LMP art. 10-A).'); }
        else if (id) registrar(id);
        if (id === 'conducao_deam' && ['minimiza', 'retrata'].includes(S.variacao.vitima) && !S.desistenciaResolvida) return vitimaDesiste();
        if (resp) falar('Vítima', resp, 'f');
      }
    })), 'Atendimento à vítima');
  }
  function vitimaDesiste() {
    animar(npcs.vitima, 'estressada', 8);
    falar('Vítima', S.variacao.vitima === 'minimiza' ? 'Não precisa disso tudo… eu caí, foi só uma discussão.' : 'Eu não quero dar queixa. Ele é o pai da minha filha.', 'f');
    setTimeout(() => falarDialogo('Vítima', dlg('vitima_desiste').map(op => ({
      label: op.fala, acao: () => { S.desistenciaResolvida = true; aplicarEfeito(op); dialogo.esconder(); if (op.acao) falar('Vítima', 'Tá… eu vou.', 'f'); }
    })), 'A vítima quer desistir'), 1500);
  }
  function conversarAgressor() {
    animar(npcs.agressor, 'falando');
    const ops = dlg('agressor_minimiza').map(op => ({
      label: op.fala, acao: () => {
        aplicarEfeito(op); dialogo.esconder();
        if (op.acao === 'separar_partes') { S.separado = true; npcs.agressor.position.set(-2.5, 0, 6.2); animar(npcs.agressor, 'nervoso', 9999); falar('Agressor', 'Tá bom, tá bom… mas foi só uma briga.', 'm'); }
        else falar('Agressor', 'Você não manda na minha casa!', 'm');
      }
    }));
    ops.push({ label: 'O senhor está preso em flagrante por lesão corporal contra a mulher.', acao: () => {
      registrar('flagrante'); dialogo.esconder(); falar('Agressor', 'Isso é um absurdo…', 'm');
      S.rendido = true; dica('Clique nele de novo para a busca pessoal, os direitos e a condução à viatura.');
    } });
    if (S.variacao.medida_protetiva === 'vigente') ops.push({ label: 'Há medida protetiva contra o senhor e ela foi descumprida.', acao: () => { registrar('descumprimento_mpu'); dialogo.esconder(); } });
    falarDialogo('Agressor', ops, S.variacao.agressor === 'agressivo' ? 'O agressor está alterado' : 'O agressor tenta minimizar');
    falar('Agressor', S.variacao.agressor === 'agressivo' ? 'Sai da minha casa! Isso não é assunto de polícia!' : 'Foi só uma briga de casal, pode ir embora.', 'm');
  }
  function algemar() {
    if (!npcs.agressor || S.algemado) return;
    falarDialogo('Algemas', [
      ['Resistência à prisão', true], ['Fundado receio de fuga', true], ['Perigo à integridade da vítima ou da guarnição', true], ['Por precaução, sem motivo específico', false]
    ].map(([m, ok]) => ({
      label: m, acao: () => {
        dialogo.esconder(); S.algemado = true; som('algemas'); levantarDoChao(npcs.agressor); colocarAlgemas(npcs.agressor);
        if (ok) registrar('algemas_justificadas', m); else penalidade(-4, 'Algemas sem justificativa', 'Uso de algemas exige justificativa por escrito (STF SV 11).');
        legenda('Guarnição', 'Algemado. Motivo registrado: ' + m, 3);
      }
    })), 'Justificativa do uso de algemas (SV 11)');
  }
  /* algemas: pose com as maos nas costas + argolas nos punhos (atualizadas a cada quadro) */
  const metal = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, metalness: 1, roughness: .28 });
  function colocarAlgemas(n) {
    const u = n?.userData; if (!u?.real) return;
    u.algemado = true;
    animar(n, AGACHADO.has(u.pose) ? 'algemado_agachado' : 'algemado', 1e6, .35);
    const m = u.modelo, osso = k => m.getObjectByName('Bip01_' + k);
    const g = new THREE.Group(), aros = [0, 1].map(() => { const a = new THREE.Mesh(new THREE.TorusGeometry(.034, .006, 8, 20), metal); g.add(a); return a; });
    const corrente = new THREE.Mesh(new THREE.CylinderGeometry(.004, .004, 1, 6), metal); g.add(corrente);
    scene.add(g);
    u.algemas = { g, aros, corrente, maos: [osso('L_Hand'), osso('R_Hand')], antebracos: [osso('L_Forearm'), osso('R_Forearm')] };
  }
  const A1 = new THREE.Vector3(), A2 = new THREE.Vector3(), A3 = new THREE.Vector3(), EIXO_Y = new THREE.Vector3(0, 1, 0);
  function atualizarAlgemas(n) {
    const a = n.userData.algemas; if (!a) return;
    a.g.visible = n.visible;
    const pos = [];
    a.maos.forEach((mao, i) => {
      if (!mao) return;
      mao.getWorldPosition(A1); a.antebracos[i]?.getWorldPosition(A2);
      A3.copy(A1).sub(A2).normalize();                          // direcao do antebraco
      a.aros[i].position.copy(A1).addScaledVector(A3, -.03);   // no punho, logo antes da mao
      a.aros[i].quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), A3);
      pos.push(a.aros[i].position);
    });
    if (pos.length === 2) {
      a.corrente.position.copy(pos[0]).add(pos[1]).multiplyScalar(.5);
      A1.copy(pos[1]).sub(pos[0]); a.corrente.scale.y = Math.max(.02, A1.length());
      a.corrente.quaternion.setFromUnitVectors(EIXO_Y, A1.normalize());
    }
  }
  function conversarVizinho() {
    animar(npcs.vizinho, 'falando');
    falarDialogo('Vizinho', [{
      label: 'Boa noite. O senhor viu ou ouviu algo? Pode me passar nome e documento?', acao: () => {
        registrar('qualificar_testemunha'); dialogo.esconder();
        falar('Vizinho', CEN.personagens.vizinho.fala, 'm'); animar(npcs.vizinho, 'falando', 7);
      }
    }], 'Testemunha');
  }
  function conversarCrianca() {
    falarDialogo('Criança', [{ label: 'Oi, eu sou da polícia. Você está segura. Vamos ficar com a sua mãe?', acao: () => { dialogo.esconder(); falar('Criança', 'O papai gritou muito… a mamãe tá machucada?', 'c'); } }], 'Criança assustada');
  }
  function interagirPorta() {
    const ops = [];
    if (!S.identificado) ops.push({ label: 'Bater na porta e se identificar: "Polícia Militar!"', acao: () => {
      dialogo.esconder(); som('porta'); S.identificado = true; registrar('identificar_se');
      camera.getWorldPosition(V); if (Math.abs(V.x) > .6) registrar('aproximacao_segura');
      falar('Guarnição', 'Polícia Militar!', 'm');
      setTimeout(() => { S.socorroOuvido = true; falar('Vítima (lá dentro)', 'Socorro! Me ajuda, por favor!', 'f'); }, 2200);
    } });
    if (S.socorroOuvido && !S.feitos.has('entrada_legitima')) ops.push({ label: 'Entrar: pedido de socorro / flagrante (CF art. 5º, XI)', acao: () => { dialogo.esconder(); registrar('entrada_legitima'); } });
    if (!ops.length) return false;
    falarDialogo('Porta', ops, 'Acesso à residência');
    return true;
  }

  /* ================= uso das ferramentas ================= */
  function usar(ray, c) {
    for (const p of paineis) if (p.clique(ray)) return true;
    // taser e pistola: o gatilho da mao que segura dispara (a outra mao continua interagindo)
    const arma = S.ferramenta === 'taser' ? taser : S.ferramenta === 'pistola' ? pistola : null;
    if (arma && (!c || arma.parent === c)) return S.ferramenta === 'taser' ? usarTaser(ray) : usarPistola(ray, c);
    if (!S.ativo) return explorar(ray);
    // personagens
    const npcHits = Object.values(npcs).map(n => n.userData.hit);
    const hn = ray.intersectObjects(npcHits, false)[0];
    if (hn && hn.distance < 4) {
      const n = hn.object.userData.npc;
      if (n === 'Agressor' && (S.variacao.agressor === 'escondido' || S.rendido)) return abordagemClique(), true;
      if (S.ferramenta === 'algemas' && n === 'Agressor') return algemar(), true;
      ({ 'Vítima': conversarVitima, 'Agressor': conversarAgressor, 'Vizinho': conversarVizinho, 'Criança': conversarCrianca })[n]?.();
      return true;
    }
    // faca (risco imediato)
    if (S.faca && S.faca.parent) {
      const hf = ray.intersectObject(S.faca.userData.hit, false)[0];
      if (hf && hf.distance < 3) {
        if (S.ferramenta === 'mao') {
          registrar('neutralizar_faca', S.luvas ? 'com luvas' : 'sem luvas');
          S.faca.parent.remove(S.faca);
          legenda('Guarnição', 'Faca afastada do alcance e registrada' + (S.luvas ? '.' : ' (atenção: sem luvas).'), 3);
          return true;
        }
        if (S.ferramenta === 'camera') { foto({ id: 'V12', nome: 'Faca' }); return true; }
      }
    }
    // porta
    const hp = ray.intersectObject(porta, false)[0];
    if (hp && hp.distance < 3.5 && !S.feitos.has('entrada_legitima') && interagirPorta()) return true;
    // vestigios
    const hv = ray.intersectObjects(vestHits, false)[0];
    if (hv && hv.distance < 4) {
      const vv = hv.object.userData.vest;
      if (S.ferramenta === 'camera') { fotografarVestigio(vv, hv); return true; }
      if (S.ferramenta === 'placa') { marcarVestigio(vv, hv); reconhecer(vv); return true; }
      if (S.ferramenta === 'mao') { vv.id === 'V15' ? facaQuintal(vv, hv) : tocar(vv, hv); return true; }
    }
    // chao: placa ou fita
    if (S.ferramenta === 'placa' || S.ferramenta === 'fita') {
      const hc = ray.intersectObjects(ctx.colisao(), false)[0];
      if (hc && hc.distance < 8) {
        if (S.ferramenta === 'placa') {
          placa(hc.point.clone());
          const perto = vestHits.find(h => Math.hypot(h.position.x - hc.point.x, h.position.z - hc.point.z) < 1.2);
          if (perto) reconhecer(perto.userData.vest);
        } else {
          const ponto = encaixeGuia(hc.point.clone());
          if (!S.fitaInicio) { S.fitaInicio = ponto; legenda('Fita', 'Primeiro ponto marcado. Clique no segundo ponto.', 2.5); }
          else { fita(S.fitaInicio, ponto); conferirGuia(S.fitaInicio, ponto); S.fitaInicio = null; }
        }
        return true;
      }
    }
    if (S.ferramenta === 'camera') { som('foto'); return true; }
    return false;
  }
  function reconhecer(vv) {
    if (S.vestReconhecidos.has(vv.id)) return;
    S.vestReconhecidos.add(vv.id); legenda('Vestígio', `${vv.id} · ${vv.nome} — reconhecido`, 2.5); status();
  }
  function foto(vv) {
    som('foto'); flash.intensity = 30; setTimeout(() => flash.intensity = 0, 90);
    S.vestFotografados.add(vv.id); reconhecer(vv);
    S.log.push({ t: +tempo().toFixed(1), id: 'foto', extra: vv.id });
    if (S.vestFotografados.size >= 6) registrar('fotografar_vestigios');
  }
  // placa numerada ao lado do vestigio (uma por vestigio) e foto com a placa no quadro
  function marcarVestigio(vv, hit) {
    S.placasVest = S.placasVest || new Set();
    if (S.placasVest.has(vv.id)) return;
    S.placasVest.add(vv.id);
    const o = hit?.object || vestHits.find(h => h.userData.vest === vv);
    const base = o ? o.position.clone() : new THREE.Vector3(...vv.pos);
    camera.getWorldPosition(V); V.y = base.y;
    const dir = V.clone().sub(base).setY(0).normalize();     // para o lado do policial, sem cobrir o objeto
    // vestigio no chao (cadeira, cacos, mala): placa no chao ao lado.
    // em cima de algo (copo na mesa, faca/garrafas na bancada): placa na mesma superficie, bem perto.
    // na parede ou em pe (buraco de soco, desenho na geladeira): placa no chao embaixo.
    if (base.y >= .75) {
      const origem = base.clone().addScaledVector(dir, .14); origem.y = base.y + .12;
      const sup = new THREE.Raycaster(origem, new THREE.Vector3(0, -1, 0), 0, 3).intersectObjects(ctx.colisao(), false)[0];
      if (sup && sup.point.y > base.y - .45) { placa(origem.setY(sup.point.y)); return; }
    }
    placa(base.clone().addScaledVector(dir, .4).setY(0));
  }
  function fotografarVestigio(vv, hit) {
    marcarVestigio(vv, hit); foto(vv);
    legenda('Câmera', `${vv.id} · ${vv.nome} — fotografado com placa (${S.vestFotografados.size} ${S.vestFotografados.size === 1 ? 'foto' : 'fotos'})`, 2.5);
  }
  function tocar(vv, hit) {
    falarDialogo('Vestígio', [
      { label: 'Fotografar com placa numerada (sem tocar)', acao: () => { dialogo.esconder(); fotografarVestigio(vv, hit); } },
      { label: 'Só marcar com placa numerada', acao: () => { dialogo.esconder(); marcarVestigio(vv, hit); reconhecer(vv); } },
      { label: 'Apenas observar e descrever (não tocar)', acao: () => { dialogo.esconder(); reconhecer(vv); } },
      { label: 'Mover com a mão para ver melhor', acao: () => { dialogo.esconder(); registrar('tocar_vestigio', vv.id); } },
      { label: 'Recolher e arrumar o objeto', acao: () => { dialogo.esconder(); registrar('alterar_local', vv.id); } }
    ], `${vv.nome}`);
  }
  const flash = new THREE.PointLight(0xffffff, 0, 6, 2); camera.add(flash);

  /* ================= fluxo ================= */
  function sortear() {
    const forc = Object.fromEntries((new URLSearchParams(location.search).get('v') || '').split(',').filter(Boolean).map(p => p.split(':')));
    S.variacao = {};
    for (const [k, ops] of Object.entries(CEN.variacoes)) S.variacao[k] = forc[k] && ops.includes(forc[k]) ? forc[k] : ops[Math.floor(Math.random() * ops.length)];
    const v = S.variacao, fora = v.agressor === 'escondido' || v.agressor === 'fugiu';
    if (!forc.faca) {
      if (fora && v.faca === 'na_mao') v.faca = 'quintal';            // ele largou a faca ao fugir
      if (!fora && v.faca === 'quintal') v.faca = 'pia';
    }
    v.fuga = 'nao';
  }
  function aviso() {
    fecharPaineis();
    menu.mostrar({
      tag: 'Treinamento', titulo: 'Ocorrência de violência doméstica',
      texto: 'Aviso de conteúdo: esta simulação trata de violência doméstica. Pause quando precisar.\n\n' +
        'Computador: clique para usar a ferramenta e falar com as pessoas · segure Q para a roleta de equipamentos (taser, pistola…) · T ferramentas · R rádio · K checklist.\n' +
        'Quest: gatilho usa/clica/dispara · segure A ou X e escolha com o analógico na roleta de equipamentos · Y ou B abre as ferramentas · grip liga a lanterna.',
      botoes: [
        { label: 'Modo treino (objetivos e dicas na tela)', acao: () => { S.modo = 'treino'; comecar(); } },
        { label: 'Modo avaliação (sem dicas)', acao: () => { S.modo = 'avaliacao'; comecar(); } },
        { label: S.voz === false ? 'Voz sintética: desligada (só legendas)' : 'Voz sintética: ligada', acao: () => { S.voz = S.voz === false; aviso(); } },
        { label: 'Cancelar', acao: () => menu.esconder() }
      ]
    });
  }
  async function comecar() {
    fecharPaineis();
    // espera os personagens terminarem de baixar (~19 MB; ate 30 s em rede lenta, depois usa os bonecos)
    let carregou = false;
    modelosProntos.then(() => { carregou = true; });
    await new Promise(r => setTimeout(r, 0));
    if (!carregou) {
      menu.mostrar({ tag: 'Treinamento', titulo: 'Carregando personagens…', texto: 'Aguarde alguns segundos.', botoes: [] });
      await Promise.race([modelosProntos, new Promise(r => setTimeout(r, 30000))]);
      menu.esconder();
    }
    sortear();
    Object.assign(S, { ativo: true, inicio: performance.now(), fim: 0, feitos: new Map(), erros: [], graves: [], log: [], ferramenta: 'mao', luvas: false,
      identificado: false, socorroOuvido: false, entrou: false, contatoVitima: false, separado: false, algemado: false, desistenciaResolvida: false,
      criancaAchada: false, vestReconhecidos: new Set(), vestFotografados: new Set(), placas: 0, fitas: [], fitaInicio: null, tempoFachada: 0, tempoDentro: 0, avisoAgressor: false,
      apoio: false, agressorAchado: false, rendido: false, abordando: false, historia: false, capitulo: null, placasVest: new Set(), avisoFotos: false , advertencia: null, contido: null });
    empunhar();
    if (ctx.hotspots) ctx.hotspots.visible = false;      // sem marcadores (no modo treino os objetivos guiam)
    criarNPCs();
    montarQuintal();
    if (S.variacao.crianca !== 'vizinha') window.__som?.iniciarTreino();   // choro baixo de onde a crianca esta
    rig.position.set(1.0, 0, 18.4); ctx.setYaw(0);
    const lin = CEN.chamada_190.legenda; let t = 0;
    lin.forEach(([q, txt]) => { setTimeout(() => falar('Ligação 190 · ' + q, txt, 'f'), t); t += Math.max(2600, txt.length * 70, duracaoFala(txt) * 1000 + 450); });
    setTimeout(() => falar('Rádio · COPOM', CEN.chamada_190.despacho, 'm'), t + 400);
    if (S.modo === 'treino') setTimeout(() => dica('Os objetivos aparecem no canto da tela. Comece informando a chegada pelo rádio (R ou menu).'), t + 4000);
    status();
  }
  function encerrar() {
    if (!S.ativo) return;
    if (!S.feitos.has('acionar_samu')) registrar('sem_socorro', 'vítima com lesão visível (lábio e braço)');
    if (S.contatoVitima && !S.erros.some(e => /Repetir perguntas/.test(e.texto))) registrar('sem_repeticao');   // credito por NAO repetir
    if (S.variacao.agressor === 'escondido' && !S.agressorAchado) S.erros.push({ id: 'agressor_nao_achado', texto: 'Agressor escondido no quintal não foi localizado', pontos: -5, feedback: 'A vítima indicou que ele estava por perto: faça a busca nos fundos com a lanterna.', t: tempo() });
    S.fim = performance.now(); S.ativo = false; fecharPaineis(); status();
    const rel = relatorio(); mostrarRelatorio(rel);
  }
  function relatorio() {
    let possiveis = 0, obtidos = 0; const fases = [];
    for (const f of CEN.fases) {
      if (S.historia && (f.id === 'F1' || f.id === 'F2')) continue;     // modo historia comeca na abordagem
      let fp = 0, fo = 0; const itens = [];
      for (const a of f.acoes || []) {
        if (!cond(a.condicao)) continue;
        if (a.id === 'reconhecer_vestigios') { const n = Math.min(a.max, S.vestReconhecidos.size); fp += a.max; fo += n * a.pontos_por_item; itens.push({ texto: `${a.texto} (${n}/${a.max})`, ok: n > 0, pontos: n }); continue; }
        fp += a.pontos; const ok = S.feitos.has(a.id); if (ok) fo += a.pontos; itens.push({ texto: a.texto, ok, pontos: ok ? a.pontos : 0, base: a.base });
      }
      possiveis += fp; obtidos += fo; fases.push({ nome: f.nome, obtidos: fo, possiveis: fp, itens });
    }
    const desc = S.erros.reduce((s, e) => s + e.pontos, 0) + S.graves.reduce((s, e) => s + e.pontos, 0);
    const nota = Math.max(0, Math.round((obtidos + desc) / possiveis * 100));
    const aprovado = nota >= CEN.aprovacao.pontos_minimos && !(CEN.aprovacao.sem_falha_grave && S.graves.length);
    return { cenario: CEN.id, data: new Date().toISOString(), tempo: fmt(tempo()), modo: S.historia ? 'historia' : S.modo, variacao: S.variacao, nota, aprovado, obtidos, descontos: desc, possiveis,
      fases, erros: S.erros, falhas_graves: S.graves, fotos: [...S.vestFotografados], vestigios_reconhecidos: [...S.vestReconhecidos], placas: S.placas, fitas: S.fitas.length, linha_do_tempo: S.log };
  }
  function mostrarRelatorio(r) {
    const txtFases = r.fases.map(f => `${f.nome}: ${f.obtidos}/${f.possiveis}`).join('\n');
    const txtErros = [...r.falhas_graves.map(g => '⚠ FALHA GRAVE: ' + g.texto), ...r.erros.map(e => `• ${e.texto} (${e.pontos})${e.feedback ? ' — ' + e.feedback : ''}`)].join('\n') || 'Nenhum erro registrado.';
    menu.mostrar({
      tag: 'Relatório', titulo: `Nota ${r.nota}/100 · ${r.aprovado ? 'APROVADO' : 'NÃO APROVADO'}`,
      texto: `Tempo: ${r.tempo} · Vestígios reconhecidos: ${r.vestigios_reconhecidos.length} · Fotos: ${r.fotos.length}\n\n${txtFases}\n\n${txtErros}`,
      botoes: [{ label: 'Nova ocorrência (outras variações)', acao: () => { fecharPaineis(); aviso(); } }, { label: 'Fechar', acao: () => menu.esconder() }], longe: 1.4
    });
    const el = document.getElementById('relatorioHTML');
    if (el) {
      el.innerHTML = `<h2>Nota ${r.nota}/100 — ${r.aprovado ? 'aprovado' : 'não aprovado'}</h2>
        <p>Tempo ${r.tempo} · variação: ${Object.entries(r.variacao).map(([k, v]) => k + ' = ' + v).join(', ')}</p>
        ${r.fases.map(f => `<h3>${f.nome} <small>${f.obtidos}/${f.possiveis}</small></h3><ul>${f.itens.map(i => `<li class="${i.ok ? 'ok' : 'nao'}">${i.ok ? '✓' : '✗'} ${i.texto}${i.base ? ` <em>(${i.base})</em>` : ''}</li>`).join('')}</ul>`).join('')}
        <h3>Erros e falhas graves</h3><ul>${txtErros.split('\n').map(l => `<li>${l}</li>`).join('')}</ul>
        <p><button type="button" id="baixarRel">Baixar relatório (JSON)</button> <button type="button" id="fecharRel">Fechar</button></p>`;
      el.hidden = false;
      document.getElementById('baixarRel').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' })); a.download = `relatorio_${r.cenario}_${Date.now()}.json`; a.click(); };
      document.getElementById('fecharRel').onclick = () => el.hidden = true;
    }
  }

  /* ================= modo exploracao: clicar nos personagens antes de iniciar o treinamento ================= */
  function explorar(ray) {
    const hv = ray.intersectObjects(vestHits.filter(h => h.userData.vest.externo), false)[0];
    if (hv && hv.distance < 5) { legenda('Vestígio', hv.object.userData.vest.nome + ' — no treinamento: não tocar, marcar, fotografar e preservar.', 5); return true; }
    const hn = ray.intersectObjects(Object.values(npcs).map(n => n.userData.hit), false)[0];
    if (!hn || hn.distance > 5) return false;
    const n = hn.object.userData.npc;
    if (n === 'Vítima') relatoVitima();
    else if (n === 'Agressor') modoHistoria();
    else if (n === 'Vizinho') dizer(npcs.vizinho, 'Vizinho', { texto: 'Eu ouvi gritaria e barulho de coisa quebrando. Já é a segunda vez esse mês.', gesto: 'falando' }, 'm');
    else if (n === 'Criança') dizer(npcs.crianca, 'Criança', { texto: 'Moço… cadê a minha mãe?' }, 'c');
    return true;
  }

  /* ================= modo historia: a partir da exploracao, sem voltar para a rua; capitulos guiados ================= */
  const CAPITULOS = {
    abordagem: { titulo: 'Capítulo 1 · Abordagem', texto: 'Ele estava escondido atrás do arbusto. Identifique-se, dê ordens claras e conduza a prisão: busca pessoal, algemas só com justificativa, voz de prisão e direitos, e leve-o até a viatura.' },
    preservacao: { titulo: 'Capítulo 2 · Preservação do local', texto: 'O agressor está preso na viatura. IMPORTANTE: agora fotografe os vestígios com placa numerada antes de qualquer outra coisa — a perícia depende disso.\n\nComo fazer: aponte para o vestígio, aperte o gatilho e escolha "Fotografar com placa numerada". São pelo menos 6, dentro da casa (sala e jantar) e no quintal (pegadas, marca de mão, faca). Depois isole a sala e o jantar com a fita zebrada e solicite a perícia pelo rádio. Use luvas e não mova nada.' },
    vitima: { titulo: 'Capítulo 3 · Atendimento à vítima', texto: 'Local preservado. Agora cuide da vítima: acione o SAMU pelo rádio, informe os direitos e serviços (medida protetiva, DEAM, Defensoria, 180), proteja a criança e combine a condução à DEAM.' },
    fim: { titulo: 'Ocorrência concluída', texto: 'Você concluiu as etapas principais. Veja o relatório com o que foi feito, os erros e a base legal de cada item.' }
  };
  function capitulo(id) {
    S.capitulo = id; const c = CAPITULOS[id];
    fecharPaineis();
    menu.mostrar({ tag: 'Modo história', titulo: c.titulo, texto: c.texto, longe: 1.3,
      botoes: id === 'fim' ? [{ label: 'Ver relatório', acao: encerrar }, { label: 'Continuar na cena', acao: () => menu.esconder() }]
                           : [{ label: 'Entendi', acao: () => menu.esconder() }] });
    S.log.push({ t: +tempo().toFixed(1), id: 'capitulo', extra: id });
  }
  let ultimoLembrete = 0;
  function avisoPreservacao() {
    if (!S.ativo || S.avisoFotos) return;
    S.avisoFotos = true; ultimoLembrete = performance.now();
    falar('Rádio · COPOM', 'Guarnição, perícia a caminho. Preservem o local e fotografem os vestígios com placa até a chegada.', 'm');
    setTimeout(() => {
      if (S.historia) return capitulo('preservacao');
      fecharPaineis();
      menu.mostrar({ tag: 'Próximo passo', titulo: 'Fotografe os vestígios', longe: 1.3, texto: CAPITULOS.preservacao.texto,
        botoes: [{ label: 'Entendi', acao: () => menu.esconder() }] });
    }, 4500);
  }
  function lembrarFotos() {                               // lembrete enquanto faltarem fotos (a cada ~70 s)
    if (!S.ativo || !S.avisoFotos || S.vestFotografados.size >= 6) return;
    if (performance.now() - ultimoLembrete < 70000 || menu.mesh.visible || dialogo.mesh.visible) return;
    ultimoLembrete = performance.now();
    legenda('Lembrete', `Fotografe os vestígios com placa: ${S.vestFotografados.size} de 6. Aponte para o vestígio e aperte o gatilho.`, 6);
  }
  function avancarHistoria() {                            // chamado pelo status (1x por segundo)
    if (!S.historia || !S.ativo) return;
    const f = id => S.feitos.has(id);
    if (S.capitulo === 'preservacao' && S.vestReconhecidos.size >= 6 && f('isolar_local') && f('solicitar_pericia')) capitulo('vitima');
    else if (S.capitulo === 'vitima' && f('acionar_samu') && f('informar_direitos') && f('conducao_deam')) capitulo('fim');
  }
  function modoHistoria() {
    const ag = npcs.agressor; if (!ag || S.ativo) return;
    const forc = (new URLSearchParams(location.search).get('v') || '').match(/reacao:(\w+)/);
    const ops = CEN.variacoes.reacao;
    S.variacao.reacao = forc && ops.includes(forc[1]) ? forc[1] : ops[Math.floor(Math.random() * ops.length)];
    S.variacao.fuga = 'nao';
    Object.assign(S, { ativo: true, historia: true, modo: 'treino', inicio: performance.now(), fim: 0, feitos: new Map(), erros: [], graves: [], log: [],
      ferramenta: 'mao', luvas: false, entrou: true, identificado: true, contatoVitima: true, separado: false, algemado: false, rendido: false,
      abordando: false, agressorAchado: false, criancaAchada: false, vestReconhecidos: new Set(), vestFotografados: new Set(), placas: 0, fitas: [],
      fitaInicio: null, desistenciaResolvida: false, apoio: false, capitulo: 'abordagem', placasVest: new Set(), avisoFotos: false , advertencia: null, contido: null });
    empunhar();
    status();
    descobrirAgressor();
  }

  /* ================= missao do quintal: rastros, faca descartada, abordagem do agressor escondido ================= */
  function decal(desenhar, w, h, larg, alt) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; desenhar(cv.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.Mesh(new THREE.PlaneGeometry(larg, alt), new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: .05,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: .85 }));
  }
  const pegada = (g, w, h) => {             // sola de tenis com barro
    g.fillStyle = 'rgba(58,40,24,.85)';
    g.beginPath(); g.ellipse(w / 2, h * .32, w * .36, h * .27, 0, 0, 7); g.fill();
    g.beginPath(); g.ellipse(w / 2, h * .78, w * .28, h * .17, 0, 0, 7); g.fill();
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,.55)';
    for (let y = h * .1; y < h * .95; y += h * .07) g.fillRect(w * .2, y, w * .6, h * .022);
    g.globalCompositeOperation = 'source-over';
  };
  const maoSangue = (g, w, h) => {          // mao apoiada na parede, arrastada para baixo
    g.fillStyle = 'rgba(92,8,8,.88)';
    g.beginPath(); g.ellipse(w * .5, h * .55, w * .2, h * .16, 0, 0, 7); g.fill();
    [[.3, .32, .05, .14, -.35], [.42, .24, .05, .17, -.12], [.55, .23, .05, .17, .08], [.67, .29, .045, .14, .3], [.74, .5, .045, .1, .9]]
      .forEach(([x, y, rx, ry, a]) => { g.beginPath(); g.ellipse(w * x, h * y, w * rx, h * ry, a, 0, 7); g.fill(); });
    g.fillStyle = 'rgba(92,8,8,.55)';
    for (let i = 0; i < 5; i++) g.fillRect(w * (.36 + i * .06), h * .65, w * .025, h * (.15 + Math.random() * .2));
  };
  function montarQuintal() {
    for (const o of S.quintal) { scene.remove(o); const i = vestHits.indexOf(o); if (i >= 0) vestHits.splice(i, 1); }
    S.quintal = [];
    for (const vv of CEN.vestigios) {
      if (!vv.externo || !cond(vv.condicao)) continue;
      const [x, y, z] = vv.pos;
      if (vv.externo === 'pegadas') {          // da beira da varanda em direcao ao quintal lateral
        for (let i = 0; i < 7; i++) {
          const m = decal(pegada, 64, 160, .11, .28), lado = i % 2 ? .09 : -.09;
          m.rotation.x = -Math.PI / 2; m.rotation.z = -Math.PI / 2 + .35;
          m.position.set(x - 1.4 + i * .42, .006, z + .5 - i * .15 + lado); scene.add(m); S.quintal.push(m);
        }
      } else if (vv.externo === 'mao_sangue') {
        const m = decal(maoSangue, 128, 160, .2, .25); m.rotation.y = Math.PI / 2; m.position.set(6.212, y, z); scene.add(m); S.quintal.push(m);
      } else if (vv.externo === 'faca') {
        const f = faca(); f.remove(f.userData.hit); f.position.set(x, y, z); f.rotation.y = 2.2; scene.add(f); S.quintal.push(f); vv._obj = f;
      }
      const h = new THREE.Mesh(new THREE.SphereGeometry(.45, 10, 8), new THREE.MeshBasicMaterial({ visible: false }));
      h.position.set(x, Math.max(y, .3), z); h.userData.vest = vv; scene.add(h); vestHits.push(h); S.quintal.push(h);
    }
  }
  function dica(texto) { if (S.modo !== 'avaliacao' && S.ativo) legenda('Dica do instrutor', texto, 6); }
  function opcoesJSON(lista, aoEscolher) {
    return lista.map(op => ({ label: op.fala, acao: () => {
      dialogo.esconder();
      if (op.acao) registrar(op.acao);
      if (op.tambem) registrar(op.tambem);
      if (op.erro) registrar(op.erro);
      if (op.falha) registrar(op.falha);
      if (op.feedback && S.modo === 'treino') setTimeout(() => legenda('Instrutor', op.feedback, 7), 2500);
      aoEscolher?.(op);
    } }));
  }
  function levantar(ag, depois = 'nervoso') {
    const u = ag?.userData; if (!u?.real) return;
    if (!AGACHADO.has(u.pose) || !u.acoes.levantando) return animar(ag, depois, 1e6);
    const ac = u.acoes.levantando; ac.setLoop(THREE.LoopOnce, 1); ac.clampWhenFinished = true; ac.timeScale = 1.5;
    animar(ag, 'levantando', 1e6, .25);
    // o clipe tem ~2 s de levantar e depois fica parado: troca para a pose em pe assim que ele termina de subir
    setTimeout(() => { if (u.pose === 'levantando') animar(ag, depois, 1e6, .35); }, Math.min(ac.getClip().duration, 2.1) / 1.5 * 1000);
  }
  function descobrirAgressor() {
    if (S.agressorAchado) return;
    S.agressorAchado = true; registrar('localizar_agressor');
    if (S.apoio) registrar('apoio_antes_abordagem');
    const ag = npcs.agressor; if (!ag) return;
    ag.userData.semVirar = false;
    levantar(ag, 'nervoso');                               // fica em pe para a abordagem
    dica('Ele estava agachado atrás do arbusto. Mantenha distância, identifique-se e dê ordens claras.');
    abrirAbordagem();
  }
  function abrirAbordagem() {
    S.abordando = true;
    falarDialogo('Abordagem', opcoesJSON(CEN.abordagem.inicio, op => { S.ordemCorreta = op.acao === 'verbalizacao'; reagir(); }), 'Suspeito escondido no quintal');
  }
  function abordagemClique() {
    if (S.rendido && !npcs.agressor.userData.destino) return S.ferramenta === 'algemas' ? algemar() : abrirPrisao();
    if (!S.agressorAchado) return descobrirAgressor();
    if (!S.abordando && !S.rendido && !npcs.agressor.userData.destino) abrirAbordagem();
  }
  function reagir() {
    const ag = npcs.agressor, r = S.variacao.reacao, fala = CEN.abordagem.reacao_fala[r];
    S.abordando = false;
    dizer(ag, 'Agressor', { texto: fala }, 'm');
    if (r === 'rende_se') return render(false);
    if (r === 'foge') {
      animar(ag, 'correndo', 1e6); ag.userData.vel = 4.2;
      ag.userData.rota = [new THREE.Vector3(13.6, 0, -6.5), new THREE.Vector3(15.2, 0, -10.8)];
      ag.userData.aoChegar = () => {                          // chegou ao muro: espera a decisao do policial
        if (S.rendido) return;
        animar(ag, 'nervoso', 1e6); ag.userData.noMuro = true;
        if (ag.userData.decisao === 'foge') pularMuro();
      };
      setTimeout(() => falarDialogo('Fuga', opcoesJSON(CEN.abordagem.fuga, op => {
        if (op.resultado === 'rende') { ag.userData.rota = []; ag.userData.destino = null; render(); }
        else { ag.userData.decisao = 'foge'; if (ag.userData.noMuro) pularMuro(); }
      }), 'Ele está correndo para o muro dos fundos!'), 700);
    } else if (r === 'volta_casa') {
      animar(ag, 'andando', 1e6); ag.userData.vel = 1.9;
      ag.userData.rota = [new THREE.Vector3(8.3, 0, 3.4), new THREE.Vector3(6.9, 0, 5.4)];
      ag.userData.aoChegar = () => { if (!S.rendido) render(); };
      setTimeout(() => falarDialogo('Risco à vítima', opcoesJSON(CEN.abordagem.retorno, op => {
        if (op.resultado === 'rende') { ag.userData.rota = []; ag.userData.destino = null; render(); }
      }), 'Ele está voltando para a casa, onde está a vítima!'), 700);
    }
  }
  function render(falarDeNovo = true) {
    const ag = npcs.agressor; S.rendido = true;
    ag.userData.destino = null; ag.userData.rota = [];
    const maos = (S.ordemCorreta || falarDeNovo) && ag.userData.acoes?.maos_cabeca;   // falarDeNovo = contido apos fugir/voltar
    animar(ag, maos ? 'maos_cabeca' : 'nervoso', 1e6, .45);
    if (!maos) dica('Ele parou, mas sem ordem clara não sabe o que fazer: dê o comando "mãos na cabeça" antes de se aproximar.');
    if (falarDeNovo) setTimeout(() => dizer(ag, 'Agressor', { texto: 'Tá bom! Tô parado… não atira!' }, 'm'), 600);
    if (maos) dica('Ele se rendeu com as mãos na cabeça: clique nele para a busca pessoal e a voz de prisão. Algemas só com justificativa (STF SV 11).');
  }
  function pularMuro() {
    const ag = npcs.agressor, ini = ag.position.clone(), t0 = performance.now();
    const MURO_Z = -11.5, TOPO = 2.2, perto = MURO_Z + .42;   // muro dos fundos: face em z = -11,4, 2,2 m de altura
    S.variacao.fuga = 'sim'; ag.userData.semVirar = true; ag.userData.destino = null; ag.userData.rota = [];
    ag.rotation.order = 'YXZ'; ag.rotation.y = Math.PI;       // de frente para o muro
    animar(ag, 'escondido', 1e6, .2);                          // 1) agacha para pegar impulso
    let fase = 1;
    const passo = () => {
      const t = (performance.now() - t0) / 1000;
      if (t < .35) ag.position.set(ini.x, 0, ini.z + (perto - ini.z) * (t / .35));
      else if (t < .8) {                                       // 2) salta e agarra o topo do muro (bracos para cima)
        if (fase < 2) { fase = 2; animar(ag, 'escalando', 1e6, .12); }
        const k = (t - .35) / .45; ag.position.set(ini.x, Math.sin(k * Math.PI / 2) * .85, perto);   // maos na borda do muro
      } else if (t < 1.55) {                                   // 3) puxa o corpo e sobe agachado em cima do muro
        if (fase < 3) { fase = 3; animar(ag, 'escondido', 1e6, .3); }
        const k = (t - .8) / .75, e = k * k * (3 - 2 * k);
        ag.position.set(ini.x, .85 + (TOPO - .85) * e, perto + (MURO_Z - perto) * e); ag.rotation.x = .45 * Math.sin(k * Math.PI);
      } else if (t < 1.9) { ag.position.set(ini.x, TOPO, MURO_Z); ag.rotation.x = 0; }   // 4) equilibra em cima do muro
      else if (t < 2.45) {                                     // 5) pula para o outro lado
        const k = (t - 1.9) / .55; ag.position.set(ini.x, TOPO + .25 * Math.sin(k * Math.PI) - TOPO * k * k, MURO_Z - 1.1 * k);
      } else { ag.visible = false; setTimeout(avisoPreservacao, 9000); return; }
      requestAnimationFrame(passo);
    };
    passo();
    legenda('Guarnição', 'O suspeito pulou o muro dos fundos e fugiu.', 4);
    dica('Informe pelo rádio a fuga e as características do agressor (R → "Informar fuga e características").');
  }
  function abrirPrisao() {
    const ops = opcoesJSON(CEN.abordagem.prisao, op => {
      if (op.resposta) setTimeout(() => op.acao === 'busca_pessoal' ? legenda('Busca pessoal', op.resposta, 5)   // narracao (so texto)
                                                                    : falar('Agressor', op.resposta, 'm'), 300);  // fala dele (voz gravada)
      if (op.acao === 'conduzir_viatura') conduzir();
    });
    if (!S.algemado) ops.splice(1, 0, { label: 'Algemar (justificar o motivo)', acao: () => { dialogo.esconder(); algemar(); } });
    falarDialogo('Prisão', ops, 'Procedimento com o detido');
  }
  function conduzir() {
    if (npcs.agressor?.userData.caido === 'pistola') return legenda('Guarnição', 'Ferido por disparo: não conduzir. Aguardar o SAMU no local e preservar a cena.', 5);
    const ag = npcs.agressor; S.separado = true; registrar('separar_partes'); levantarDoChao(ag);
    animar(ag, 'andando', 1e6); ag.userData.vel = 1.3; ag.userData.semVirar = true;
    const p = ag.position, dentro = Math.abs(p.x) < 6.2 && Math.abs(p.z) < 4.3;
    ag.userData.rota = [...(dentro ? [new THREE.Vector3(p.x * .3, 0, 2.6), new THREE.Vector3(0, 0, 5.6)] : [new THREE.Vector3(8.6, 0, 7.6)]),   // de dentro: pela porta da frente
      // portao: a folha de x=0 a 2 fica fechada; a outra (dobradica em x=-2) esta aberta para dentro, com a ponta em x=-0,8.
      // o vao livre fica entre x=-0,8 e x=0: passa por x=-0,4
      new THREE.Vector3(-.4, 0, 11.4), new THREE.Vector3(-.4, 0, 14.4), new THREE.Vector3(3.0, 0, 16.4)];
    ag.userData.aoChegar = () => { animar(ag, 'parada', 1e6); ag.rotation.y = Math.PI / 2; ag.userData.semVirar = true; setTimeout(avisoPreservacao, 1500); };
    legenda('Guarnição', 'Conduzindo o preso até a viatura.', 3);
  }
  function moverNPC(n, dt) {
    const u = n.userData;
    if (!u.destino && u.rota?.length) u.destino = u.rota.shift();
    if (!u.destino) return;
    V2.copy(u.destino).sub(n.position); V2.y = 0;
    const L = V2.length();
    if (L < .12) { u.destino = null; if (!u.rota?.length) { const cb = u.aoChegar; u.aoChegar = null; cb?.(); } return; }
    n.position.addScaledVector(V2.normalize(), Math.min(L, (u.vel || 1.4) * dt));
    const alvo = Math.atan2(V2.x, V2.z); let d = alvo - n.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
    n.rotation.y += d * Math.min(1, dt * 8);
    camera.getWorldDirection(V2);                         // V2 volta a ser a direcao do olhar (usada no quadro)
  }
  function facaQuintal(vv, hit) {
    falarDialogo('Vestígio', opcoesJSON(CEN.abordagem.faca_quintal, op => {
      reconhecer(vv);
      if (op.acao === 'preservar_faca_quintal') fotografarVestigio(vv, hit);
      if (op.precisa_luvas || op.erro) {                     // recolhida: sai do lugar
        if (op.precisa_luvas && !S.luvas) registrar('faca_sem_luva');
        if (vv._obj) scene.remove(vv._obj);
        legenda('Guarnição', op.precisa_luvas ? 'Faca recolhida' + (S.luvas ? ', embalada e lacrada.' : ' sem luvas.') : 'Faca recolhida com a mão.', 3);
      }
    }), vv.nome);
  }

  /* ================= objetivos (modo treino) ================= */
  function objetivosHistoria() {                          // objetivos do capitulo atual do modo historia
    const f = id => S.feitos.has(id), v = S.variacao, L = [], c = S.capitulo;
    if (c === 'abordagem') {
      if (!S.rendido && v.fuga !== 'sim') L.push('Aborde o agressor: identifique-se e dê ordens claras');
      if (S.rendido && !f('busca_pessoal')) L.push('Faça a busca pessoal no detido');
      if (S.rendido && !f('informar_direitos_preso')) L.push('Dê voz de prisão e informe os direitos');
      if (S.rendido && !f('conduzir_viatura')) L.push('Conduza o preso à viatura');
      if (v.fuga === 'sim' && !f('informar_fuga_radio')) L.push('Informe a fuga e as características pelo rádio');
    } else if (c === 'preservacao') {
      if (S.vestReconhecidos.size < 6) L.push(`Reconheça e fotografe os vestígios com placa (${S.vestReconhecidos.size}/6)`);
      if (v.faca === 'quintal' && !f('preservar_faca_quintal')) L.push('Preserve a faca descartada no quintal');
      if (!f('isolar_local')) L.push('Isole a sala e o jantar com a fita zebrada');
      if (!f('solicitar_pericia')) L.push('Solicite a perícia pelo rádio');
    } else if (c === 'vitima') {
      if (!f('acionar_samu')) L.push('Acione o SAMU pelo rádio');
      if (!f('informar_direitos')) L.push('Informe à vítima os direitos e os serviços');
      if (v.crianca !== 'vizinha' && !f('proteger_crianca')) L.push('Proteja a criança (Conselho Tutelar)');
      if (!f('conducao_deam')) L.push('Combine a condução à DEAM');
    }
    if (!L.length) L.push(c === 'fim' ? 'Concluído: veja o relatório (menu → Encerrar)' : 'Continue: o próximo capítulo já vai abrir');
    return L.slice(0, 4);
  }
  function objetivos() {
    if (S.historia) return objetivosHistoria();
    const f = id => S.feitos.has(id), v = S.variacao, L = [];
    if (!S.entrou && !f('radio_chegada')) L.push('Informe a chegada pelo rádio');
    if (!f('identificar_se') && !S.entrou) L.push('Bata na porta e identifique-se');
    else if (S.socorroOuvido && !f('entrada_legitima')) L.push('Pedido de socorro: entre na casa');
    if (S.entrou) {
      if (!S.contatoVitima) L.push('Fale com a vítima');
      if (!f('acionar_samu')) L.push('Acione o SAMU pelo rádio');
      if (v.crianca !== 'vizinha' && !S.criancaAchada) L.push('Localize a criança');
      if (v.agressor === 'escondido' || v.agressor === 'fugiu') {
        if (!f('buscar_quintal')) L.push('Ele saiu da casa: faça a busca no quintal com a lanterna');
        else if (v.agressor === 'escondido' && !S.agressorAchado) L.push('Procure o agressor no quintal lateral');
      } else if (!S.separado) L.push('Separe o agressor da vítima');
      if (S.rendido && !f('busca_pessoal')) L.push('Faça a busca pessoal no detido');
      if (S.rendido && !f('informar_direitos_preso')) L.push('Dê voz de prisão e informe os direitos');
      if (S.rendido && !f('conduzir_viatura')) L.push('Conduza o preso à viatura');
      if ((v.agressor === 'fugiu' || v.fuga === 'sim') && !f('informar_fuga_radio')) L.push('Informe a fuga e as características pelo rádio');
      if (v.faca === 'quintal' && !f('preservar_faca_quintal') && S.vestReconhecidos.has('V15') === false && f('buscar_quintal')) L.push('Procure armas ou objetos descartados no quintal');
      if (S.vestReconhecidos.size < 6) L.push(`Reconheça e fotografe os vestígios (${S.vestReconhecidos.size}/6)`);
      if (!f('isolar_local')) L.push('Isole a sala e o jantar com a fita');
      if (!f('solicitar_pericia')) L.push('Solicite a perícia pelo rádio');
      if (!f('informar_direitos')) L.push('Informe à vítima os direitos e os serviços');
      if (!f('conducao_deam')) L.push('Combine a condução à DEAM');
    }
    if (!L.length) L.push('Tudo feito: encerre a ocorrência (menu → Encerrar)');
    return L.slice(0, 4);
  }
  const ocv = document.createElement('canvas'); ocv.width = 640; ocv.height = 300;
  const otex = new THREE.CanvasTexture(ocv); otex.colorSpace = THREE.SRGBColorSpace;
  const objVR = new THREE.Mesh(new THREE.PlaneGeometry(.42, .42 * 300 / 640), new THREE.MeshBasicMaterial({ map: otex, transparent: true, depthTest: false, toneMapped: false, fog: false }));
  objVR.position.set(-.32, .2, -.9); objVR.renderOrder = 1002; objVR.visible = false; camera.add(objVR);
  const objHTML = document.createElement('div'); objHTML.id = 'objetivosHTML'; objHTML.hidden = true;
  Object.assign(objHTML.style, { position: 'fixed', right: '16px', top: '16px', maxWidth: 'min(340px, calc(100vw - 32px))', zIndex: 6,
    background: 'rgba(11,14,22,.88)', color: '#efe9df', border: '1px solid rgba(240,163,64,.5)', borderRadius: '6px', padding: '10px 14px',
    font: '13px/1.45 "Segoe UI", system-ui, sans-serif', pointerEvents: 'none' });
  document.body.appendChild(objHTML);
  let ultimoObj = '';
  function mostrarObjetivos() {
    const on = S.ativo && S.modo === 'treino', L = on ? objetivos() : [], chave = on + L.join('|') + renderer.xr.isPresenting;
    if (chave === ultimoObj) return; ultimoObj = chave;
    objHTML.hidden = !on || renderer.xr.isPresenting; objVR.visible = on && renderer.xr.isPresenting;
    if (!on) return;
    objHTML.innerHTML = '<b style="color:#f0a340;font:600 11px Consolas,monospace;letter-spacing:.08em">OBJETIVOS</b><br>' + L.map(t => '▸ ' + t).join('<br>');
    const g = ocv.getContext('2d'); g.clearRect(0, 0, 640, 300);
    g.fillStyle = 'rgba(11,14,22,.85)'; g.beginPath(); g.roundRect(0, 0, 640, 300, 16); g.fill();
    g.fillStyle = '#f0a340'; g.font = '600 22px Consolas, monospace'; g.fillText('OBJETIVOS', 22, 38);
    g.fillStyle = '#efe9df'; g.font = '400 25px Segoe UI, sans-serif';
    let y = 80; for (const t of L) { let l = '▸ ', first = true; for (const w of t.split(' ')) { const tt = l + w + ' '; if (g.measureText(tt).width > 600 && l.trim()) { g.fillText(l, 22, y); y += 30; l = '  '; first = false; } else l = tt; } g.fillText(l, 22, y); y += 38; if (y > 290) break; }
    otex.needsUpdate = true;
  }

  /* ================= status (computador) ================= */
  function status() {
    const el = document.getElementById('statusTrein'); if (!el) return;
    el.hidden = !S.ativo;
    el.innerHTML = `<b>Ocorrência em andamento</b> · ${fmt(tempo())}${S.modo === 'treino' ? ' · modo treino' : ''}<br>Ferramenta: ${FERR[S.ferramenta]} · Luvas: ${S.luvas ? 'sim' : 'não'} · Vestígios: ${S.vestReconhecidos.size}`;
    mostrarObjetivos(); avancarHistoria(); lembrarFotos();
    if (S.ativo && S.vestFotografados.size >= 6 && !S.feitos.has('isolar_local')) mostrarGuiaFita();
    if (guiaFita.grupo && ((S.feitos.has('isolar_local') && guiaFita.linhas.every(l => l.feita)) || !S.ativo)) limparGuiaFita();
  }

  /* ================= verificacoes automaticas por quadro ================= */
  let ultimo = performance.now();
  function quadro() {
    const agora = performance.now(), dt = (agora - ultimo) / 1000; ultimo = agora;
    if (agora > legAte) { leg.visible = false; const hl = document.getElementById('legendaHTML'); if (hl && !hl.hidden) hl.hidden = true; }
    if (guiaFita.grupo) matGuia.opacity = .3 + .25 * Math.sin(agora / 300);      // cones guia pulsando
    quadroArmas(dt, agora);
    camera.getWorldPosition(V); camera.getWorldDirection(V2);
    for (const n of Object.values(npcs)) {
      n.userData.mixer?.update(dt);
      animarRosto(n, dt, agora);
      olhar(n, dt, V);
      ajustarAreaClique(n);
      atualizarAlgemas(n);
      moverNPC(n, dt);
      // vira o corpo para o policial quando ele chega perto (o modelo olha para +Z)
      if (n.userData.real && n !== npcs.crianca && !n.userData.destino && !n.userData.semVirar && V.distanceTo(n.position) < 3.5) {
        const alvo = Math.atan2(V.x - n.position.x, V.z - n.position.z);
        let d = alvo - n.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
        n.rotation.y += d * Math.min(1, dt * 2.5);
      }
    }
    if (!S.ativo) return;
    const dentroCasa = V.x > -6 && V.x < 6 && V.z > -4 && V.z < 4;
    if (dentroCasa && !S.entrou) { S.entrou = true; if (!S.identificado) registrar('entrada_sem_identificacao'); }
    if (V.z > 13.8 && V2.z < -.6) { S.tempoFachada += dt; if (S.tempoFachada > 3) registrar('observar_fachada'); }
    if (dentroCasa && ctx.lanternaLigada()) registrar('uso_lanterna');
    if (npcs.crianca && !S.criancaAchada && V.distanceTo(npcs.crianca.position.clone().setY(V.y)) < 3) { S.criancaAchada = true; registrar('localizar_crianca'); window.__som?.pararChoro(); falar('Criança', 'Moço… cadê a minha mãe?', 'c'); }
    if (dentroCasa) S.tempoDentro += dt;
    // busca no quintal lateral/fundos com a lanterna
    if (V.x > 6.5 && V.x < 16.8 && V.z < 4.2 && V.z > -11.3 && ctx.lanternaLigada()) registrar('buscar_quintal');
    const esc = npcs.agressor;
    if (esc && S.variacao.agressor === 'escondido' && !S.agressorAchado) {
      const d = V.distanceTo(esc.position.clone().setY(.6));
      const olhando = V2.dot(esc.position.clone().setY(.6).sub(V).normalize()) > .93;
      if (d < 4 || (d < 10 && olhando && ctx.lanternaLigada())) descobrirAgressor();
    }
    const ag = npcs.agressor;
    if (ag && !S.separado && !S.algemado && S.variacao.agressor !== 'escondido') {
      if (S.tempoDentro > 90 && !S.avisoAgressor) { S.avisoAgressor = true; falar('Agressor', 'Fala alguma coisa pra eles e eu te pego depois!', 'm'); }
      if (S.tempoDentro > 90) ag.position.lerp(new THREE.Vector3(-2.4, 0, 0.9), .01);
      if (S.tempoDentro > 120) registrar('vitima_com_agressor');
    }
    if (Math.floor(agora / 1000) !== Math.floor((agora - dt * 1000) / 1000)) status();
  }

  /* ================= entradas ================= */
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (e.code === 'KeyT') S.ativo ? abrirFerramentas() : aviso();
    if (e.code === 'KeyR' && S.ativo) abrirRadio();
    if (e.code === 'KeyK' && S.ativo) abrirChecklist();
  });
  const bt = document.createElement('button'); bt.type = 'button'; bt.textContent = 'Iniciar treinamento'; bt.id = 'bTrein';
  bt.onclick = aviso; document.getElementById('acoes')?.prepend(bt);

  window.__trein = {
    _mon: { legenda, personagem, animar, menu, dialogo, relatorio, rig, camera, estado: S, ocorrencia: () => (typeof A !== 'undefined' ? A : null),
      ...(typeof sacar === 'function' ? { sacar } : {}), ...(typeof portas === 'object' ? { portas } : {}),
      ...(typeof carregarPapeis === 'function' ? { carregarPapeis } : {}), ...(typeof iniciarCrise === 'function' ? { iniciarCrise } : {}) },   // so para o monitor.js (monitoramento do instrutor)
    clique: ray => usar(ray),
    apontar, painelAberto: () => paineis.some(p => p.mesh.visible),
    gatilho: (ray, c) => usar(ray, c), roleta: roletaQuest,
    menu: () => {
      if (S.ativo) return abrirFerramentas();
      const ag = npcs.agressor;
      if (ag && ag.visible && camera.getWorldPosition(V).distanceTo(ag.position) < 7) return modoHistoria();
      aviso();
    },
    quadro, estado: S, relatorio,
    // acesso para testes automatizados e para o instrutor
    _t: { comecar, radio, conversarVitima, conversarAgressor, algemar, conversarVizinho, interagirPorta, foto, reconhecer, fita, tocar, encerrar,
      botoes: () => (dialogo.mesh.visible ? dialogo : menu).botoes, npcs, taser: () => taserItem, escolherEquipamento, fecharPaineis, vest: CEN.vestigios, descobrirAgressor, abordagemClique, objetivos, facaQuintal }
  };
  return window.__trein;
}
