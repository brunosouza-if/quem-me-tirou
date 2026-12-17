-- =====================================================================
--  Operação: Quem Me Tirou?  —  banco de dados (Supabase / Postgres)
--  Rode este arquivo inteiro no SQL Editor do Supabase (uma vez).
--  Pode rodar de novo: ele apaga e recria tudo (zera o jogo).
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

drop schema if exists qmt cascade;          -- dados internos (nunca expostos)
create schema qmt;
revoke all on schema qmt from public;

-- ---------------------------------------------------------------------
-- Tabelas (ficam no schema qmt, que a API pública nem enxerga)
-- ---------------------------------------------------------------------
create table qmt.config (
  id           int primary key default 1 check (id = 1),
  pin_hash     text,
  estado       text not null default 'aberto' check (estado in ('aberto','sorteado')),
  sorteado_em  timestamptz
);
insert into qmt.config (id) values (1);

create table qmt.fichas (
  id         uuid primary key default gen_random_uuid(),
  nome       text not null,
  nome_norm  text not null unique,
  animal     text not null unique,
  codigo     text not null unique,
  presentes  text[] not null check (array_length(presentes, 1) = 4),
  genero     text check (genero in ('M','F')),   -- M = masculino, F = feminino
  criado_em  timestamptz not null default now(),
  papel      text check (papel in ('pergunta','resposta')),
  frase_num  int  check (frase_num between 1 and 6),
  par_id     uuid references qmt.fichas(id) on delete set null
);

create table qmt.sessoes (
  token_hash text primary key,
  expira_em  timestamptz not null
);

create table qmt.tentativas (
  chave text not null,
  em    timestamptz not null default now()
);
create index on qmt.tentativas (chave, em);

-- RLS ligado e sem política nenhuma = ninguém lê/escreve direto.
alter table qmt.config     enable row level security;
alter table qmt.fichas     enable row level security;
alter table qmt.sessoes    enable row level security;
alter table qmt.tentativas enable row level security;
revoke all on all tables in schema qmt from public;
do $$ begin
  execute 'revoke all on all tables in schema qmt from anon, authenticated';
  execute 'revoke all on schema qmt from anon, authenticated';
exception when undefined_object then null; end $$;

-- ---------------------------------------------------------------------
-- Constantes do jogo
-- ---------------------------------------------------------------------
create or replace function qmt.frases() returns table (num int, pergunta text, resposta text)
language sql immutable as $$
  values
    (1, 'Eu sou o Brasil sem imposto',          'Cheguei, eu sou o Lula!'),
    (2, 'Eu sou o calma aí',                    'Eu sou o calabreso!'),
    (3, 'Eu sou a pizza sem recheio',           'Eu sou o recheio dessa pizza'),
    (4, 'Eu sou o pavê esperando a pergunta',   'É pra ver ou pra comer?'),
    (5, 'Eu sou o Natal sem peru',              'Eu sou o peru desse Natal!'),
    (6, 'Eu sou o churrasco sem cerveja',       'Eu sou a cerveja desse churrasco!')
$$;

create function qmt.animais() returns table (nome text, reserva boolean)
language sql immutable as $$
  select a, false from unnest(array['Leão','Tigre','Panda','Macaco','Jacaré','Tubarão',
                                    'Águia','Lobo','Raposa','Coruja','Elefante','Girafa']) a
  union all
  select a, true  from unnest(array['Capivara','Tucano','Pinguim','Polvo']) a
$$;

create function qmt.limite() returns int language sql immutable as $$ select 12 $$;

-- ---------------------------------------------------------------------
-- Utilitários internos
-- ---------------------------------------------------------------------
create function qmt.normaliza(t text) returns text language sql immutable as $$
  select regexp_replace(
           translate(lower(trim(t)),
             'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'),
           '\s+', ' ', 'g')
$$;

create function qmt.ip() returns text language plpgsql stable as $$
declare h json;
begin
  h := nullif(current_setting('request.headers', true), '')::json;
  return coalesce(
    nullif(h->>'cf-connecting-ip', ''),
    nullif(split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1), ''),
    nullif(h->>'x-real-ip', ''),
    'sem-ip');
exception when others then return 'sem-ip';
end $$;

-- Rate limit simples: no máximo p_max chamadas por janela, por IP e ação.
create function qmt.freio(p_acao text, p_max int, p_janela interval) returns void
language plpgsql as $$
declare k text := p_acao || ':' || qmt.ip(); n int;
begin
  delete from qmt.tentativas where em < now() - interval '1 day';
  select count(*) into n from qmt.tentativas where chave = k and em > now() - p_janela;
  if n >= p_max then raise exception 'DEVAGAR'; end if;
  insert into qmt.tentativas (chave) values (k);
end $$;

-- Código privado: 4 caracteres, 32 símbolos sem letras confusas (~1 milhão de combinações;
-- com o freio de 20 consultas a cada 10 min por IP, chutar não funciona)
create or replace function qmt.novo_codigo() returns text language plpgsql volatile as $$
declare abc text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea; s text := ''; i int;
begin
  b := extensions.gen_random_bytes(4);
  for i in 0..3 loop
    s := s || substr(abc, (get_byte(b, i) % 32) + 1, 1);
  end loop;
  return s;
end $$;

create or replace function qmt.limpa_codigo(c text) returns text language sql immutable as $$
  select regexp_replace(upper(coalesce(c,'')), '[^A-Z0-9]', '', 'g')
$$;

create function qmt.hash_token(t text) returns text language sql immutable as $$
  select encode(extensions.digest(t, 'sha256'), 'hex')
$$;

create or replace function qmt.nova_sessao() returns text language plpgsql volatile as $$
declare t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from qmt.sessoes where expira_em < now();
  insert into qmt.sessoes values (qmt.hash_token(t), now() + interval '48 hours');
  return t;
end $$;

create function qmt.exige_admin(p_token text) returns void language plpgsql as $$
begin
  if p_token is null or not exists (
       select 1 from qmt.sessoes
       where token_hash = qmt.hash_token(p_token) and expira_em > now()) then
    raise exception 'SESSAO_EXPIRADA';
  end if;
end $$;

create function qmt.total() returns int language sql stable as $$
  select count(*)::int from qmt.fichas
$$;

-- =====================================================================
--  API PÚBLICA  (schema public → chamada via /rest/v1/rpc/<nome>)
--  Todas são SECURITY DEFINER: rodam com permissão do dono, mas só
--  devolvem o que cada tela precisa. As tabelas continuam fechadas.
-- =====================================================================
drop function if exists public.qmt_estado();
drop function if exists public.qmt_cadastrar(text, text[]);
drop function if exists public.qmt_cadastrar(text, text[], text);
drop function if exists public.qmt_consultar(text);
drop function if exists public.qmt_admin_criar_pin(text);
drop function if exists public.qmt_admin_entrar(text);
drop function if exists public.qmt_admin_sair(text);
drop function if exists public.qmt_admin_painel(text);
drop function if exists public.qmt_admin_excluir(text, uuid);
drop function if exists public.qmt_admin_sortear(text);
drop function if exists public.qmt_admin_resetar_sorteio(text, text);
drop function if exists public.qmt_admin_apagar_tudo(text, text);

-- Contador público: só números, nenhum nome.
create function public.qmt_estado() returns json
language sql security definer set search_path = '' stable as $$
  select json_build_object(
    'total',  qmt.total(),
    'limite', qmt.limite(),
    'estado', c.estado,
    'pin',    c.pin_hash is not null)
  from qmt.config c where c.id = 1
$$;

-- Lacrar a ficha.
create function public.qmt_cadastrar(p_nome text, p_presentes text[], p_genero text default null) returns json
language plpgsql security definer set search_path = '' as $$
declare
  c        qmt.config;
  v_nome   text := regexp_replace(trim(coalesce(p_nome,'')), '\s+', ' ', 'g');
  v_pres   text[];
  v_animal text;
  v_codigo text;
  p        text;
begin
  perform qmt.freio('cadastro', 6, interval '10 minutes');

  select * into c from qmt.config where id = 1 for update;   -- fila única
  if c.estado <> 'aberto' then raise exception 'JA_SORTEADO'; end if;
  if qmt.total() >= qmt.limite() then raise exception 'LOTADO'; end if;

  if char_length(v_nome) < 2 or char_length(v_nome) > 30 then
    raise exception 'NOME_INVALIDO';
  end if;
  if exists (select 1 from qmt.fichas where nome_norm = qmt.normaliza(v_nome)) then
    raise exception 'NOME_REPETIDO';
  end if;

  if p_genero is not null and p_genero not in ('M', 'F') then raise exception 'GENERO_INVALIDO'; end if;  -- o site sempre manda; nulo só aceita pra não travar versão antiga em cache

  if p_presentes is null or coalesce(array_length(p_presentes, 1), 0) <> 4 then
    raise exception 'PRESENTES_INVALIDOS';
  end if;
  v_pres := array[]::text[];
  foreach p in array p_presentes loop
    p := regexp_replace(trim(coalesce(p,'')), '\s+', ' ', 'g');
    if char_length(p) < 3 or char_length(p) > 120 then
      raise exception 'PRESENTES_INVALIDOS';
    end if;
    v_pres := v_pres || p;
  end loop;

  select a.nome into v_animal
  from qmt.animais() a
  where a.nome not in (select animal from qmt.fichas)
  order by a.reserva, extensions.gen_random_bytes(4)
  limit 1;

  loop
    v_codigo := qmt.novo_codigo();
    exit when not exists (select 1 from qmt.fichas where codigo = v_codigo);
  end loop;

  insert into qmt.fichas (nome, nome_norm, animal, codigo, presentes, genero)
  values (v_nome, qmt.normaliza(v_nome), v_animal, v_codigo, v_pres, p_genero);

  return json_build_object('animal', v_animal, 'codigo', v_codigo,
                           'total', qmt.total(), 'limite', qmt.limite());
end $$;

-- "Já preenchi": cada um só vê a própria ficha e os 4 presentes do par (sem saber quem é).
create or replace function public.qmt_consultar(p_codigo text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  c   qmt.config;
  eu  qmt.fichas;
  par qmt.fichas;
  f   record;
begin
  perform qmt.freio('consulta', 20, interval '10 minutes');
  select * into c from qmt.config where id = 1;
  select * into eu from qmt.fichas where codigo = qmt.limpa_codigo(p_codigo);
  -- não usa raise aqui: assim a tentativa errada continua contando no freio
  if eu.id is null then return json_build_object('erro', 'CODIGO_NAO_ACHADO'); end if;

  if c.estado <> 'sorteado' or eu.par_id is null then
    return json_build_object('estado', 'aguardando', 'animal', eu.animal,
                             'nome', eu.nome,
                             'total', qmt.total(), 'limite', qmt.limite());
  end if;

  select * into par from qmt.fichas where id = eu.par_id;
  select * into f from qmt.frases() x where x.num = eu.frase_num;

  return json_build_object(
    'estado',      'sorteado',
    'nome',        eu.nome,
    'animal',      eu.animal,
    'papel',       eu.papel,
    'minha_frase', case when eu.papel = 'pergunta' then f.pergunta else f.resposta end,
    -- de propósito NÃO devolve o animal nem a frase do par: o mistério fica pra revelação
    'par_genero',  par.genero,
    'par_presentes', to_json(par.presentes));
end $$;

-- ---------------------------- ADMIN ----------------------------------
create function public.qmt_admin_criar_pin(p_pin text) returns json
language plpgsql security definer set search_path = '' as $$
declare c qmt.config;
begin
  perform qmt.freio('pin', 10, interval '15 minutes');
  select * into c from qmt.config where id = 1 for update;
  if c.pin_hash is not null then raise exception 'PIN_JA_EXISTE'; end if;
  if char_length(coalesce(p_pin,'')) < 6 or char_length(p_pin) > 64 then
    raise exception 'PIN_CURTO';
  end if;
  update qmt.config set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)) where id = 1;
  return json_build_object('token', qmt.nova_sessao());
end $$;

create function public.qmt_admin_entrar(p_pin text) returns json
language plpgsql security definer set search_path = '' as $$
declare c qmt.config;
begin
  perform qmt.freio('login', 10, interval '15 minutes');
  select * into c from qmt.config where id = 1;
  if c.pin_hash is null then raise exception 'SEM_PIN'; end if;
  if extensions.crypt(coalesce(p_pin,''), c.pin_hash) <> c.pin_hash then
    return json_build_object('erro', 'PIN_ERRADO');   -- sem raise: o erro conta no freio
  end if;
  return json_build_object('token', qmt.nova_sessao());
end $$;

create function public.qmt_admin_sair(p_token text) returns void
language sql security definer set search_path = '' as $$
  delete from qmt.sessoes where token_hash = qmt.hash_token(coalesce(p_token,''))
$$;

create function public.qmt_admin_painel(p_token text) returns json
language plpgsql security definer set search_path = '' as $$
declare c qmt.config; v_total int;
begin
  perform qmt.exige_admin(p_token);
  select * into c from qmt.config where id = 1;
  v_total := qmt.total();
  return json_build_object(
    'estado', case when c.estado = 'sorteado' then 'sorteado'
                   when v_total = qmt.limite() then 'pronto'
                   else 'aguardando' end,
    'total',  v_total,
    'limite', qmt.limite(),
    'sorteado_em', c.sorteado_em,
    'fichas', coalesce((
       select json_agg(json_build_object(
                'id', f.id, 'nome', f.nome, 'animal', f.animal, 'codigo', f.codigo,
                'presentes', f.presentes, 'genero', f.genero, 'criado_em', f.criado_em)
              order by f.criado_em)
       from qmt.fichas f), '[]'::json),
    'pares', coalesce((
       select json_agg(json_build_object(
                'num', fr.num,
                'pergunta_frase', fr.pergunta, 'resposta_frase', fr.resposta,
                'pergunta_nome', p.nome, 'pergunta_animal', p.animal, 'pergunta_genero', p.genero,
                'resposta_nome', r.nome, 'resposta_animal', r.animal, 'resposta_genero', r.genero)
              order by fr.num)
       from qmt.fichas p
       join qmt.fichas r on r.id = p.par_id
       join qmt.frases() fr on fr.num = p.frase_num
       where p.papel = 'pergunta'), '[]'::json));
end $$;

create function public.qmt_admin_excluir(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c qmt.config;
begin
  perform qmt.exige_admin(p_token);
  select * into c from qmt.config where id = 1 for update;
  if c.estado <> 'aberto' then raise exception 'JA_SORTEADO'; end if;
  delete from qmt.fichas where id = p_id;
end $$;

-- O sorteio. Transacional (trava a linha de config) e idempotente:
-- se já foi sorteado, não sorteia de novo — só devolve o que existe.
create function public.qmt_admin_sortear(p_token text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  c      qmt.config;
  ids    uuid[];
  frases int[];
  i      int;
begin
  perform qmt.exige_admin(p_token);
  select * into c from qmt.config where id = 1 for update;
  if c.estado = 'sorteado' then
    return json_build_object('ok', true, 'ja_estava', true);
  end if;
  if qmt.total() <> qmt.limite() then raise exception 'PRECISA_12'; end if;

  -- embaralha as 12 pessoas e as 6 frases (bytes aleatórios criptográficos)
  select array_agg(id order by extensions.gen_random_bytes(8)) into ids from qmt.fichas;
  select array_agg(num order by extensions.gen_random_bytes(8)) into frases from qmt.frases();

  -- pares: (1,2) (3,4) ... ; o 1º de cada par fica com a PERGUNTA
  for i in 0..5 loop
    update qmt.fichas set papel = 'pergunta', frase_num = frases[i+1], par_id = ids[2*i+2]
      where id = ids[2*i+1];
    update qmt.fichas set papel = 'resposta', frase_num = frases[i+1], par_id = ids[2*i+1]
      where id = ids[2*i+2];
  end loop;

  update qmt.config set estado = 'sorteado', sorteado_em = now() where id = 1;
  return json_build_object('ok', true, 'ja_estava', false);
end $$;

create function public.qmt_admin_resetar_sorteio(p_token text, p_confirma text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform qmt.exige_admin(p_token);
  if upper(trim(coalesce(p_confirma,''))) <> 'RESETAR' then raise exception 'CONFIRMACAO'; end if;
  perform 1 from qmt.config where id = 1 for update;
  update qmt.fichas set papel = null, frase_num = null, par_id = null;
  update qmt.config set estado = 'aberto', sorteado_em = null where id = 1;
end $$;

create function public.qmt_admin_apagar_tudo(p_token text, p_confirma text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform qmt.exige_admin(p_token);
  if upper(trim(coalesce(p_confirma,''))) <> 'APAGAR TUDO' then raise exception 'CONFIRMACAO'; end if;
  perform 1 from qmt.config where id = 1 for update;
  delete from qmt.fichas where true;
  update qmt.config set estado = 'aberto', sorteado_em = null where id = 1;
end $$;

-- ---------------------------------------------------------------------
-- Permissões: só as funções qmt_* da API ficam abertas ao público.
-- ---------------------------------------------------------------------
revoke all on all functions in schema qmt from public;
do $$ begin
  execute 'revoke all on all functions in schema qmt from anon, authenticated';
exception when undefined_object then null; end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'qmt_estado()', 'qmt_cadastrar(text, text[], text)', 'qmt_consultar(text)',
    'qmt_admin_criar_pin(text)', 'qmt_admin_entrar(text)', 'qmt_admin_sair(text)',
    'qmt_admin_painel(text)', 'qmt_admin_excluir(text, uuid)', 'qmt_admin_sortear(text)',
    'qmt_admin_resetar_sorteio(text, text)', 'qmt_admin_apagar_tudo(text, text)']
  loop
    execute format('revoke all on function public.%s from public', f);
    begin
      execute format('revoke all on function public.%s from authenticated', f);
      execute format('grant execute on function public.%s to anon', f);
    exception when undefined_object then null; end;
  end loop;
end $$;

notify pgrst, 'reload schema';
