// Efeitos: luzinhas, neve, confete, contador animado, modal e toast.
(function () {
  const calmo = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const FX = {};

  // Luzinhas de Natal piscando no topo
  FX.lights = function () {
    const box = document.createElement('div');
    box.className = 'lights';
    box.setAttribute('aria-hidden', 'true');
    document.body.prepend(box);
    const cores = ['#ff4d4d', '#35d873', '#ffd45c', '#5cc8ff', '#ff8ad8'];
    function draw() {
      const w = innerWidth, gap = 46, n = Math.ceil(w / gap) + 1;
      let path = 'M0 8', bulbs = '';
      for (let i = 0; i < n; i++) {
        const x = i * gap, mx = x + gap / 2;
        path += ` Q${mx} 26 ${x + gap} 8`;
        const c = cores[i % cores.length];
        bulbs += `<g transform="translate(${mx} 17)"><rect x="-3" y="0" width="6" height="5" rx="1" fill="#2c3b33"/>` +
          `<ellipse class="bulb" style="animation-delay:${(i % 3) * 0.8}s" cx="0" cy="13" rx="5.5" ry="9" fill="${c}"/>` +
          `<ellipse cx="-1.8" cy="10" rx="1.4" ry="3" fill="#fff" opacity=".55"/></g>`;
      }
      box.innerHTML = `<svg viewBox="0 0 ${w} 46" preserveAspectRatio="none"><path d="${path}" stroke="#163128" stroke-width="2" fill="none"/>${bulbs}</svg>`;
    }
    draw();
    let t; addEventListener('resize', () => { clearTimeout(t); t = setTimeout(draw, 150); });
  };

  // Neve bem sutil
  FX.snow = function () {
    if (calmo) return;
    const c = document.createElement('canvas'); c.id = 'snow'; c.setAttribute('aria-hidden', 'true');
    document.body.prepend(c);
    const g = c.getContext('2d'); let W, H, flakes = [];
    function size() { W = c.width = innerWidth; H = c.height = innerHeight; }
    size(); addEventListener('resize', size);
    const n = Math.min(60, Math.round(innerWidth / 18));
    for (let i = 0; i < n; i++) flakes.push({ x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 2.2, s: .25 + Math.random() * .6, d: Math.random() * 6 });
    (function tick() {
      g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(244,239,225,.55)';
      for (const f of flakes) {
        f.y += f.s; f.d += .01; f.x += Math.sin(f.d) * .3;
        if (f.y > H + 5) { f.y = -5; f.x = Math.random() * W; }
        g.beginPath(); g.arc(f.x, f.y, f.r, 0, 7); g.fill();
      }
      requestAnimationFrame(tick);
    })();
  };

  // Confete
  FX.confetti = function (cores) {
    if (calmo) return;
    cores = cores || ['#35d873', '#ff4d4d', '#d8b25a', '#f4efe1', '#5cc8ff'];
    const c = document.createElement('canvas');
    c.style.cssText = 'position:fixed;inset:0;z-index:70;pointer-events:none';
    document.body.append(c);
    const g = c.getContext('2d'); const W = c.width = innerWidth, H = c.height = innerHeight;
    const ps = [];
    for (let i = 0; i < 170; i++) {
      const fromLeft = i % 2 === 0;
      ps.push({
        x: fromLeft ? -10 : W + 10, y: H * .65,
        vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 9), vy: -(9 + Math.random() * 12),
        w: 6 + Math.random() * 7, h: 4 + Math.random() * 5, a: Math.random() * 6, va: -.3 + Math.random() * .6,
        c: cores[i % cores.length]
      });
    }
    let frame = 0;
    (function tick() {
      frame++; g.clearRect(0, 0, W, H);
      for (const p of ps) {
        p.vy += .32; p.vx *= .985; p.x += p.vx; p.y += p.vy; p.a += p.va;
        g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.c;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.a))); g.restore();
      }
      if (frame < 260) requestAnimationFrame(tick); else c.remove();
    })();
  };

  // Número contando
  FX.countTo = function (el, to) {
    const from = parseInt(el.textContent, 10) || 0;
    if (calmo || from === to) { el.textContent = to; return; }
    const t0 = performance.now(), dur = 700;
    (function step(t) {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  };

  // Modal de confirmação (substitui confirm())
  // opts: {titulo, texto, ok, cancelar, tipo:'r'|'main', digitar:'PALAVRA'}
  FX.ask = function (opts) {
    return new Promise(resolve => {
      const m = document.createElement('div'); m.className = 'modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
      const box = document.createElement('div'); box.className = 'box';
      const h = document.createElement('h3'); h.textContent = opts.titulo;
      const p = document.createElement('p'); p.textContent = opts.texto || '';
      box.append(h, p);
      let inp = null;
      if (opts.digitar) {
        const l = document.createElement('label'); l.style.marginTop = '14px';
        l.textContent = `Pra confirmar, digita ${opts.digitar}`;
        inp = document.createElement('input'); inp.className = 'in'; inp.autocomplete = 'off'; inp.id = 'ask-in';
        l.htmlFor = 'ask-in'; box.append(l, inp);
      }
      const row = document.createElement('div'); row.className = 'row';
      const no = document.createElement('button'); no.className = 'btn ghost'; no.textContent = opts.cancelar || 'Cancelar';
      const yes = document.createElement('button'); yes.className = 'btn ' + (opts.tipo || 'main'); yes.textContent = opts.ok || 'Confirmar';
      row.append(no, yes); box.append(row); m.append(box); document.body.append(m);
      if (inp) {
        yes.disabled = true;
        inp.addEventListener('input', () => { yes.disabled = inp.value.trim().toUpperCase() !== opts.digitar; });
        inp.focus();
      } else yes.focus();
      const close = v => { m.remove(); resolve(v ? (inp ? inp.value.trim() : true) : false); };
      no.onclick = () => close(false);
      yes.onclick = () => close(true);
      m.addEventListener('keydown', e => { if (e.key === 'Escape') close(false); });
      m.addEventListener('click', e => { if (e.target === m) close(false); });
    });
  };

  FX.toast = function (txt) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = txt; t.setAttribute('role', 'status');
    document.body.append(t); setTimeout(() => t.remove(), 2200);
  };

  FX.copy = async function (txt) {
    try { await navigator.clipboard.writeText(txt); FX.toast('Código copiado!'); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = txt; document.body.append(ta); ta.select();
      try { document.execCommand('copy'); FX.toast('Código copiado!'); } catch (_) { FX.toast('Não deu pra copiar. Anota aí!'); }
      ta.remove();
    }
  };

  window.FX = FX;
})();
