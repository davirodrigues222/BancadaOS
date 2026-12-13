-- =====================================================================
-- Venda de aparelhos: custo e fornecedor de cada aparelho podem ser corrigidos na própria venda
-- ---------------------------------------------------------------------
-- Antes, a venda copiava sempre o custo do estoque. Agora cada item pode trazer "custo" e "id_fornecedor":
--   * o item da venda grava o custo informado (é ele que entra no lucro);
--   * a unidade no estoque passa a ter esse custo e esse fornecedor (é o mesmo aparelho físico).
-- O custo só é aceito de quem vê custos (pode_ver_custos); sem a chave, vale o que já está no estoque.
-- Só muda a função aplicar_venda_vitrine (chamada por registrar_venda_vitrine e editar_venda_vitrine).
-- =====================================================================

create or replace function public.aplicar_venda_vitrine(p_id uuid, p_dados jsonb, p_itens jsonb, p_trocas jsonb)
returns text[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conta     uuid := public.conta_atual();
  v_cab       record;
  v_caixa     uuid;
  v_subtotal  numeric := 0;
  v_desconto  numeric;
  v_venda     numeric;
  v_troca     numeric := 0;
  v_receber   numeric;
  v_pagos     numeric := 0;
  v_taxas     numeric := 0;
  v_custo     numeric := 0;
  v_extras    numeric := 0;
  v_pags      jsonb := '[]'::jsonb;
  v_extras_j  jsonb := '[]'::jsonb;
  v_formas    text[] := '{}';
  v_forma_dif text;
  v_fotos     text[] := '{}';
  it          jsonb;
  u           record;
  t           record;
  v_valor     numeric;
  v_dias      integer;
  v_fab       boolean;
  v_imei      text;
  v_bat       integer;
  v_cond      text;
  v_marca     text;
  v_modelo    text;
  v_arm       text;
  v_cor       text;
  v_anuncio   uuid;
  v_unid      uuid;
  v_id_troca  uuid;
  v_vistas    uuid[] := '{}';
  v_mantidas  uuid[] := '{}';
  v_ve_custo  boolean := public.pode_ver_custos();
  v_custo_it  numeric;
  v_forn      text;
begin
  select v.numero, v.cliente_nome, v.id_loja, v.data_venda into v_cab
    from public.vitrine_vendas v where v.id_venda = p_id and v.user_id = v_conta;
  if not found then
    raise exception 'Venda não encontrada.';
  end if;
  if v_cab.id_loja is not null then
    select l.id_caixa into v_caixa from public.lojas l where l.id_loja = v_cab.id_loja;
  end if;

  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'Escolha pelo menos um aparelho para vender.';
  end if;
  if jsonb_array_length(p_itens) > 50 then
    raise exception 'No máximo 50 aparelhos por venda.';
  end if;
  if p_trocas is null or jsonb_typeof(p_trocas) <> 'array' then
    p_trocas := '[]'::jsonb;
  end if;
  if jsonb_array_length(p_trocas) > 10 then
    raise exception 'No máximo 10 aparelhos na troca.';
  end if;

  -- Itens: unidades disponíveis de uma loja do mesmo caixa
  for it in select value from jsonb_array_elements(p_itens) loop
    select x.id_unidade, x.id_anuncio, x.imei, x.bateria, x.custo, x.id_fornecedor, x.status,
           a.marca, a.modelo, a.armazenamento, a.cor, a.condicao, a.id_loja, la.id_caixa as caixa_anuncio
      into u
      from public.vitrine_unidades x
      join public.vitrine_anuncios a on a.id_anuncio = x.id_anuncio
      left join public.lojas la on la.id_loja = a.id_loja
     where x.id_unidade = nullif(it ->> 'id_unidade', '')::uuid and x.user_id = v_conta
       for update of x;
    if not found then
      raise exception 'Aparelho não encontrado no estoque.';
    end if;
    if u.status <> 'DISPONIVEL' or u.id_unidade = any(v_vistas) then
      raise exception 'O aparelho % não está mais disponível. Recarregue a tela.', u.modelo;
    end if;
    if v_caixa is not null and u.caixa_anuncio is not null and u.caixa_anuncio <> v_caixa then
      raise exception 'O aparelho % é de uma loja com caixa separado. Troque a loja no topo ou transfira o aparelho.', u.modelo;
    end if;
    v_vistas := v_vistas || u.id_unidade;

    v_valor := public.valor_reais(it -> 'valor');
    if v_valor is null or v_valor <= 0 or v_valor > 9999999 then
      raise exception 'Informe o valor de venda de cada aparelho.';
    end if;
    begin
      v_dias := coalesce(nullif(it ->> 'garantia_dias', '')::integer, 0);
      v_fab := coalesce((it ->> 'garantia_fabricante')::boolean, false);
    exception when others then
      raise exception 'Garantia inválida.';
    end;
    if v_dias < 0 or v_dias > 3650 then
      raise exception 'Garantia inválida (de 0 a 3650 dias).';
    end if;

    -- Custo e fornecedor: vêm do estoque, mas podem ser corrigidos na venda (o fornecedor mudou o preço, por
    -- exemplo). O custo só muda para quem vê custos; quem não vê fica com o custo já gravado.
    v_custo_it := u.custo;
    if v_ve_custo and it ? 'custo' then
      v_custo_it := public.valor_reais(it -> 'custo');
      if v_custo_it is null or v_custo_it < 0 or v_custo_it > 9999999 then
        raise exception 'Custo inválido no aparelho %.', u.modelo;
      end if;
    end if;
    v_forn := u.id_fornecedor;
    if it ? 'id_fornecedor' then
      v_forn := nullif(btrim(coalesce(it ->> 'id_fornecedor', '')), '');
      if v_forn is not null and not exists (
        select 1 from public.cad_fornecedores f where f.id_fornecedor::text = v_forn and f.user_id = v_conta
      ) then
        raise exception 'Fornecedor não encontrado.';
      end if;
    end if;

    insert into public.vitrine_venda_itens
      (user_id, id_venda, id_unidade, id_anuncio, marca, modelo, armazenamento, cor, condicao, imei, bateria, valor, custo,
       garantia_dias, garantia_fabricante, garantia_ate)
    values
      (v_conta, p_id, u.id_unidade, u.id_anuncio, u.marca, u.modelo, u.armazenamento, u.cor, u.condicao, u.imei, u.bateria,
       v_valor, v_custo_it, v_dias, v_fab, case when v_dias > 0 then v_cab.data_venda + v_dias end);

    update public.vitrine_unidades
       set status = 'VENDIDO', custo = v_custo_it, id_fornecedor = v_forn, atualizado_em = now()
     where id_unidade = u.id_unidade;
    v_subtotal := v_subtotal + v_valor;
    v_custo := v_custo + v_custo_it;
  end loop;

  v_desconto := coalesce(public.valor_reais(p_dados -> 'desconto'), 0);
  if v_desconto < 0 or v_desconto >= v_subtotal then
    raise exception 'O desconto precisa ser menor que o valor dos aparelhos.';
  end if;
  v_venda := v_subtotal - v_desconto;

  -- Brindes e custos extras (só o valor digitado)
  if jsonb_typeof(p_dados -> 'custos_extras') = 'array' then
    if jsonb_array_length(p_dados -> 'custos_extras') > 20 then
      raise exception 'No máximo 20 brindes ou custos extras.';
    end if;
    for it in select value from jsonb_array_elements(p_dados -> 'custos_extras') loop
      v_valor := public.valor_reais(it -> 'valor');
      if coalesce(length(btrim(it ->> 'descricao')), 0) not between 1 and 80 or v_valor is null or v_valor <= 0 or v_valor > 999999 then
        raise exception 'Informe a descrição e o valor de cada brinde ou custo extra.';
      end if;
      v_extras := v_extras + v_valor;
      v_extras_j := v_extras_j || jsonb_build_object('descricao', btrim(it ->> 'descricao'), 'valor', v_valor);
    end loop;
  end if;

  -- Trocas já registradas que saíram da venda: o aparelho volta para o cliente (só se ainda estiver no estoque)
  for it in select value from jsonb_array_elements(p_trocas) loop
    if nullif(it ->> 'id_troca', '') is not null then
      v_mantidas := v_mantidas || (it ->> 'id_troca')::uuid;
    end if;
  end loop;
  for t in
    select tr.id_troca, tr.id_unidade, tr.id_anuncio, tr.modelo, x.status
      from public.vitrine_venda_trocas tr
      left join public.vitrine_unidades x on x.id_unidade = tr.id_unidade
     where tr.id_venda = p_id and not (tr.id_troca = any(v_mantidas))
  loop
    if t.status is not null and t.status <> 'DISPONIVEL' then
      raise exception 'O aparelho % recebido na troca já foi vendido ou está em garantia: não dá para tirar da venda.', t.modelo;
    end if;
    if t.id_unidade is not null then
      delete from public.vitrine_unidades where id_unidade = t.id_unidade and user_id = v_conta;
    end if;
    if t.id_anuncio is not null and not exists (select 1 from public.vitrine_unidades x where x.id_anuncio = t.id_anuncio) then
      v_fotos := v_fotos || coalesce((select array_agg(f.caminho) from public.vitrine_fotos f where f.id_anuncio = t.id_anuncio), '{}');
      delete from public.vitrine_anuncios where id_anuncio = t.id_anuncio and user_id = v_conta;
    end if;
    delete from public.vitrine_venda_trocas where id_troca = t.id_troca;
  end loop;

  -- Troca: entra no estoque escondida, com custo e preço iguais ao valor abatido
  for it in select value from jsonb_array_elements(p_trocas) loop
    v_valor := public.valor_reais(it -> 'valor_abatido');
    v_cond := upper(coalesce(it ->> 'condicao', ''));
    v_marca := left(nullif(btrim(it ->> 'marca'), ''), 60);
    v_modelo := btrim(coalesce(it ->> 'modelo', ''));
    v_arm := left(nullif(btrim(it ->> 'armazenamento'), ''), 30);
    v_cor := left(nullif(btrim(it ->> 'cor'), ''), 40);
    if length(v_modelo) not between 2 and 120 then
      raise exception 'Informe o modelo do aparelho recebido na troca.';
    end if;
    if v_cond not in ('LACRADO', 'SEMINOVO') then
      raise exception 'Informe a condição do aparelho recebido na troca.';
    end if;
    if v_valor is null or v_valor <= 0 or v_valor > 9999999 then
      raise exception 'Informe o valor abatido do aparelho recebido na troca.';
    end if;
    v_imei := nullif(upper(regexp_replace(coalesce(it ->> 'imei', ''), '[^A-Za-z0-9]', '', 'g')), '');
    if v_imei is not null and v_imei !~ '^[A-Z0-9]{5,30}$' then
      raise exception 'IMEI/serial inválido no aparelho da troca: %', v_imei;
    end if;
    begin
      v_bat := nullif(it ->> 'bateria', '')::numeric::integer;
    exception when others then
      raise exception 'Bateria inválida no aparelho da troca.';
    end;
    if v_cond = 'SEMINOVO' and (v_bat is null or v_bat < 1 or v_bat > 100) then
      raise exception 'Informe a saúde da bateria (de 1 a 100%%) do aparelho seminovo recebido na troca.';
    end if;
    if v_cond = 'LACRADO' then
      v_bat := null;
    end if;

    v_id_troca := nullif(it ->> 'id_troca', '')::uuid;
    if v_id_troca is not null then
      -- Troca já registrada: ajusta os dados (o aparelho precisa estar no estoque para mudar)
      select tr.*, x.status as status_unidade, a.revisar as anuncio_revisar into t
        from public.vitrine_venda_trocas tr
        left join public.vitrine_unidades x on x.id_unidade = tr.id_unidade
        left join public.vitrine_anuncios a on a.id_anuncio = tr.id_anuncio
       where tr.id_troca = v_id_troca and tr.id_venda = p_id;
      if not found then
        raise exception 'Aparelho da troca não encontrado nesta venda.';
      end if;
      if (t.marca, t.modelo, t.armazenamento, t.cor, t.condicao, t.imei, t.bateria, t.valor_abatido)
         is distinct from (v_marca, v_modelo, v_arm, v_cor, v_cond, v_imei, v_bat, v_valor) then
        if t.status_unidade is not null and t.status_unidade <> 'DISPONIVEL' then
          raise exception 'O aparelho % recebido na troca já foi vendido ou está em garantia: os dados dele não podem mudar.', t.modelo;
        end if;
        if t.id_unidade is not null then
          begin
            update public.vitrine_unidades
               set imei = v_imei, bateria = v_bat, custo = v_valor, atualizado_em = now()
             where id_unidade = t.id_unidade;
          exception when unique_violation then
            raise exception 'O IMEI/serial % do aparelho da troca já está no estoque.', v_imei;
          end;
        end if;
        if t.id_anuncio is not null then
          update public.vitrine_anuncios
             set marca = v_marca, modelo = v_modelo, armazenamento = v_arm, cor = v_cor, condicao = v_cond,
                 valor_cliente = case when t.anuncio_revisar then v_valor else valor_cliente end
           where id_anuncio = t.id_anuncio;
          -- A edição do anúncio tira o "revisar"; o aparelho da troca continua para revisar
          if t.anuncio_revisar then
            update public.vitrine_anuncios set revisar = true where id_anuncio = t.id_anuncio;
          end if;
        end if;
        update public.vitrine_venda_trocas
           set marca = v_marca, modelo = v_modelo, armazenamento = v_arm, cor = v_cor, condicao = v_cond,
               imei = v_imei, bateria = v_bat, valor_abatido = v_valor
         where id_troca = v_id_troca;
      end if;
    else
      insert into public.vitrine_anuncios
        (user_id, id_loja, marca, modelo, armazenamento, cor, condicao, observacao_interna, valor_cliente, visivel, revisar)
      values
        (v_conta, v_cab.id_loja, v_marca, v_modelo, v_arm, v_cor, v_cond,
         format('Recebido na troca da venda nº %s (%s). Revise preço, fotos e dados antes de mostrar na vitrine.', v_cab.numero, v_cab.cliente_nome),
         v_valor, false, true)
      returning id_anuncio into v_anuncio;
      begin
        insert into public.vitrine_unidades (user_id, id_anuncio, imei, bateria, custo, observacao)
        values (v_conta, v_anuncio, v_imei, v_bat, v_valor, format('Troca da venda nº %s', v_cab.numero))
        returning id_unidade into v_unid;
      exception when unique_violation then
        raise exception 'O IMEI/serial % do aparelho da troca já está no estoque.', v_imei;
      end;
      insert into public.vitrine_venda_trocas
        (user_id, id_venda, id_unidade, id_anuncio, marca, modelo, armazenamento, cor, condicao, imei, bateria, valor_abatido)
      values
        (v_conta, p_id, v_unid, v_anuncio, v_marca, v_modelo, v_arm, v_cor, v_cond, v_imei, v_bat, v_valor);
    end if;
    v_troca := v_troca + v_valor;
  end loop;

  -- Pagamento do que sobra depois da troca (ou a diferença que a loja paga ao cliente)
  v_receber := v_venda - v_troca;
  if jsonb_typeof(p_dados -> 'pagamentos') = 'array' then
    if jsonb_array_length(p_dados -> 'pagamentos') > 4 then
      raise exception 'No máximo 4 formas de pagamento.';
    end if;
    for it in select value from jsonb_array_elements(p_dados -> 'pagamentos') loop
      v_valor := public.valor_reais(it -> 'valor');
      if v_valor is null or v_valor <= 0 then
        continue;
      end if;
      if coalesce(length(btrim(it ->> 'forma')), 0) not between 1 and 50 then
        raise exception 'Informe a forma de cada pagamento.';
      end if;
      declare
        v_tx  numeric := coalesce(public.valor_reais(it -> 'valor_taxa'), 0);
        v_par integer := coalesce(nullif(it ->> 'parcelas', '')::integer, 1);
        v_pct numeric := coalesce(public.valor_reais(it -> 'taxa_percentual'), 0);
        v_rep numeric := coalesce(public.valor_reais(it -> 'taxa_repassada'), 0);
      begin
        if v_tx < 0 or v_tx > v_valor or v_par < 1 or v_par > 24 or v_pct < 0 or v_pct > 100
           or v_rep < 0 or v_rep > v_valor or (v_rep > 0 and v_tx > 0) then
          raise exception 'Taxa ou parcelas inválidas no pagamento.';
        end if;
        v_pagos := v_pagos + v_valor;
        v_taxas := v_taxas + v_tx;
        v_formas := v_formas || (btrim(it ->> 'forma') || case when v_par > 1 then format(' (%sx)', v_par) else '' end);
        v_pags := v_pags || jsonb_build_object(
          'forma', btrim(it ->> 'forma'), 'valor', v_valor, 'parcelas', v_par, 'taxa_percentual', v_pct,
          'valor_taxa', v_tx, 'valor_liquido', v_valor - v_tx, 'taxa_repassada', v_rep,
          'maquininha', left(nullif(btrim(it ->> 'maquininha'), ''), 60));
      end;
    end loop;
  end if;

  if v_receber > 0 then
    if abs(v_pagos - v_receber) > 0.01 then
      raise exception 'Os pagamentos (R$ %) precisam somar o valor a receber (R$ %).', to_char(v_pagos, 'FM999999990.00'), to_char(v_receber, 'FM999999990.00');
    end if;
  elsif v_pagos > 0 then
    raise exception 'A troca cobre o valor da venda: não há pagamento a receber.';
  else
    v_forma_dif := left(nullif(btrim(p_dados ->> 'forma_diferenca'), ''), 50);
    if v_receber < 0 and v_forma_dif is null then
      raise exception 'Informe como a loja vai pagar a diferença ao cliente.';
    end if;
  end if;

  update public.vitrine_vendas
     set subtotal = v_subtotal,
         desconto = v_desconto,
         valor_venda = v_venda,
         valor_troca = v_troca,
         diferenca_cliente = greatest(0, -v_receber),
         forma_diferenca = v_forma_dif,
         pagamentos = v_pags,
         forma_pagamento = left(nullif(array_to_string(v_formas, ' + '), ''), 120),
         valor_taxas = v_taxas,
         valor_liquido = v_venda - v_taxas,
         custo_aparelhos = v_custo,
         custos_extras = v_extras_j,
         valor_custos_extras = v_extras
   where id_venda = p_id;
  return v_fotos;
end;
$$;
-- Só é chamada de dentro de registrar_venda_vitrine() e editar_venda_vitrine()
revoke all on function public.aplicar_venda_vitrine(uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
