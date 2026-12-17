(function () {
  const $ = id => document.getElementById(id);
  const { rpc, bicho } = window.QMT;
  FX.lights();

  const KEY = 'qmt_admin_token';
  let token = null;
  try { token = sessionStorage.getItem(KEY); } catch (e) { }
  const salva = t => { token = t; try { t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY); } catch (e) { } };

  function tela(id) {
    ['g-new', 'g-in', 'panel', 'loading'].forEach(x => $(x).classList.toggle('hide', x !== id));
    $('sair').classList.toggle('hide', id !== 'panel');
    const f = $(id).querySelector('input'); if (f) setTimeout(() => f.focus(), 50);
  }

  async function inicio() {
    tela('loading');
    if (token) { if (await carrega()) return; }
    try {
      const e = await rpc('qmt_estado');
      tela(e.pin ? 'g-in' : 'g-new');
    } catch (err) { $('loading').textContent = err.message; }
  }

  function erroSessao(err) {
    if (err.code === 'SESSAO_EXPIRADA') { salva(null); tela('g-in'); $('e-in').textContent = err.message; return true; }
    return false;
  }

  // ---------- criar PIN / entrar ----------
  $('g-new').addEventListener('submit', async e => {
    e.preventDefault();
    const a = $('pin1').value, b = $('pin2').value;
    if (a.length < 6) { $('e-new').textContent = 'O PIN precisa de pelo menos 6 caracteres.'; return; }
    if (a !== b) { $('e-new').textContent = 'Os dois PINs não batem.'; return; }
    const btn = e.target.querySelector('button'); btn.disabled = true;
    try {
      const r = await rpc('qmt_admin_criar_pin', { p_pin: a });
      $('pin1').value = $('pin2').value = '';
      salva(r.token); FX.toast('PIN criado!'); carrega();
    } catch (err) {
      $('e-new').textContent = err.message;
      if (err.code === 'PIN_JA_EXISTE') setTimeout(() => tela('g-in'), 1200);
    } finally { btn.disabled = false; }
  });

  $('g-in').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button'); btn.disabled = true; $('e-in').textContent = '';
    try {
      const r = await rpc('qmt_admin_entrar', { p_pin: $('pin').value });
      $('pin').value = ''; salva(r.token); carrega();
    } catch (err) { $('e-in').textContent = err.message; if (err.code === 'SEM_PIN') tela('g-new'); }
    finally { btn.disabled = false; }
  });

  $('sair').onclick = async () => {
    try { await rpc('qmt_admin_sair', { p_token: token }); } catch (e) { }
    salva(null); tela('g-in');
  };

  // ---------- painel ----------
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const ROTULO = { aguardando: 'Aguardando fichas', pronto: 'Pronto para sortear', sorteado: 'Sorteado' };
  let estado = null;

  async function carrega() {
    try {
      const d = await rpc('qmt_admin_painel', { p_token: token });
      render(d); tela('panel'); return true;
    } catch (err) {
      if (!erroSessao(err)) FX.toast(err.message);
      return false;
    }
  }

  function render(d) {
    estado = d.estado;
    const pill = $('pill'); pill.className = 'pill ' + d.estado; pill.textContent = ROTULO[d.estado];
    FX.countTo($('tot'), d.total); $('lim').textContent = d.limite;
    $('bar').style.width = (100 * d.total / d.limite) + '%';

    const s = $('sortear');
    s.disabled = d.estado !== 'pronto';
    s.textContent = d.estado === 'sorteado' ? 'Sorteio feito' : 'Sortear os 6 pares';
    $('draw-hint').textContent = d.estado === 'sorteado' ? 'Fichas trancadas. Cada um já pode ver o par com o código.'
      : d.estado === 'pronto' ? 'Tudo pronto. Um clique e os pares saem.'
      : `Faltam ${d.limite - d.total} fichas. O botão libera com exatamente ${d.limite}.`;

    // pares
    const pb = $('pares'); pb.innerHTML = '';
    $('pares-box').classList.toggle('hide', !d.pares.length);
    d.pares.forEach(p => {
      const row = el('div', 'pr');
      const a = el('div', 'q'), b = el('div', 'r');
      const qa = bicho(p.pergunta_animal), ra = bicho(p.resposta_animal);
      a.append(el('div', 'lbl', `Par ${p.num} · PERGUNTA`), el('div', 'who', `${p.pergunta_nome}`), el('div', null, `${qa.emoji} ${qa.nome}${p.pergunta_genero ? ' · ' + (p.pergunta_genero === 'F' ? 'Fem.' : 'Masc.') : ''}`), el('div', 'fr', `“${p.pergunta_frase}”`));
      b.append(el('div', 'lbl', 'RESPOSTA'), el('div', 'who', `${p.resposta_nome}`), el('div', null, `${ra.emoji} ${ra.nome}${p.resposta_genero ? ' · ' + (p.resposta_genero === 'F' ? 'Fem.' : 'Masc.') : ''}`), el('div', 'fr', `“${p.resposta_frase}”`));
      row.append(a, b); pb.append(row);
    });

    // fichas
    const fl = $('fichas'); fl.innerHTML = '';
    if (!d.fichas.length) fl.append(el('div', 'empty', 'Nenhuma ficha ainda. Manda o link no grupo da família!'));
    d.fichas.forEach(f => {
      const a = bicho(f.animal), it = el('div', 'item');
      const mid = el('div');
      const dt = new Date(f.criado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
      const ol = el('ol'); f.presentes.forEach(p => ol.append(el('li', null, p)));
      const cod = el('button', 'link', 'Mostrar código');
      cod.style.padding = '6px 0';
      cod.onclick = () => { cod.replaceWith(el('span', 'cod', f.codigo)); };
      const sx = f.genero === 'F' ? 'Feminino' : f.genero === 'M' ? 'Masculino' : 'Sexo não informado';
      mid.append(el('div', 'nm', f.nome), el('div', 'meta', `${a.nome} · ${sx} · ${dt}`), ol, cod);
      const del = el('button', 'btn warn small', 'Excluir');
      del.disabled = d.estado === 'sorteado';
      del.setAttribute('aria-label', 'Excluir ficha de ' + f.nome);
      del.onclick = async () => {
        const ok = await FX.ask({ titulo: 'Excluir ficha?', texto: `A ficha de ${f.nome} (${a.nome}) vai sumir. A pessoa vai precisar preencher de novo.`, ok: 'Excluir', tipo: 'r' });
        if (!ok) return;
        try { await rpc('qmt_admin_excluir', { p_token: token, p_id: f.id }); FX.toast('Ficha excluída'); carrega(); }
        catch (err) { if (!erroSessao(err)) FX.toast(err.message); }
      };
      it.append(el('div', 'em', a.emoji), mid, del); fl.append(it);
    });
  }

  let sorteando = false;
  $('sortear').onclick = async () => {
    if (sorteando || estado !== 'pronto') return;
    const ok = await FX.ask({ titulo: 'Sortear agora?', texto: 'Os 6 pares vão ser sorteados e as fichas ficam trancadas.', ok: 'Sortear!' });
    if (!ok) return;
    sorteando = true; const s = $('sortear'); s.disabled = true; s.textContent = 'Sorteando…';
    try { await rpc('qmt_admin_sortear', { p_token: token }); FX.confetti(); await carrega(); }
    catch (err) { if (!erroSessao(err)) FX.toast(err.message); carrega(); }
    finally { sorteando = false; }
  };

  $('reset').onclick = async () => {
    const w = await FX.ask({ titulo: 'Resetar o sorteio?', texto: 'Os pares somem e as fichas voltam a ficar abertas. Quem já viu o par vai ter visto à toa.', ok: 'Resetar', tipo: 'r', digitar: 'RESETAR' });
    if (!w) return;
    try { await rpc('qmt_admin_resetar_sorteio', { p_token: token, p_confirma: w }); FX.toast('Sorteio resetado'); carrega(); }
    catch (err) { if (!erroSessao(err)) FX.toast(err.message); }
  };

  $('wipe').onclick = async () => {
    const w = await FX.ask({ titulo: 'Apagar TODAS as fichas?', texto: 'Não tem volta. Todo mundo vai ter que preencher de novo.', ok: 'Apagar tudo', tipo: 'r', digitar: 'APAGAR TUDO' });
    if (!w) return;
    try { await rpc('qmt_admin_apagar_tudo', { p_token: token, p_confirma: w }); FX.toast('Tudo apagado'); carrega(); }
    catch (err) { if (!erroSessao(err)) FX.toast(err.message); }
  };

  setInterval(() => { if (!$('panel').classList.contains('hide') && !document.querySelector('.modal')) carrega(); }, 30000);
  inicio();
})();
