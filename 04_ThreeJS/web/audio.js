/*
  A Casa em Silencio - sons do visualizador.
  Le audio/manifest.json (gerado pelo pipeline a partir de 06_Audio/brutos) e toca so o que existir.
  - ambientes: tocam em loop, com volume diferente dentro e fora da casa
  - posicionais: saem de um ponto da cena (geladeira, TV, viatura), ficam mais altos quanto mais perto
  - eventos: tocados pelo treinamento (porta, camera, fita, algemas, radio, passos)
  O navegador so libera som depois de um clique/tecla/entrada no VR; o modulo espera isso.
*/
import * as THREE from 'three';

// posicoes em coordenadas da cena web (Y para cima)
const DEF = {
  amb_rua_noite:       { tipo: 'ambiente', fora: .55, dentro: .18 },
  amb_casa_interior:   { tipo: 'ambiente', fora: 0, dentro: .35 },
  geladeira_zumbido:   { tipo: 'posicional', pos: [5.45, 1.0, 2.4], vol: .9, ref: .7, rolloff: 1.6 },
  tv_abafada:          { tipo: 'posicional', pos: [-5.6, .9, -1.1], vol: .7, ref: 1.2, rolloff: 1.3 },
  motor_viatura:       { tipo: 'posicional', pos: [3.4, .5, 18.05], vol: .6, ref: 2, rolloff: 1.2 },
  choro_crianca_baixo: { tipo: 'posicional', pos: [-6.4, 1.0, 2.05], vol: .5, ref: .8, rolloff: 1.6, soTreino: true },
  cachorro_longe:      { tipo: 'esporadico', area: [[-45, -25], [-45, 45]], vol: .45, intervalo: [25, 60] },
  sirene_longe:        { tipo: 'evento', vol: .4 },
  radio_chiado:        { tipo: 'evento', vol: .5 },
  radio_bip:           { tipo: 'evento', vol: .6 },
  batida_porta:        { tipo: 'evento', vol: .9 },
  passos_piso:         { tipo: 'evento', vol: .4 },
  caco_vidro:          { tipo: 'evento', vol: .6 },
  obturador:           { tipo: 'evento', vol: .7 },
  fita_zebrada:        { tipo: 'evento', vol: .6 },
  algemas:             { tipo: 'evento', vol: .7 },
  tiro_pistola:        { tipo: 'evento', vol: 1 },        // mesmas gravacoes e volumes da favela e do cassino
  recarregar_pistola:  { tipo: 'evento', vol: .8 }
};

export async function iniciarAudio({ scene, camera, renderer }) {
  let manifest = [];
  try { manifest = await fetch('audio/manifest.json').then(r => r.ok ? r.json() : []); } catch (e) { }
  const arquivos = Object.fromEntries(manifest.map(f => [f.replace(/\.(mp3|ogg|wav)$/i, ''), 'audio/' + f]));
  window.__somArquivos = arquivos;                        // o treinamento consulta: se o arquivo existe, nao usa o som sintetizado
  const listener = new THREE.AudioListener(); camera.add(listener);
  const loader = new THREE.AudioLoader(), buffers = {}, ganho = {}, ambientes = [], posicionais = [];
  const V = new THREE.Vector3();
  let ligado = false, mudo = false, gesto = false, pronto = false;

  // botao visivel enquanto o navegador nao liberar o audio (regra dos navegadores: precisa de um clique)
  const bt = document.createElement('button'); bt.type = 'button'; bt.textContent = 'Ativar som';
  Object.assign(bt.style, { position: 'fixed', left: '16px', bottom: 'calc(16px + env(safe-area-inset-bottom, 0px))', zIndex: 7,
    background: 'rgba(12,15,24,.9)', color: '#efe9df', border: '1px solid #f0a340', borderRadius: '4px', padding: '10px 14px',
    font: '600 13px "Segoe UI", system-ui, sans-serif', cursor: 'pointer' });
  document.body.appendChild(bt);

  // libera o audio no primeiro gesto, mesmo que os arquivos ainda estejam carregando
  function desbloquear() {
    gesto = true;
    listener.context.resume?.().catch(() => { });
    if (pronto) ligar();
  }
  // no Quest o feixe do controle conta como toque: o navegador so libera o audio no SOLTAR (pointerup/touchend/click),
  // por isso escuta todos; o clique em "Entrar no VR" tambem libera
  for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'click', 'keydown'])
    addEventListener(ev, desbloquear, { passive: true, capture: true });
  renderer.xr.addEventListener('sessionstart', desbloquear);
  bt.onclick = desbloquear;
  if (navigator.userActivation?.hasBeenActive) desbloquear();     // ja houve clique antes deste modulo carregar

  // Como na favela: os sons de evento (tiro, recarga, porta, radio) sao pequenos e carregam primeiro; o ambiente e os sons
  // da cena, que sao grandes, entram quando chegam. Antes tudo esperava o maior arquivo e, ate la, o tiro saia sintetizado.
  const carregar = lista => Promise.all(lista.map(([n, url]) =>
    loader.loadAsync(url).then(b => { buffers[n] = b; ganho[n] = normalizar(b); }).catch(() => console.warn('som nao carregou:', url))));
  const daCena = Object.entries(arquivos).filter(([n]) => DEF[n]);
  await carregar(daCena.filter(([n]) => DEF[n].tipo === 'evento'));
  pronto = true;
  if (gesto) ligar();
  for (const x of daCena.filter(([n]) => DEF[n].tipo !== 'evento')) carregar([x]).then(() => { if (ligado) iniciar(x[0]); });
  carregar(Object.entries(arquivos).filter(([n]) => !DEF[n] && n.startsWith('fala_')));

  // normaliza cada arquivo para ~-20 dB RMS sem passar de 0,95 de pico (arquivos baixos ficam audiveis)
  function normalizar(b) {
    const d = b.getChannelData(0); let pico = 1e-4, s = 0, n = 0;
    for (let i = 0; i < d.length; i += 8) { const v = Math.abs(d[i]); if (v > pico) pico = v; s += v * v; n++; }
    const rms = Math.sqrt(s / n) || 1e-4;
    return Math.min(.95 / pico, Math.pow(10, (-20 - 20 * Math.log10(rms)) / 20), 12);
  }
  const vol = (n, v) => v * (ganho[n] || 1);

  function ligar() {
    if (ligado || !pronto) return; ligado = true;
    listener.context.resume?.().catch(() => { });
    bt.remove();
    for (const n of Object.keys(buffers)) iniciar(n);
  }
  // poe para tocar um som da cena (ambiente, posicional, esporadico) assim que ele chega; falas e eventos so tocam quando chamados
  const iniciados = new Set();
  function iniciar(n) {
    const d = DEF[n], b = buffers[n];
    if (!d || !b || iniciados.has(n)) return;
    if (d.tipo === 'ambiente') {
      const a = new THREE.Audio(listener); a.setBuffer(b); a.setLoop(true); a.setVolume(0); a.play();
      ambientes.push({ a, d, n });
    } else if (d.tipo === 'posicional' && !d.soTreino) posicional(n, d);
    else if (d.tipo === 'esporadico') agendarEsporadico(n, d);
    else return;
    iniciados.add(n);
  }
  function posicional(n, d) {
    const a = new THREE.PositionalAudio(listener); a.setBuffer(buffers[n]); a.setLoop(true);
    a.setRefDistance(d.ref); a.setRolloffFactor(d.rolloff); a.setDistanceModel('exponential'); a.setVolume(mudo ? 0 : vol(n, d.vol));
    const o = new THREE.Object3D(); o.position.fromArray(d.pos); o.add(a); scene.add(o); a.play();
    posicionais.push({ n, a, o, d });
    return a;
  }
  function agendarEsporadico(n, d) {
    {
      const tocar = () => {
        if (!mudo) {
          const a = new THREE.PositionalAudio(listener); a.setBuffer(buffers[n]); a.setRefDistance(8); a.setVolume(vol(n, d.vol));
          const o = new THREE.Object3D();
          o.position.set(THREE.MathUtils.randFloat(...d.area[0]), 1, THREE.MathUtils.randFloat(...d.area[1]));
          o.add(a); scene.add(o); a.play(); a.onEnded = () => { a.isPlaying = false; scene.remove(o); };
        }
        setTimeout(tocar, THREE.MathUtils.randFloat(...d.intervalo) * 1000);
      };
      setTimeout(tocar, THREE.MathUtils.randFloat(5, 15) * 1000);
    }
  }

  // volume dos ambientes conforme dentro/fora da casa (transicao suave)
  let dentro = 0;
  function quadro(dt) {
    if (!ligado) return;
    camera.getWorldPosition(V);
    const alvo = (V.x > -6 && V.x < 6 && V.z > -4 && V.z < 4) ? 1 : 0;
    dentro += (alvo - dentro) * Math.min(1, dt * 1.5);
    for (const { a, d, n } of ambientes) a.setVolume(mudo ? 0 : vol(n, d.fora * (1 - dentro) + d.dentro * dentro));
  }

  const api = {
    tem: n => !!buffers[n],
    duracao: n => buffers[n]?.duration || 0,           // segundos (falas gravadas)
    // eventos do treinamento; retorna false se o arquivo nao existe. Com analisar=true devolve um medidor de volume
    // da fala (0 a 1, antes da atenuacao por distancia) para mexer a boca do personagem
    tocar(n, pos, analisar = false) {
      if (!buffers[n]) return false;
      ligar();
      const d = DEF[n] || { vol: n.startsWith('fala_') ? 1 : .7 };
      if (mudo) return true;
      let a;
      if (pos) {
        a = new THREE.PositionalAudio(listener); a.setBuffer(buffers[n]); a.setRefDistance(1.2); a.setVolume(vol(n, d.vol));
        const o = new THREE.Object3D(); o.position.copy(pos); o.add(a); scene.add(o); a.play();
        a.onEnded = () => { a.isPlaying = false; scene.remove(o); };
      } else {
        a = new THREE.Audio(listener); a.setBuffer(buffers[n]); a.setVolume(vol(n, d.vol)); a.play();
      }
      if (!analisar || !a.source) return true;
      const an = listener.context.createAnalyser(); an.fftSize = 512; a.source.connect(an);
      const buf = new Uint8Array(an.fftSize), g = ganho[n] || 1;
      return () => { an.getByteTimeDomainData(buf); let s = 0; for (const x of buf) { const v = (x - 128) / 128; s += v * v; } return Math.min(1, Math.sqrt(s / buf.length) * g * 4); };
    },
    iniciarTreino() { if (buffers.choro_crianca_baixo && !posicionais.some(p => p.n === 'choro_crianca_baixo')) { ligar(); posicional('choro_crianca_baixo', DEF.choro_crianca_baixo); } },
    pararChoro() { const p = posicionais.find(p => p.n === 'choro_crianca_baixo'); if (p) { p.a.stop(); scene.remove(p.o); posicionais.splice(posicionais.indexOf(p), 1); } },
    mudo(v) { mudo = v; for (const p of posicionais) p.a.setVolume(v ? 0 : vol(p.n, p.d.vol)); },
    desbloquear,
    quadro, carregados: () => Object.keys(buffers),
    estado: () => ({ contexto: listener.context.state, ligado, mudo, dentro: +dentro.toFixed(2), ganho: Object.fromEntries(Object.entries(ganho).map(([k, v]) => [k, +v.toFixed(2)])),
      ambientes: ambientes.map(({ a }) => ({ tocando: a.isPlaying, volume: +a.getVolume().toFixed(2) })),
      posicionais: posicionais.map(({ n, a }) => ({ n, tocando: a.isPlaying })) })
  };
  window.__som = api;
  return api;
}
