-- =====================================================================
-- Aparelhos à venda: estoque e vitrine pública (fase 1)
--
-- Requer as migrações anteriores (usa conta_atual(), operador_pode(), pode_ver_custos(),
-- assinatura_ativa(), fim_periodo_teste() e nome_operador_atual()). Pode ser executada de novo sem
-- perder dados.
--
--   vitrine_anuncios         o aparelho anunciado (modelo, cor, armazenamento, condição, preços)
--   vitrine_unidades         cada unidade física do anúncio (IMEI, bateria, custo, fornecedor, status)
--   vitrine_fotos            fotos do anúncio, na ordem da vitrine (a primeira é a capa)
--   vitrine_links            link fixo da vitrine do cliente e links de 24 h da vitrine do lojista
--   vitrine_transferencias   histórico das transferências de anúncios entre lojas
--
-- Gravar: SÓ pelas funções abaixo, com a permissão nova "tela_aparelhos" (Aparelhos à venda).
-- Ler no sistema: pelas views vitrine_anuncios_lista e vitrine_unidades_lista. O custo vem vazio para
-- quem não tem acesso financeiro (mesma regra das OS e do estoque de peças).
--
-- Vitrine pública (sem login):
--   consultar_vitrine(código, anúncio)   cliente: anúncios visíveis com unidade disponível, valor de cliente.
--                                         Continua no ar mesmo com a assinatura vencida.
--   consultar_vitrine_lojista(código)    lojista: só anúncios liberados para lojista, valor de lojista.
--                                         O link vale 24 h e sai do ar com a assinatura vencida.
-- O IMEI, o custo, o fornecedor e a observação interna nunca saem nas funções públicas.
--
-- Fotos: bucket PÚBLICO "fotos-vitrine" (as fotos das OS continuam no bucket privado "fotos-os").
-- Mesmo esquema de reserva das fotos da OS: o banco reserva o caminho conferindo a permissão e o
-- Storage só aceita o arquivo num caminho reservado.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Permissão nova: "tela_aparelhos" (mesma regra de normalizarPermissoes no app)
--    Gerente recebe por padrão (todas menos Configurações); técnico e atendente, não.
-- ---------------------------------------------------------------------
create or replace function public.permissoes_efetivas(p_cargo text, p_permissoes jsonb)
returns jsonb
language plpgsql
immutable
as $$
declare
  chaves text[] := array['tela_painel', 'tela_nova_os', 'tela_ordens', 'tela_garantias', 'tela_relatorios',
                         'tela_cadastros', 'tela_empresa', 'tela_configuracoes', 'excluir_os', 'tela_aparelhos'];
  todas  jsonb;
  p      jsonb := coalesce(p_permissoes, '{}'::jsonb);
  r      jsonb := '{}'::jsonb;
  item   record;
begin
  select jsonb_object_agg(c, true) into todas from unnest(chaves) c;
  if p_cargo = 'ADMIN' then
    return todas;
  end if;
  if not exists (
       select 1 from jsonb_object_keys(p) k
        where k = any(chaves) or k in ('abrir_os', 'ver_financeiro', 'gerenciar_cadastros', 'gerenciar_configuracoes')) then
    return case p_cargo
      when 'GERENTE'   then todas - 'tela_configuracoes'
      when 'TECNICO'   then jsonb_build_object('tela_painel', true, 'tela_nova_os', true, 'tela_ordens', true, 'tela_garantias', true)
      when 'ATENDENTE' then jsonb_build_object('tela_painel', true, 'tela_nova_os', true, 'tela_ordens', true, 'tela_garantias', true,
                                               'tela_cadastros', true)
      else '{}'::jsonb
    end;
  end if;
  for item in select key, value from jsonb_each(p) loop
    if item.key = any(chaves) then
      r := r || jsonb_build_object(item.key, item.value = 'true'::jsonb);
    elsif item.value = 'true'::jsonb then
      r := r || case item.key
        when 'abrir_os'                then jsonb_build_object('tela_painel', true, 'tela_nova_os', true, 'tela_ordens', true, 'tela_garantias', true)
        when 'ver_financeiro'          then jsonb_build_object('tela_relatorios', true)
        when 'gerenciar_cadastros'     then jsonb_build_object('tela_cadastros', true)
        when 'gerenciar_configuracoes' then jsonb_build_object('tela_configuracoes', true, 'tela_empresa', true)
        else '{}'::jsonb
      end;
    end if;
  end loop;
  return r;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Tabelas
-- ---------------------------------------------------------------------
create table if not exists public.vitrine_anuncios (
  id_anuncio         uuid primary key default gen_random_uuid(),
  user_id            uuid not null default public.conta_atual() references auth.users (id) on delete cascade,
  id_loja            uuid references public.lojas (id_loja) on delete set null,
  marca              text,
  modelo             text not null check (length(btrim(modelo)) between 2 and 120),
  armazenamento      text,
  cor                text,
  condicao           text not null check (condicao in ('LACRADO', 'SEMINOVO')),
  descricao          text,
  acessorios         text,
  observacao_interna text,
  valor_cliente      numeric(12, 2) not null check (valor_cliente > 0),
  venda_lojista      boolean not null default false,
  valor_lojista      numeric(12, 2) check (valor_lojista > 0),
  visivel            boolean not null default true,
  criado_em          timestamptz not null default now(),
  atualizado_em      timestamptz not null default now(),
  constraint vitrine_valor_lojista_informado check (not venda_lojista or valor_lojista is not null)
);
create index if not exists vitrine_anuncios_por_conta on public.vitrine_anuncios (user_id, criado_em desc);

create table if not exists public.vitrine_unidades (
  id_unidade    uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  id_anuncio    uuid not null references public.vitrine_anuncios (id_anuncio) on delete cascade,
  imei          text check (imei ~ '^[A-Z0-9]{5,30}$'),
  bateria       smallint check (bateria between 1 and 100),
  custo         numeric(12, 2) not null default 0 check (custo >= 0),
  id_fornecedor text,
  observacao    text,
  status        text not null default 'DISPONIVEL' check (status in ('DISPONIVEL', 'VENDIDO', 'GARANTIA')),
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists vitrine_unidades_por_anuncio on public.vitrine_unidades (id_anuncio, status);
create index if not exists vitrine_unidades_por_conta on public.vitrine_unidades (user_id);
-- O mesmo IMEI/serial não entra duas vezes no estoque da loja
create unique index if not exists vitrine_unidades_imei_unico on public.vitrine_unidades (user_id, imei) where imei is not null;

create table if not exists public.vitrine_fotos (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  id_anuncio uuid not null references public.vitrine_anuncios (id_anuncio) on delete cascade,
  caminho    text not null unique,
  ordem      integer not null default 0,
  enviada    boolean not null default false, -- só aparece na vitrine depois que o arquivo subiu
  criado_em  timestamptz not null default now()
);
create index if not exists vitrine_fotos_por_anuncio on public.vitrine_fotos (id_anuncio, ordem);

create table if not exists public.vitrine_links (
  token     text primary key,
  user_id   uuid not null references auth.users (id) on delete cascade,
  id_loja   uuid references public.lojas (id_loja) on delete cascade,
  tipo      text not null check (tipo in ('CLIENTE', 'LOJISTA')),
  criado_em timestamptz not null default now(),
  expira_em timestamptz -- vazio no link do cliente (permanente)
);
-- Um link fixo de cliente por loja (ou um só, para a conta sem lojas cadastradas)
create unique index if not exists vitrine_links_cliente_unico
  on public.vitrine_links (user_id, coalesce(id_loja, '00000000-0000-0000-0000-000000000000'::uuid))
  where tipo = 'CLIENTE';
create index if not exists vitrine_links_por_conta on public.vitrine_links (user_id, tipo);

create table if not exists public.vitrine_transferencias (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  id_anuncio   uuid not null references public.vitrine_anuncios (id_anuncio) on delete cascade,
  loja_origem  uuid,
  loja_destino uuid,
  autor        text,
  criado_em    timestamptz not null default now()
);
create index if not exists vitrine_transferencias_por_anuncio on public.vitrine_transferencias (user_id, id_anuncio, criado_em desc);

-- Sem acesso direto: ler pelas views, gravar pelas funções (as fotos a loja lê direto)
alter table public.vitrine_anuncios enable row level security;
alter table public.vitrine_unidades enable row level security;
alter table public.vitrine_fotos enable row level security;
alter table public.vitrine_links enable row level security;
alter table public.vitrine_transferencias enable row level security;
revoke all on public.vitrine_anuncios from anon, authenticated;
revoke all on public.vitrine_unidades from anon, authenticated;
revoke all on public.vitrine_fotos from anon, authenticated;
revoke all on public.vitrine_links from anon, authenticated;
revoke all on public.vitrine_transferencias from anon, authenticated;
grant select on public.vitrine_fotos to authenticated;

drop policy if exists "vitrine_fotos: loja lê" on public.vitrine_fotos;
create policy "vitrine_fotos: loja lê" on public.vitrine_fotos
  for select to authenticated
  using (user_id = public.conta_atual());

-- ---------------------------------------------------------------------
-- 3. Leitura no sistema (custo só para quem tem acesso financeiro)
-- ---------------------------------------------------------------------
drop view if exists public.vitrine_anuncios_lista;
create view public.vitrine_anuncios_lista with (security_barrier = true) as
  select a.id_anuncio, a.id_loja, l.nome as loja_nome,
         a.marca, a.modelo, a.armazenamento, a.cor, a.condicao, a.descricao, a.acessorios, a.observacao_interna,
         a.valor_cliente, a.venda_lojista, a.valor_lojista, a.visivel, a.criado_em, a.atualizado_em,
         coalesce(u.disponiveis, 0) as disponiveis,
         coalesce(u.vendidas, 0)    as vendidas,
         coalesce(u.em_garantia, 0) as em_garantia,
         u.bateria_min, u.bateria_max,
         case when public.pode_ver_custos() then u.custo_disponiveis end as custo_disponiveis
    from public.vitrine_anuncios a
    left join public.lojas l on l.id_loja = a.id_loja
    left join lateral (
      select count(*) filter (where x.status = 'DISPONIVEL') as disponiveis,
             count(*) filter (where x.status = 'VENDIDO')    as vendidas,
             count(*) filter (where x.status = 'GARANTIA')   as em_garantia,
             min(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_min,
             max(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_max,
             sum(x.custo) filter (where x.status = 'DISPONIVEL')   as custo_disponiveis
        from public.vitrine_unidades x
       where x.id_anuncio = a.id_anuncio
    ) u on true
   where a.user_id = public.conta_atual();

drop view if exists public.vitrine_unidades_lista;
create view public.vitrine_unidades_lista with (security_barrier = true) as
  select u.id_unidade, u.id_anuncio, u.imei, u.bateria,
         case when public.pode_ver_custos() then u.custo end as custo,
         u.id_fornecedor, f.nome as fornecedor_nome,
         u.observacao, u.status, u.criado_em, u.atualizado_em
    from public.vitrine_unidades u
    left join public.cad_fornecedores f on f.id_fornecedor::text = u.id_fornecedor and f.user_id = u.user_id
   where u.user_id = public.conta_atual();

revoke all on public.vitrine_anuncios_lista from anon;
revoke all on public.vitrine_unidades_lista from anon;
grant select on public.vitrine_anuncios_lista to authenticated;
grant select on public.vitrine_unidades_lista to authenticated;

-- ---------------------------------------------------------------------
-- 4. Gravação: anúncio e unidades juntos
-- ---------------------------------------------------------------------
-- Confere a permissão e a assinatura de quem grava (padrão das outras funções)
create or replace function public.exigir_permissao_aparelhos()
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.operador_pode('tela_aparelhos') then
    raise exception 'new row violates row-level security policy for table "vitrine_anuncios"' using errcode = '42501';
  end if;
  if not public.assinatura_ativa() then
    raise exception 'Assinatura vencida: renove o plano para alterar os aparelhos à venda.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.exigir_permissao_aparelhos() from public, anon, authenticated;

-- p_dados: id_loja, marca, modelo, armazenamento, cor, condicao, descricao, acessorios, observacao_interna,
--          valor_cliente, venda_lojista, valor_lojista, visivel
-- p_unidades: lista completa das unidades DISPONÍVEIS [{ id_unidade?, imei, bateria, custo, id_fornecedor, observacao }].
--   Unidade disponível que ficou fora da lista é excluída. Vendidas e em garantia não mudam por aqui.
create or replace function public.salvar_anuncio_vitrine(p_id_anuncio uuid, p_dados jsonb, p_unidades jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta     uuid := public.conta_atual();
  v_id        uuid;
  v_modelo    text := btrim(coalesce(p_dados ->> 'modelo', ''));
  v_condicao  text := upper(coalesce(p_dados ->> 'condicao', ''));
  v_loja      uuid;
  v_vcliente  numeric;
  v_vlojista  numeric;
  v_lojista   boolean := coalesce((p_dados ->> 'venda_lojista')::boolean, false);
  v_ve_custo  boolean := public.pode_ver_custos();
  v_mantidas  uuid[] := '{}';
  v_total     integer;
  u           jsonb;
  v_uid       uuid;
  v_imei      text;
  v_bateria   integer;
  v_custo     numeric;
  v_forn      text;
begin
  perform public.exigir_permissao_aparelhos();

  -- Validação do anúncio
  if length(v_modelo) < 2 or length(v_modelo) > 120 then
    raise exception 'Informe o modelo do aparelho (de 2 a 120 caracteres).';
  end if;
  if v_condicao not in ('LACRADO', 'SEMINOVO') then
    raise exception 'Escolha a condição do aparelho: lacrado ou seminovo.';
  end if;
  begin
    v_vcliente := round(nullif(p_dados ->> 'valor_cliente', '')::numeric, 2);
    v_vlojista := round(nullif(p_dados ->> 'valor_lojista', '')::numeric, 2);
  exception when others then
    raise exception 'Valor de venda inválido.';
  end;
  if v_vcliente is null or v_vcliente <= 0 or v_vcliente > 9999999 then
    raise exception 'Informe o valor para o cliente.';
  end if;
  if v_lojista and (v_vlojista is null or v_vlojista <= 0 or v_vlojista > 9999999) then
    raise exception 'Informe o valor para lojista ou desligue a venda para lojista.';
  end if;
  if not v_lojista then
    v_vlojista := null;
  end if;
  v_loja := nullif(p_dados ->> 'id_loja', '')::uuid;
  if v_loja is not null and not exists (select 1 from public.lojas l where l.id_loja = v_loja and l.user_id = v_conta) then
    raise exception 'Loja não encontrada.';
  end if;
  if p_unidades is null or jsonb_typeof(p_unidades) <> 'array' then
    raise exception 'Lista de unidades inválida.';
  end if;
  if jsonb_array_length(p_unidades) > 200 then
    raise exception 'No máximo 200 unidades por anúncio.';
  end if;

  if p_id_anuncio is null then
    if jsonb_array_length(p_unidades) = 0 then
      raise exception 'Cadastre pelo menos uma unidade do aparelho.';
    end if;
    insert into public.vitrine_anuncios
      (user_id, id_loja, marca, modelo, armazenamento, cor, condicao, descricao, acessorios, observacao_interna,
       valor_cliente, venda_lojista, valor_lojista, visivel)
    values
      (v_conta, v_loja, left(nullif(btrim(p_dados ->> 'marca'), ''), 60), left(v_modelo, 120),
       left(nullif(btrim(p_dados ->> 'armazenamento'), ''), 30), left(nullif(btrim(p_dados ->> 'cor'), ''), 40), v_condicao,
       left(nullif(btrim(p_dados ->> 'descricao'), ''), 3000), left(nullif(btrim(p_dados ->> 'acessorios'), ''), 300),
       left(nullif(btrim(p_dados ->> 'observacao_interna'), ''), 1000),
       v_vcliente, v_lojista, v_vlojista, coalesce((p_dados ->> 'visivel')::boolean, true))
    returning id_anuncio into v_id;
  else
    update public.vitrine_anuncios
       set id_loja            = v_loja,
           marca              = left(nullif(btrim(p_dados ->> 'marca'), ''), 60),
           modelo             = left(v_modelo, 120),
           armazenamento      = left(nullif(btrim(p_dados ->> 'armazenamento'), ''), 30),
           cor                = left(nullif(btrim(p_dados ->> 'cor'), ''), 40),
           condicao           = v_condicao,
           descricao          = left(nullif(btrim(p_dados ->> 'descricao'), ''), 3000),
           acessorios         = left(nullif(btrim(p_dados ->> 'acessorios'), ''), 300),
           observacao_interna = left(nullif(btrim(p_dados ->> 'observacao_interna'), ''), 1000),
           valor_cliente      = v_vcliente,
           venda_lojista      = v_lojista,
           valor_lojista      = v_vlojista,
           visivel            = coalesce((p_dados ->> 'visivel')::boolean, visivel),
           atualizado_em      = now()
     where id_anuncio = p_id_anuncio and user_id = v_conta
    returning id_anuncio into v_id;
    if v_id is null then
      raise exception 'Aparelho não encontrado.';
    end if;
  end if;

  -- Unidades disponíveis
  for u in select value from jsonb_array_elements(p_unidades) loop
    v_uid := nullif(u ->> 'id_unidade', '')::uuid;
    v_imei := nullif(upper(regexp_replace(coalesce(u ->> 'imei', ''), '[^A-Za-z0-9]', '', 'g')), '');
    if v_imei is not null and v_imei !~ '^[A-Z0-9]{5,30}$' then
      raise exception 'IMEI/serial inválido: %', v_imei;
    end if;
    begin
      v_bateria := nullif(u ->> 'bateria', '')::numeric::integer;
      v_custo := round(coalesce(nullif(u ->> 'custo', '')::numeric, 0), 2);
    exception when others then
      raise exception 'Bateria ou custo inválido em uma das unidades.';
    end;
    if v_condicao = 'SEMINOVO' and (v_bateria is null or v_bateria < 1 or v_bateria > 100) then
      raise exception 'Informe a saúde da bateria (de 1 a 100%%) de cada unidade seminova.';
    end if;
    if v_condicao = 'LACRADO' then
      v_bateria := null;
    end if;
    if v_custo < 0 or v_custo > 9999999 then
      raise exception 'Custo inválido em uma das unidades.';
    end if;
    v_forn := nullif(btrim(coalesce(u ->> 'id_fornecedor', '')), '');
    if v_forn is not null and not exists (
      select 1 from public.cad_fornecedores f where f.id_fornecedor::text = v_forn and f.user_id = v_conta
    ) then
      raise exception 'Fornecedor não encontrado.';
    end if;

    begin
      if v_uid is null then
        insert into public.vitrine_unidades (user_id, id_anuncio, imei, bateria, custo, id_fornecedor, observacao)
        values (v_conta, v_id, v_imei, v_bateria, case when v_ve_custo then v_custo else 0 end, v_forn,
                left(nullif(btrim(u ->> 'observacao'), ''), 500))
        returning id_unidade into v_uid;
      else
        -- Quem não vê custos não altera o custo já gravado
        update public.vitrine_unidades
           set imei          = v_imei,
               bateria       = v_bateria,
               custo         = case when v_ve_custo then v_custo else custo end,
               id_fornecedor = v_forn,
               observacao    = left(nullif(btrim(u ->> 'observacao'), ''), 500),
               atualizado_em = now()
         where id_unidade = v_uid and id_anuncio = v_id and user_id = v_conta and status = 'DISPONIVEL'
        returning id_unidade into v_uid;
        if v_uid is null then
          raise exception 'Uma das unidades não está mais disponível. Recarregue a tela e tente de novo.';
        end if;
      end if;
    exception when unique_violation then
      raise exception 'O IMEI/serial % já está cadastrado em outro aparelho.', v_imei;
    end;
    v_mantidas := v_mantidas || v_uid;
  end loop;

  delete from public.vitrine_unidades
   where id_anuncio = v_id and user_id = v_conta and status = 'DISPONIVEL' and not (id_unidade = any(v_mantidas));

  select count(*) into v_total from public.vitrine_unidades where id_anuncio = v_id;
  if v_total = 0 then
    raise exception 'Cadastre pelo menos uma unidade do aparelho.';
  end if;
  return v_id;
end;
$$;

-- Mostrar ou esconder da vitrine sem abrir o cadastro
create or replace function public.alterar_visibilidade_anuncio_vitrine(p_id_anuncio uuid, p_visivel boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao_aparelhos();
  update public.vitrine_anuncios
     set visivel = coalesce(p_visivel, visivel), atualizado_em = now()
   where id_anuncio = p_id_anuncio and user_id = public.conta_atual();
  if not found then
    raise exception 'Aparelho não encontrado.';
  end if;
end;
$$;

-- Só exclui anúncio que nunca teve unidade vendida ou em garantia. Devolve os caminhos das fotos
-- (o sistema apaga os arquivos em seguida).
create or replace function public.excluir_anuncio_vitrine(p_id_anuncio uuid)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta uuid := public.conta_atual();
  v_fotos text[];
begin
  perform public.exigir_permissao_aparelhos();
  if not exists (select 1 from public.vitrine_anuncios a where a.id_anuncio = p_id_anuncio and a.user_id = v_conta) then
    raise exception 'Aparelho não encontrado.';
  end if;
  if exists (select 1 from public.vitrine_unidades u where u.id_anuncio = p_id_anuncio and u.status <> 'DISPONIVEL') then
    raise exception 'Este aparelho já teve unidade vendida e não pode ser excluído. Para tirá-lo da vitrine, use "Esconder da vitrine".';
  end if;
  select coalesce(array_agg(f.caminho), '{}') into v_fotos from public.vitrine_fotos f where f.id_anuncio = p_id_anuncio;
  delete from public.vitrine_anuncios where id_anuncio = p_id_anuncio and user_id = v_conta;
  return v_fotos;
end;
$$;

-- Transfere anúncios inteiros (com as unidades) para outra loja
create or replace function public.transferir_anuncios_vitrine(p_ids uuid[], p_id_loja_destino uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta uuid := public.conta_atual();
  v_autor text := public.nome_operador_atual();
  v_qtd   integer := 0;
  a       record;
begin
  perform public.exigir_permissao_aparelhos();
  if p_id_loja_destino is null
     or not exists (select 1 from public.lojas l where l.id_loja = p_id_loja_destino and l.user_id = v_conta and l.ativo) then
    raise exception 'Escolha a loja de destino.';
  end if;
  for a in
    select id_anuncio, id_loja from public.vitrine_anuncios
     where user_id = v_conta and id_anuncio = any(coalesce(p_ids, '{}'))
       and id_loja is distinct from p_id_loja_destino
     for update
  loop
    update public.vitrine_anuncios set id_loja = p_id_loja_destino, atualizado_em = now() where id_anuncio = a.id_anuncio;
    insert into public.vitrine_transferencias (user_id, id_anuncio, loja_origem, loja_destino, autor)
    values (v_conta, a.id_anuncio, a.id_loja, p_id_loja_destino, v_autor);
    v_qtd := v_qtd + 1;
  end loop;
  return v_qtd;
end;
$$;

revoke all on function public.salvar_anuncio_vitrine(uuid, jsonb, jsonb) from public, anon;
revoke all on function public.alterar_visibilidade_anuncio_vitrine(uuid, boolean) from public, anon;
revoke all on function public.excluir_anuncio_vitrine(uuid) from public, anon;
revoke all on function public.transferir_anuncios_vitrine(uuid[], uuid) from public, anon;
grant execute on function public.salvar_anuncio_vitrine(uuid, jsonb, jsonb) to authenticated;
grant execute on function public.alterar_visibilidade_anuncio_vitrine(uuid, boolean) to authenticated;
grant execute on function public.excluir_anuncio_vitrine(uuid) to authenticated;
grant execute on function public.transferir_anuncios_vitrine(uuid[], uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 5. Fotos (máximo de 8 por anúncio; a primeira é a capa)
-- ---------------------------------------------------------------------
create or replace function public.reservar_foto_vitrine(p_id_anuncio uuid, p_tipo text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta   uuid := public.conta_atual();
  v_ext     text;
  v_caminho text;
  v_ordem   integer;
begin
  perform public.exigir_permissao_aparelhos();
  if not exists (select 1 from public.vitrine_anuncios a where a.id_anuncio = p_id_anuncio and a.user_id = v_conta) then
    raise exception 'Aparelho não encontrado.';
  end if;
  -- Reservas antigas cujo envio não terminou não contam no limite
  delete from public.vitrine_fotos
   where id_anuncio = p_id_anuncio and not enviada and criado_em < now() - interval '15 minutes';
  if (select count(*) from public.vitrine_fotos f where f.id_anuncio = p_id_anuncio) >= 8 then
    raise exception 'Limite de 8 fotos por aparelho.';
  end if;
  v_ext := case p_tipo when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end;
  if v_ext is null then
    raise exception 'Formato de imagem não aceito (use JPG, PNG ou WebP).';
  end if;
  select coalesce(max(f.ordem), -1) + 1 into v_ordem from public.vitrine_fotos f where f.id_anuncio = p_id_anuncio;
  v_caminho := v_conta::text || '/' || p_id_anuncio::text || '/' || gen_random_uuid()::text || '.' || v_ext;
  insert into public.vitrine_fotos (user_id, id_anuncio, caminho, ordem) values (v_conta, p_id_anuncio, v_caminho, v_ordem);
  return v_caminho;
end;
$$;

-- Chamada depois do upload: a partir daí a foto aparece na vitrine
create or replace function public.confirmar_foto_vitrine(p_caminho text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao_aparelhos();
  update public.vitrine_fotos set enviada = true where caminho = p_caminho and user_id = public.conta_atual();
  if not found then
    raise exception 'Foto não encontrada.';
  end if;
end;
$$;

create or replace function public.excluir_foto_vitrine(p_caminho text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.exigir_permissao_aparelhos();
  delete from public.vitrine_fotos where caminho = p_caminho and user_id = public.conta_atual();
  if not found then
    raise exception 'Foto não encontrada.';
  end if;
end;
$$;

-- Nova ordem das fotos (a primeira da lista vira a capa)
create or replace function public.ordenar_fotos_vitrine(p_id_anuncio uuid, p_caminhos text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  i integer;
begin
  perform public.exigir_permissao_aparelhos();
  for i in 1 .. coalesce(array_length(p_caminhos, 1), 0) loop
    update public.vitrine_fotos
       set ordem = i - 1
     where caminho = p_caminhos[i] and id_anuncio = p_id_anuncio and user_id = public.conta_atual();
  end loop;
end;
$$;

revoke all on function public.reservar_foto_vitrine(uuid, text) from public, anon;
revoke all on function public.confirmar_foto_vitrine(text) from public, anon;
revoke all on function public.excluir_foto_vitrine(text) from public, anon;
revoke all on function public.ordenar_fotos_vitrine(uuid, text[]) from public, anon;
grant execute on function public.reservar_foto_vitrine(uuid, text) to authenticated;
grant execute on function public.confirmar_foto_vitrine(text) to authenticated;
grant execute on function public.excluir_foto_vitrine(text) to authenticated;
grant execute on function public.ordenar_fotos_vitrine(uuid, text[]) to authenticated;

-- Storage: bucket público (a vitrine mostra as fotos sem login)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-vitrine', 'fotos-vitrine', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "fotos-vitrine: loja vê" on storage.objects;
drop policy if exists "fotos-vitrine: envia reservada" on storage.objects;
drop policy if exists "fotos-vitrine: apaga sem registro" on storage.objects;

create policy "fotos-vitrine: loja vê" on storage.objects
  for select to authenticated
  using (bucket_id = 'fotos-vitrine' and (storage.foldername(name))[1] = public.conta_atual()::text);

create policy "fotos-vitrine: envia reservada" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'fotos-vitrine'
    and exists (
      select 1 from public.vitrine_fotos f
       where f.caminho = name
         and f.user_id = public.conta_atual()
         and not f.enviada
         and f.criado_em > now() - interval '15 minutes'
    )
  );

create policy "fotos-vitrine: apaga sem registro" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'fotos-vitrine'
    and (storage.foldername(name))[1] = public.conta_atual()::text
    and not exists (select 1 from public.vitrine_fotos f where f.caminho = name)
  );

-- ---------------------------------------------------------------------
-- 6. Links da vitrine (sistema, com login)
-- ---------------------------------------------------------------------
create or replace function public.novo_token_vitrine()
returns text
language sql
volatile
set search_path = public, extensions
as $$
  -- 18 bytes aleatórios em base64 próprio para URL: 24 caracteres, impossível de adivinhar
  select translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_')
$$;
revoke all on function public.novo_token_vitrine() from public, anon, authenticated;

-- Link fixo da vitrine do cliente (cria na primeira vez; depois devolve sempre o mesmo)
create or replace function public.link_vitrine_cliente(p_id_loja uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta uuid := public.conta_atual();
  v_token text;
begin
  if not public.operador_pode('tela_aparelhos') then
    raise exception 'new row violates row-level security policy for table "vitrine_links"' using errcode = '42501';
  end if;
  if p_id_loja is not null and not exists (select 1 from public.lojas l where l.id_loja = p_id_loja and l.user_id = v_conta) then
    raise exception 'Loja não encontrada.';
  end if;
  select token into v_token from public.vitrine_links
   where user_id = v_conta and tipo = 'CLIENTE' and id_loja is not distinct from p_id_loja;
  if v_token is not null then
    return v_token;
  end if;
  if not public.assinatura_ativa() then
    raise exception 'Assinatura vencida: renove o plano para criar o link da vitrine.' using errcode = '42501';
  end if;
  insert into public.vitrine_links (token, user_id, id_loja, tipo)
  values (public.novo_token_vitrine(), v_conta, p_id_loja, 'CLIENTE')
  returning token into v_token;
  return v_token;
end;
$$;

-- Link novo da vitrine do lojista, válido por 24 horas
create or replace function public.gerar_link_vitrine_lojista(p_id_loja uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta uuid := public.conta_atual();
  v_link  public.vitrine_links;
begin
  if not public.operador_pode('tela_aparelhos') then
    raise exception 'new row violates row-level security policy for table "vitrine_links"' using errcode = '42501';
  end if;
  if not public.assinatura_ativa() then
    raise exception 'Assinatura vencida: renove o plano para gerar o link do lojista.' using errcode = '42501';
  end if;
  if p_id_loja is not null and not exists (select 1 from public.lojas l where l.id_loja = p_id_loja and l.user_id = v_conta) then
    raise exception 'Loja não encontrada.';
  end if;
  -- Limpa os links de lojista já vencidos
  delete from public.vitrine_links where user_id = v_conta and tipo = 'LOJISTA' and expira_em < now();
  insert into public.vitrine_links (token, user_id, id_loja, tipo, expira_em)
  values (public.novo_token_vitrine(), v_conta, p_id_loja, 'LOJISTA', now() + interval '24 hours')
  returning * into v_link;
  return jsonb_build_object('token', v_link.token, 'expira_em', v_link.expira_em);
end;
$$;

revoke all on function public.link_vitrine_cliente(uuid) from public, anon;
revoke all on function public.gerar_link_vitrine_lojista(uuid) from public, anon;
grant execute on function public.link_vitrine_cliente(uuid) to authenticated;
grant execute on function public.gerar_link_vitrine_lojista(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 7. Vitrine pública (visitante sem login, só com o código)
-- ---------------------------------------------------------------------
-- Assinatura de uma conta qualquer (mesma regra de situacao_assinatura, sem depender do login)
create or replace function public.assinatura_ativa_da_conta(p_conta uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select coalesce(a.status, 'trial') in ('ativa', 'trial', 'cancelada')
           and coalesce(a.data_expiracao, public.fim_periodo_teste(u.id)) > now()
      from auth.users u
      left join public.assinaturas_saas a on a.conta_id = u.id
     where u.id = p_conta
  ), false)
$$;
revoke all on function public.assinatura_ativa_da_conta(uuid) from public, anon, authenticated;

-- Cabeçalho da vitrine: dados da loja (Cadastros › Lojas, ou Configurações sem lojas), WhatsApp e
-- parcelamento (Configurações › Vitrine de aparelhos)
create or replace function public.loja_da_vitrine(p_conta uuid, p_id_loja uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c        jsonb;
  l        public.lojas;
  v_tel    text;
  v_end    text;
  v_nome   text;
  v_maq    jsonb;
  v_parc   integer;
begin
  select coalesce(cc.dados, '{}'::jsonb) into c from public.configuracoes_conta cc where cc.conta_id = p_conta;
  c := coalesce(c, '{}'::jsonb);
  if p_id_loja is not null then
    select * into l from public.lojas where id_loja = p_id_loja and user_id = p_conta;
  end if;

  if l.id_loja is not null then
    v_nome := l.nome;
    v_tel := coalesce(nullif(l.telefone, ''), c ->> 'telefone', '');
    v_end := concat_ws(', ',
      nullif(btrim(concat_ws(', ', nullif(l.logradouro, ''), nullif(l.numero, ''))), ''),
      nullif(l.bairro, ''),
      nullif(concat_ws(' - ', nullif(l.cidade, ''), nullif(l.uf, '')), ''));
  else
    v_nome := coalesce(nullif(c ->> 'nomeLoja', ''), 'Loja');
    v_tel := coalesce(c ->> 'telefone', '');
    v_end := coalesce(c ->> 'endereco', '');
  end if;
  -- Número próprio da vitrine, se a loja escolheu um
  if coalesce((c ->> 'vitrineUsarTelefoneLoja')::boolean, true) = false and coalesce(c ->> 'vitrineWhatsapp', '') <> '' then
    v_tel := c ->> 'vitrineWhatsapp';
  end if;

  -- Taxas de crédito da maquininha escolhida para o parcelamento (repassadas ao cliente)
  select m.value into v_maq
    from jsonb_array_elements(case when jsonb_typeof(c -> 'maquininhas') = 'array' then c -> 'maquininhas' else '[]'::jsonb end) as m(value)
   where m.value ->> 'id' = coalesce(c ->> 'vitrineMaquininhaId', '')
   limit 1;
  if v_maq is null then
    v_maq := case when jsonb_typeof(c -> 'maquininhas') = 'array' then c -> 'maquininhas' -> 0 end;
  end if;
  v_parc := case when coalesce(c ->> 'vitrineParcelasMax', '') ~ '^\d{1,2}$' then (c ->> 'vitrineParcelasMax')::integer else 12 end;

  return jsonb_build_object(
    'nome', v_nome,
    'whatsapp', regexp_replace(coalesce(v_tel, ''), '\D', '', 'g'),
    'endereco', coalesce(v_end, ''),
    'horario', coalesce(c ->> 'horarioFuncionamento', ''),
    'instagram', coalesce(c ->> 'instagram', ''),
    'logo', coalesce(c ->> 'logoUrl', ''),
    'parcelamento', jsonb_build_object(
      'ativo', coalesce((c ->> 'vitrineParcelamentoAtivo')::boolean, true),
      'max', least(greatest(v_parc, 1), 12),
      'sem_juros', case when coalesce(c ->> 'vitrineParcelasSemJuros', '') ~ '^\d{1,2}$'
                        then (c ->> 'vitrineParcelasSemJuros')::integer else 1 end,
      'taxas', coalesce(case when jsonb_typeof(v_maq -> 'taxas' -> 'credito') = 'array' then v_maq -> 'taxas' -> 'credito' end, '[]'::jsonb)
    )
  );
end;
$$;
revoke all on function public.loja_da_vitrine(uuid, uuid) from public, anon, authenticated;

-- Anúncio no formato público (sem IMEI, custo, fornecedor nem observação interna)
create or replace function public.anuncio_publico_vitrine(p_id_anuncio uuid, p_lojista boolean)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'id', a.id_anuncio,
    'marca', coalesce(a.marca, ''),
    'modelo', a.modelo,
    'armazenamento', coalesce(a.armazenamento, ''),
    'cor', coalesce(a.cor, ''),
    'condicao', a.condicao,
    'descricao', coalesce(a.descricao, ''),
    'acessorios', coalesce(a.acessorios, ''),
    'valor', case when p_lojista then a.valor_lojista else a.valor_cliente end,
    'disponivel', u.disponiveis > 0,
    'bateria_min', u.bateria_min,
    'bateria_max', u.bateria_max,
    'criado_em', a.criado_em,
    'fotos', coalesce((
      select jsonb_agg(f.caminho order by f.ordem, f.criado_em)
        from public.vitrine_fotos f
       where f.id_anuncio = a.id_anuncio and f.enviada
    ), '[]'::jsonb)
  )
    from public.vitrine_anuncios a
    cross join lateral (
      select count(*) filter (where x.status = 'DISPONIVEL') as disponiveis,
             min(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_min,
             max(x.bateria) filter (where x.status = 'DISPONIVEL') as bateria_max
        from public.vitrine_unidades x
       where x.id_anuncio = a.id_anuncio
    ) u
   where a.id_anuncio = p_id_anuncio
$$;
revoke all on function public.anuncio_publico_vitrine(uuid, boolean) from public, anon, authenticated;

-- Vitrine do cliente. Sem p_id_anuncio: a lista (só visíveis com unidade disponível).
-- Com p_id_anuncio: o link individual, que mostra "Vendido" quando acabam as unidades.
-- Continua funcionando com a assinatura vencida.
create or replace function public.consultar_vitrine(p_token text, p_id_anuncio uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_link public.vitrine_links;
  v_lista jsonb;
  v_um    jsonb;
begin
  if p_token is null or length(p_token) <> 24 then
    return null;
  end if;
  select * into v_link from public.vitrine_links where token = p_token and tipo = 'CLIENTE';
  if not found then
    return null;
  end if;

  if p_id_anuncio is not null then
    select public.anuncio_publico_vitrine(a.id_anuncio, false) into v_um
      from public.vitrine_anuncios a
     where a.id_anuncio = p_id_anuncio and a.user_id = v_link.user_id
       and a.id_loja is not distinct from v_link.id_loja and a.visivel;
    return jsonb_build_object('loja', public.loja_da_vitrine(v_link.user_id, v_link.id_loja), 'anuncio', v_um);
  end if;

  select coalesce(jsonb_agg(public.anuncio_publico_vitrine(a.id_anuncio, false) order by a.criado_em desc), '[]'::jsonb)
    into v_lista
    from public.vitrine_anuncios a
   where a.user_id = v_link.user_id and a.id_loja is not distinct from v_link.id_loja and a.visivel
     and exists (select 1 from public.vitrine_unidades x where x.id_anuncio = a.id_anuncio and x.status = 'DISPONIVEL');
  return jsonb_build_object('loja', public.loja_da_vitrine(v_link.user_id, v_link.id_loja), 'anuncios', v_lista);
end;
$$;

-- Vitrine do lojista: só com o link dentro das 24 h e a assinatura em dia
create or replace function public.consultar_vitrine_lojista(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_link  public.vitrine_links;
  v_lista jsonb;
begin
  if p_token is null or length(p_token) <> 24 then
    return null;
  end if;
  select * into v_link from public.vitrine_links where token = p_token and tipo = 'LOJISTA' and expira_em > now();
  if not found or not public.assinatura_ativa_da_conta(v_link.user_id) then
    return null;
  end if;

  select coalesce(jsonb_agg(public.anuncio_publico_vitrine(a.id_anuncio, true) order by a.criado_em desc), '[]'::jsonb)
    into v_lista
    from public.vitrine_anuncios a
   where a.user_id = v_link.user_id and a.id_loja is not distinct from v_link.id_loja and a.visivel and a.venda_lojista
     and exists (select 1 from public.vitrine_unidades x where x.id_anuncio = a.id_anuncio and x.status = 'DISPONIVEL');
  return jsonb_build_object(
    'loja', public.loja_da_vitrine(v_link.user_id, v_link.id_loja) - 'parcelamento',
    'expira_em', v_link.expira_em,
    'anuncios', v_lista
  );
end;
$$;

revoke all on function public.consultar_vitrine(text, uuid) from public;
revoke all on function public.consultar_vitrine_lojista(text) from public;
grant execute on function public.consultar_vitrine(text, uuid) to anon, authenticated;
grant execute on function public.consultar_vitrine_lojista(text) to anon, authenticated;

notify pgrst, 'reload schema';
