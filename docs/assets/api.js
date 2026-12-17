// Conversa com o banco (Supabase). Só chama as funções públicas qmt_*.
(function () {
  const CFG = window.QMT_CONFIG || {};

  const MSG = {
    REDE: 'Sem conexão. Confere a internet e tenta de novo.',
    DEVAGAR: 'Calma, apressadinho! Espera uns minutinhos e tenta de novo.',
    JA_SORTEADO: 'O sorteio já rolou. As fichas estão trancadas.',
    LOTADO: 'As 12 fichas já foram lacradas. Fala com quem organizou.',
    NOME_INVALIDO: 'Coloca um nome ou apelido (de 2 a 30 letras).',
    NOME_REPETIDO: 'Já tem alguém com esse nome. Usa um apelido diferente.',
    GENERO_INVALIDO: 'Marca se você é masculino ou feminino.',
    PRESENTES_INVALIDOS: 'Preenche os 4 presentes (cada um com pelo menos 3 letras).',
    CODIGO_NAO_ACHADO: 'Não achei esse código. Confere as letras e tenta de novo.',
    PIN_CURTO: 'O PIN precisa ter pelo menos 6 caracteres.',
    PIN_JA_EXISTE: 'O PIN já foi criado. Entra com ele.',
    PIN_ERRADO: 'PIN errado.',
    SEM_PIN: 'Ainda não tem PIN. Cria um primeiro.',
    SESSAO_EXPIRADA: 'Sua sessão expirou. Entra de novo com o PIN.',
    PRECISA_12: 'O sorteio só roda com exatamente 12 fichas.',
    CONFIRMACAO: 'A palavra de confirmação não bateu.',
    CONFIG: 'O site ainda não foi ligado ao banco (config.js).',
    ERRO: 'Deu ruim aqui. Tenta de novo em instantes.'
  };

  class QErr extends Error {
    constructor(code) { super(MSG[code] || MSG.ERRO); this.code = MSG[code] ? code : 'ERRO'; }
  }

  async function rpc(fn, args) {
    if (!CFG.url || !CFG.key || CFG.url.includes('COLE_AQUI')) throw new QErr('CONFIG');
    const h = { 'Content-Type': 'application/json', apikey: CFG.key };
    if (CFG.key.startsWith('eyJ')) h.Authorization = 'Bearer ' + CFG.key;   // chave anon antiga (JWT)
    let r;
    try {
      r = await fetch(CFG.url.replace(/\/$/, '') + '/rpc/' + fn, { method: 'POST', headers: h, body: JSON.stringify(args || {}) });
    } catch (e) { throw new QErr('REDE'); }
    const t = await r.text(); let j = null;
    try { j = t ? JSON.parse(t) : null; } catch (e) { }
    if (!r.ok) throw new QErr(j && j.message);
    if (j && j.erro) throw new QErr(j.erro);
    return j;
  }

  const ANIMAIS = {
    'Leão': ['🦁', 'o'], 'Tigre': ['🐯', 'o'], 'Panda': ['🐼', 'o'], 'Macaco': ['🐵', 'o'],
    'Jacaré': ['🐊', 'o'], 'Tubarão': ['🦈', 'o'], 'Águia': ['🦅', 'a'], 'Lobo': ['🐺', 'o'],
    'Raposa': ['🦊', 'a'], 'Coruja': ['🦉', 'a'], 'Elefante': ['🐘', 'o'], 'Girafa': ['🦒', 'a'],
    'Capivara': ['🦫', 'a'], 'Tucano': ['🦜', 'o'], 'Pinguim': ['🐧', 'o'], 'Polvo': ['🐙', 'o']
  };
  const bicho = n => ({ nome: n, emoji: (ANIMAIS[n] || ['🎁'])[0], art: (ANIMAIS[n] || ['', 'o'])[1] });

  window.QMT = { rpc, QErr, bicho };
})();
