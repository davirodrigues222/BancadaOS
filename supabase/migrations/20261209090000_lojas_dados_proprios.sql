-- =====================================================================
-- Dados próprios de cada loja (lojas conectadas ou separadas)
--
-- Requer 20261208120000_lojas_conectadas.sql e 20261208090000_vitrine_aparelhos.sql. Pode ser executada de novo.
--
-- A loja principal continua usando Configurações (configuracoes_conta). As outras lojas usam o cadastro
-- delas (nome, CNPJ, telefone, e-mail e endereço) e guardam em lojas.configuracoes o que é só delas:
--   subtitulo, inscricaoEstadual, instagram, usarLogoPrincipal, logoUrl, linkAvaliacaoGoogle,
--   vitrineUsarTelefoneLoja, vitrineWhatsapp, mensagensWhatsapp, termosGarantiaTexto, termosGarantiaAparelhosTexto
-- O resto (PIX, horário, taxas, formato do papel...) vale para todas as lojas da conta.
-- =====================================================================

alter table public.lojas add column if not exists configuracoes jsonb not null default '{}'::jsonb;
alter table public.lojas drop constraint if exists lojas_configuracoes_objeto;
alter table public.lojas add constraint lojas_configuracoes_objeto check (jsonb_typeof(configuracoes) = 'object');

-- Funcionário com login próprio também precisa ler as lojas da conta (loja ativa, documentos impressos)
drop policy if exists "lojas: conta lê" on public.lojas;
create policy "lojas: conta lê" on public.lojas
  for select to authenticated
  using (user_id = public.conta_atual());

-- ---------------------------------------------------------------------
-- Salvar os dados de uma loja a partir de Configurações (quem pode alterar Configurações)
-- p_identidade: {nome, cnpj, telefone, email} (só as chaves enviadas mudam)
-- p_config:     chaves de lojas.configuracoes (só as da lista; as enviadas substituem as atuais)
-- ---------------------------------------------------------------------
create or replace function public.salvar_configuracoes_da_loja(p_id_loja uuid, p_identidade jsonb, p_config jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta  uuid := public.conta_atual();
  v_chaves text[] := array['subtitulo', 'inscricaoEstadual', 'instagram', 'usarLogoPrincipal', 'logoUrl',
                           'linkAvaliacaoGoogle', 'vitrineUsarTelefoneLoja', 'vitrineWhatsapp', 'mensagensWhatsapp',
                           'termosGarantiaTexto', 'termosGarantiaAparelhosTexto'];
  v_config jsonb := '{}'::jsonb;
  v_chave  text;
begin
  if v_conta is null or not (v_conta = auth.uid() or public.operador_pode('tela_configuracoes')) then
    raise exception 'Sem permissão para alterar as configurações da loja.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.lojas where id_loja = p_id_loja and user_id = v_conta) then
    raise exception 'Loja não encontrada.';
  end if;

  if jsonb_typeof(p_config) = 'object' then
    foreach v_chave in array v_chaves loop
      if p_config ? v_chave then
        v_config := v_config || jsonb_build_object(v_chave, p_config -> v_chave);
      end if;
    end loop;
    -- Logo em data URL (até ~1,5 MB)
    if length(coalesce(v_config ->> 'logoUrl', '')) > 2000000 then
      raise exception 'O logotipo é grande demais.';
    end if;
  end if;

  if jsonb_typeof(p_identidade) = 'object' and p_identidade ? 'nome' and length(btrim(coalesce(p_identidade ->> 'nome', ''))) < 2 then
    raise exception 'Informe o nome da loja.';
  end if;

  update public.lojas l
     set nome = case when p_identidade ? 'nome' then left(btrim(p_identidade ->> 'nome'), 120) else l.nome end,
         cnpj = case when p_identidade ? 'cnpj' then nullif(btrim(p_identidade ->> 'cnpj'), '') else l.cnpj end,
         telefone = case when p_identidade ? 'telefone' then nullif(btrim(p_identidade ->> 'telefone'), '') else l.telefone end,
         email = case when p_identidade ? 'email' then nullif(btrim(p_identidade ->> 'email'), '') else l.email end,
         configuracoes = coalesce(l.configuracoes, '{}'::jsonb) || v_config
   where l.id_loja = p_id_loja;
end;
$$;
revoke all on function public.salvar_configuracoes_da_loja(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.salvar_configuracoes_da_loja(uuid, jsonb, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Vitrine pública: Instagram, logo e WhatsApp da vitrine da própria loja (a principal usa Configurações)
-- ---------------------------------------------------------------------
create or replace function public.loja_da_vitrine(p_conta uuid, p_id_loja uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  c        jsonb;
  o        jsonb := '{}'::jsonb;
  l        public.lojas;
  v_tel    text;
  v_end    text;
  v_nome   text;
  v_insta  text;
  v_logo   text;
  v_maq    jsonb;
  v_parc   integer;
  v_propria boolean := false;
begin
  select coalesce(cc.dados, '{}'::jsonb) into c from public.configuracoes_conta cc where cc.conta_id = p_conta;
  c := coalesce(c, '{}'::jsonb);
  if p_id_loja is not null then
    select * into l from public.lojas where id_loja = p_id_loja and user_id = p_conta;
  end if;

  v_insta := coalesce(c ->> 'instagram', '');
  v_logo := coalesce(c ->> 'logoUrl', '');
  if l.id_loja is not null then
    v_nome := l.nome;
    v_tel := coalesce(nullif(l.telefone, ''), c ->> 'telefone', '');
    v_end := concat_ws(', ',
      nullif(btrim(concat_ws(', ', nullif(l.logradouro, ''), nullif(l.numero, ''))), ''),
      nullif(l.bairro, ''),
      nullif(concat_ws(' - ', nullif(l.cidade, ''), nullif(l.uf, '')), ''));
    -- Loja que não é a principal: dados próprios (nada da principal, a não ser a logo se ela escolheu)
    if not l.principal then
      v_propria := true;
      o := coalesce(l.configuracoes, '{}'::jsonb);
      v_tel := coalesce(l.telefone, '');
      v_insta := coalesce(o ->> 'instagram', '');
      if (o ->> 'usarLogoPrincipal') = 'false' then
        v_logo := coalesce(o ->> 'logoUrl', '');
      end if;
    end if;
  else
    v_nome := coalesce(nullif(c ->> 'nomeLoja', ''), 'Loja');
    v_tel := coalesce(c ->> 'telefone', '');
    v_end := coalesce(c ->> 'endereco', '');
  end if;
  -- Número próprio da vitrine, se a loja escolheu um
  if v_propria then
    if (o ->> 'vitrineUsarTelefoneLoja') = 'false' and coalesce(o ->> 'vitrineWhatsapp', '') <> '' then
      v_tel := o ->> 'vitrineWhatsapp';
    end if;
  elsif coalesce((c ->> 'vitrineUsarTelefoneLoja')::boolean, true) = false and coalesce(c ->> 'vitrineWhatsapp', '') <> '' then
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
    'instagram', v_insta,
    'logo', v_logo,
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
