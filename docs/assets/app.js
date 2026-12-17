(function () {
  const $ = id => document.getElementById(id);
  const { rpc, bicho } = window.QMT;
  FX.lights(); FX.snow();

  const VIEWS = ['home', 'ficha', 'ok', 'consultar', 'me'];
  let ficha = { nome: '', genero: '', presentes: ['', '', '', ''] };
  let meuCodigo = null, ultimo = null;

  function show(v) {
    VIEWS.forEach(x => $('v-' + x).classList.toggle('hide', x !== v));
    scrollTo(0, 0);
  }

  function route() {
    const h = location.hash.replace('#', '');
    if (h === 'ficha') { show('ficha'); step(1); }
    else if (h === 'consultar') { show('consultar'); setTimeout(() => $('cod').focus(), 50); }
    else if (h === 'lacrada' && ultimo) show('ok');
    else if (h === 'minha' && meuCodigo) show('me');
    else if (h === 'lacrada' || h === 'minha') location.hash = '';
    else { show('home'); carregaContador(); }
  }
  addEventListener('hashchange', route);

  // ---------------- contador público ----------------
  const pips = $('pips');
  pips.innerHTML = Array.from({ length: 12 }, () => '<i class="pip"></i>').join('');
  async function carregaContador() {
    try {
      const e = await rpc('qmt_estado');
      FX.countTo($('c-num'), e.total);
      $('c-lim').textContent = e.limite;
      [...pips.children].forEach((p, i) => { p.classList.toggle('on', i < e.total); p.style.animationDelay = (i * 60) + 'ms'; });
      const fechado = e.estado === 'sorteado' || e.total >= e.limite;
      $('c-txt').textContent = e.estado === 'sorteado' ? 'fichas lacradas. O sorteio já rolou!'
        : e.total >= e.limite ? 'fichas lacradas. Lotou! Agora é com quem organiza.'
        : `fichas lacradas. Faltam ${e.limite - e.total}.`;
      const b = $('go-ficha');
      b.classList.toggle('hide', fechado);
    } catch (err) { $('c-txt').textContent = err.message; }
  }
  setInterval(() => { if (!$('v-home').classList.contains('hide')) carregaContador(); }, 20000);

  // ---------------- ficha em etapas ----------------
  function step(n) {
    [1, 2, 3].forEach(i => {
      $('f-' + i).classList.toggle('hide', i !== n);
      $('s' + i).classList.toggle('on', i <= n);
    });
    $('f-back').dataset.step = n;
    const f = $('f-' + n).querySelector('input');
    if (f) setTimeout(() => f.focus(), 60);
    if (n === 3) {
      $('r-nome').textContent = ficha.nome + (ficha.genero === 'F' ? ' · Feminino' : ' · Masculino');
      const ol = $('r-pres'); ol.innerHTML = '';
      ficha.presentes.forEach(p => { const li = document.createElement('li'); li.textContent = p; ol.append(li); });
    }
  }
  $('f-back').onclick = () => {
    const n = +$('f-back').dataset.step;
    if (n > 1) step(n - 1); else location.hash = '';
  };
  $('f-edit').onclick = () => step(2);
  const limpa = s => s.trim().replace(/\s+/g, ' ');

  $('f-1').addEventListener('submit', e => {
    e.preventDefault();
    const v = limpa($('nome').value);
    $('nome').classList.toggle('bad', v.length < 2);
    if (v.length < 2) { $('e-1').textContent = 'Coloca teu nome ou apelido (pelo menos 2 letras).'; return; }
    const g = document.querySelector('input[name="genero"]:checked');
    document.querySelector('.sex').classList.toggle('bad', !g);
    if (!g) { $('e-1').textContent = 'Marca se você é masculino ou feminino.'; return; }
    $('e-1').textContent = ''; ficha.nome = v; ficha.genero = g.value; step(2);
  });

  document.querySelectorAll('input[name="genero"]').forEach(r => r.addEventListener('change', () => {
    document.querySelector('.sex').classList.remove('bad');
    if ($('e-1').textContent.includes('masculino')) $('e-1').textContent = '';
  }));

  $('f-2').addEventListener('submit', e => {
    e.preventDefault();
    let ok = true;
    ficha.presentes = [1, 2, 3, 4].map(i => {
      const el = $('p' + i), v = limpa(el.value);
      const bad = v.length < 3; el.classList.toggle('bad', bad); if (bad) ok = false;
      return v;
    });
    if (!ok) { $('e-2').textContent = 'Faltou presente aí! São 4, cada um com pelo menos 3 letras.'; return; }
    const low = ficha.presentes.map(p => p.toLowerCase());
    if (new Set(low).size < 4) { $('e-2').textContent = 'Tem presente repetido. Coloca 4 diferentes.'; return; }
    $('e-2').textContent = ''; step(3);
  });

  $('f-3').addEventListener('submit', async e => {
    e.preventDefault();
    const b = $('lacrar'); if (b.disabled) return;
    b.disabled = true; b.textContent = 'Lacrando…'; $('e-3').textContent = '';
    try {
      const r = await rpc('qmt_cadastrar', { p_nome: ficha.nome, p_presentes: ficha.presentes, p_genero: ficha.genero });
      ultimo = r;
      ['nome', 'p1', 'p2', 'p3', 'p4'].forEach(id => $(id).value = '');
      ['g-m', 'g-f'].forEach(id => $(id).checked = false);
      ficha = { nome: '', genero: '', presentes: ['', '', '', ''] };
      sucesso(r);
    } catch (err) {
      $('e-3').textContent = err.message;
      if (err.code === 'NOME_REPETIDO' || err.code === 'NOME_INVALIDO') setTimeout(() => step(1), 1800);
    } finally { b.disabled = false; b.textContent = 'Lacrar minha ficha'; }
  });

  function sucesso(r) {
    const a = bicho(r.animal);
    $('ok-em').textContent = a.emoji;
    $('ok-an').textContent = `${a.art === 'a' ? 'A' : 'O'} ${a.nome}`;
    $('ok-code').textContent = r.codigo;
    const card = $('card'); card.classList.remove('flip');
    history.replaceState(null, '', '#lacrada'); show('ok');
    setTimeout(() => { card.classList.add('flip'); FX.confetti(); }, 650);
  }
  $('ok-copy').onclick = () => ultimo && FX.copy(ultimo.codigo);
  $('card').onclick = () => $('card').classList.toggle('flip');

  // ---------------- consulta pelo código ----------------
  $('cod').addEventListener('input', e => {
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  });
  $('f-cod').addEventListener('submit', async e => {
    e.preventDefault();
    const v = $('cod').value;
    if (v.length !== 4) { $('e-cod').textContent = 'O código tem 4 letras/números, tipo K7ZM.'; $('cod').classList.add('bad'); return; }
    $('cod').classList.remove('bad'); $('e-cod').textContent = '';
    const b = e.target.querySelector('button'); b.disabled = true; b.textContent = 'Procurando…';
    try {
      const r = await rpc('qmt_consultar', { p_codigo: v });
      meuCodigo = v; $('cod').value = '';
      history.pushState(null, '', '#minha'); show('me'); minha(r);
    } catch (err) { $('e-cod').textContent = err.message; }
    finally { b.disabled = false; b.textContent = 'Entrar'; }
  });

  function minha(r) {
    ['me-wait', 'me-sus', 'me-rev'].forEach(id => $(id).classList.add('hide'));
    const a = bicho(r.animal);
    if (r.estado !== 'sorteado') {
      $('me-title').textContent = 'Tua ficha';
      $('w-em').textContent = a.emoji;
      $('w-an').textContent = `Você é ${a.art} ${a.nome}`;
      $('w-txt').textContent = r.total >= r.limite ? `Todo mundo preencheu (${r.total} de ${r.limite})! Agora é esperar o sorteio.` : `Aguardando todo mundo preencher (${r.total} de ${r.limite}).`;
      $('w-bar').style.width = '0';
      $('me-wait').classList.remove('hide');
      requestAnimationFrame(() => setTimeout(() => $('w-bar').style.width = (100 * r.total / r.limite) + '%', 50));
      return;
    }
    $('me-title').textContent = `${a.emoji} ${a.nome}`;
    $('me-sus').classList.remove('hide');
    $('sus-go').onclick = () => {
      $('sus-gift').classList.add('shake'); $('sus-go').disabled = true; $('sus-go').textContent = 'Rufem os tambores…';
      setTimeout(() => {
        $('sus-gift').classList.remove('shake'); $('sus-go').disabled = false; $('sus-go').textContent = 'Revelar meu par';
        $('me-sus').classList.add('hide'); revela(r);
      }, 1800);
    };
  }

  function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }

  function revela(r) {
    const box = $('me-rev'); box.innerHTML = '';
    const q = r.papel === 'pergunta';
    const role = el('div', 'role ' + (q ? 'q' : 'r'));
    role.append(
      el('div', 'tag', q ? 'Você tem a PERGUNTA' : 'Você tem a RESPOSTA'),
      el('div', 'frase', `“${r.minha_frase}”`),
      el('div', 'cue', q ? 'Na revelação, VOCÊ FALA PRIMEIRO.' : 'Na revelação, você NÃO fala primeiro.'),
      el('p', 'say', q ? 'Fala tua frase em voz alta. Quem responder certo é teu par.'
                       : 'Espera quem tem a PERGUNTA falar. Quando ouvir a frase certa, responde. Quem perguntou é teu par.')
    );
    const pair = el('div', 'pair');
    const head = el('div', 'head');
    const hb = el('div'); hb.append(el('p', null, 'Teu par é'), el('h3', null, 'segredo até a revelação'));
    if (r.par_genero) hb.append(el('span', 'sexo', r.par_genero === 'F' ? 'Sexo feminino' : 'Sexo masculino'));
    const dele = r.par_genero === 'F' ? 'dela' : r.par_genero === 'M' ? 'dele' : 'do teu par';
    head.append(el('div', 'em mystery', '?'), hb);
    const ul = el('ul', 'wish');
    (r.par_presentes || []).forEach((g, i) => { const li = el('li'); li.append(el('span', null, i + 1), el('div', null, g)); ul.append(li); });
    pair.append(head, el('p', 'buy', `Mas a lista ${dele} tá aqui. Compra 1 desses 4 presentes (de R$100 a R$200):`), ul);
    box.append(role, pair, el('p', 'shh', 'Não conta pra ninguém!'));
    const back = el('a', 'btn ghost', 'Sair'); back.href = '#'; back.style.marginTop = '18px'; box.append(back);
    box.classList.remove('hide');
    FX.confetti(q ? ['#35d873', '#d8b25a', '#f4efe1'] : ['#ff4d4d', '#d8b25a', '#f4efe1']);
  }

  $('w-refresh').onclick = async () => {
    if (!meuCodigo) return;
    const b = $('w-refresh'); b.disabled = true; b.textContent = 'Atualizando…';
    try { minha(await rpc('qmt_consultar', { p_codigo: meuCodigo })); }
    catch (err) { FX.toast(err.message); }
    finally { b.disabled = false; b.textContent = 'Atualizar'; }
  };

  route();
})();
