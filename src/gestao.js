import { DB } from './firebase.js';
import { escapeHtml, escapeAttr, setOptions } from './utils.js';

let calMes = new Date().getMonth();
let calAno = new Date().getFullYear();
let relFuncionariosSelected = [];
let relImagensSelecionadas = [];
let etapaFuncionariosSelected = [];
let agendamentoArrastandoId = null;
let agendamentoObraContextId = '';
let detalheDiaAtual = '';

window.agendamentos = window.agendamentos || [];
window.funcionarios = window.funcionarios || [];
window.relatorios = window.relatorios || [];

function garantirArrayGlobal(nome) {
  const interno = '_' + nome;
  if (!Object.getOwnPropertyDescriptor(window, nome)?.get) {
    window[interno] = window[nome] || [];
    Object.defineProperty(window, nome, {
      get() { return this[interno] || []; },
      set(v) { this[interno] = Array.isArray(v) ? v : []; },
      configurable: true
    });
  }
}

garantirArrayGlobal('agendamentos');
garantirArrayGlobal('funcionarios');
garantirArrayGlobal('relatorios');

const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const DIAS_SEMANA = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];

function formatarData(data) {
  return data ? new Date(data + 'T12:00:00').toLocaleDateString('pt-BR') : '-';
}

function formatarHora(hora) {
  return hora ? String(hora).slice(0, 5) : '';
}

function mudarSubAba(sub, btn) {
  if (window.subModuloGestaoPermitido && !window.subModuloGestaoPermitido(sub)) {
    mostrarToast('Submodulo indisponivel para este usuario.', 'erro');
    const primeiro = window.primeiraSubAbaGestaoPermitida?.();
    if (primeiro && primeiro !== sub) {
      mudarSubAba(primeiro, document.querySelector('.gestao-sub-tab[onclick*="' + primeiro + '"]'));
    }
    return;
  }
  document.querySelectorAll('.gestao-sub-aba').forEach(a => a.classList.remove('ativo'));
  document.querySelectorAll('.gestao-sub-tab').forEach(b => b.classList.remove('ativo'));
  document.getElementById('sub-' + sub)?.classList.add('ativo');
  btn?.classList.add('ativo');
  if (sub === 'calendario') renderizarCalendario();
  if (sub === 'funcionarios') renderizarFuncionarios();
  if (sub === 'relatorios') renderizarRelatorios();
  if (sub === 'insumos') { window.popularSelectFuncionariosIns?.(); window.renderizarInsumos?.(); }
  if (sub === 'obras') window.renderizarObras?.();
}

function getEventosDia(dataStr) {
  return agendamentos.filter(a => a.data === dataStr).sort((a, b) => (a.hora || '').localeCompare(b.hora || ''));
}

function isEtapaObra(ag) {
  return ag?.tipo === 'etapa_obra';
}

function iniciarArrasteAgendamento(event, id) {
  agendamentoArrastandoId = id;
  document.body.classList.add('arrastando-agendamento');
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', id);
}

function finalizarArrasteAgendamento() {
  agendamentoArrastandoId = null;
  document.body.classList.remove('arrastando-agendamento');
  document.querySelectorAll('.cal-celula.drop-hover').forEach(el => el.classList.remove('drop-hover'));
}

function conflitoAgendamentoHorario(id, novaData) {
  const ag = agendamentos.find(a => a.id === id);
  if (!ag?.hora) return false;
  return agendamentos.some(a => a.id !== id && a.data === novaData && a.hora === ag.hora);
}

function pedirNovaHoraAgendamento(id, novaData) {
  const ag = agendamentos.find(a => a.id === id);
  if (!ag) return;
  mostrarToast('Já existe um agendamento nesta data e horário. Escolha outra hora.', 'erro');
  fecharDetalheDia();
  abrirModalAgendamento(id);
  document.getElementById('agend-data').value = novaData;
  document.getElementById('agend-hora').value = '';
  setTimeout(() => document.getElementById('agend-hora')?.focus(), 80);
}

async function marcarAgendamentoCumprido(id, cumprido) {
  const ag = agendamentos.find(item => item.id === id);
  if (!ag || isEtapaObra(ag)) return;
  const valorAnterior = Boolean(ag.cumprido);
  ag.cumprido = Boolean(cumprido);
  try {
    await DB.salvarAgendamento({ cumprido: ag.cumprido }, id);
    if (detalheDiaAtual) {
      const dia = Number(detalheDiaAtual.slice(-2));
      abrirDiaDetalhe(detalheDiaAtual, dia);
    }
    renderizarCalendario();
    mostrarToast(ag.cumprido ? 'Agendamento marcado como cumprido.' : 'Agendamento reaberto.', 'sucesso');
  } catch (err) {
    console.error(err);
    ag.cumprido = valorAnterior;
    if (detalheDiaAtual) abrirDiaDetalhe(detalheDiaAtual, Number(detalheDiaAtual.slice(-2)));
    mostrarToast('Erro ao atualizar o agendamento.', 'erro');
  }
}

async function moverAgendamentoParaDia(id, novaData) {
  const ag = agendamentos.find(a => a.id === id);
  if (!ag || ag.data === novaData) return;

  if (conflitoAgendamentoHorario(id, novaData)) {
    pedirNovaHoraAgendamento(id, novaData);
    return;
  }

  try {
    await DB.salvarAgendamento({ data: novaData }, id);
    ag.data = novaData;
    fecharDetalheDia();
    renderizarCalendario();
    mostrarToast('Agendamento movido.', 'sucesso');
  } catch (err) {
    console.error(err);
    mostrarToast('Erro ao mover agendamento.', 'erro');
  }
}

function prepararDropDia(el, dataStr) {
  el.addEventListener('dragover', (event) => {
    if (!agendamentoArrastandoId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    el.classList.add('drop-hover');
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop-hover'));
  el.addEventListener('drop', async (event) => {
    if (!agendamentoArrastandoId) return;
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain') || agendamentoArrastandoId;
    finalizarArrasteAgendamento();
    await moverAgendamentoParaDia(id, dataStr);
  });
}

function renderizarCalendario() {
  const label = document.getElementById('cal-mes-label');
  const grid = document.getElementById('cal-grid');
  if (!label || !grid) return;
  label.textContent = `${MESES[calMes]} ${calAno}`;
  grid.innerHTML = '';

  DIAS_SEMANA.forEach(d => {
    const el = document.createElement('div');
    el.className = 'cal-dia-semana';
    el.textContent = d;
    grid.appendChild(el);
  });

  const primeiroDia = new Date(calAno, calMes, 1).getDay();
  const totalDias = new Date(calAno, calMes + 1, 0).getDate();
  const hoje = new Date();

  for (let i = 0; i < primeiroDia; i++) {
    const vazio = document.createElement('div');
    vazio.className = 'cal-celula vazia';
    grid.appendChild(vazio);
  }

  for (let dia = 1; dia <= totalDias; dia++) {
    const dataStr = `${calAno}-${String(calMes + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
    const el = document.createElement('div');
    el.className = 'cal-celula';
    prepararDropDia(el, dataStr);
    if (dia === hoje.getDate() && calMes === hoje.getMonth() && calAno === hoje.getFullYear()) el.classList.add('hoje');
    el.innerHTML = `<span class="cal-num">${dia}</span>`;

    const eventos = getEventosDia(dataStr);
    const relDia = relatorios.filter(r => r.data === dataStr);
    const insDia = (window.insumos || []).filter(i => i.data === dataStr);

    eventos.slice(0, 2).forEach(ev => {
      const badge = document.createElement('div');
      badge.className = `cal-evento ${isEtapaObra(ev) ? 'etapa' : 'agendamento'}`;
      badge.draggable = true;
      badge.dataset.agendamentoId = ev.id;
      badge.textContent = `${formatarHora(ev.hora) ? formatarHora(ev.hora) + ' ' : ''}${isEtapaObra(ev) ? 'Etapa: ' : ''}${ev.cliente || ev.titulo || 'Agendamento'}`;
      badge.addEventListener('dragstart', (event) => iniciarArrasteAgendamento(event, ev.id));
      badge.addEventListener('dragend', finalizarArrasteAgendamento);
      el.appendChild(badge);
    });
    relDia.slice(0, 1).forEach(rel => {
      const badge = document.createElement('div');
      badge.className = 'cal-evento relatorio';
      badge.textContent = rel.obra || 'Relatório';
      el.appendChild(badge);
    });
    insDia.slice(0, 1).forEach(ins => {
      const badge = document.createElement('div');
      badge.className = 'cal-evento insumo';
      badge.textContent = ins.descricao || ins.tipo || 'Insumo';
      el.appendChild(badge);
    });

    const totalEventos = eventos.length + relDia.length + insDia.length;
    if (totalEventos > 0) {
      const indicadores = document.createElement('div');
      indicadores.className = 'cal-indicadores';
      const pontos = [
        ...eventos.map(ev => isEtapaObra(ev) ? 'etapa' : 'agendamento'),
        ...relDia.map(() => 'relatorio'),
        ...insDia.map(() => 'insumo')
      ].slice(0, 5);
      pontos.forEach(tipo => {
        const ponto = document.createElement('span');
        ponto.className = `cal-ponto ${tipo}`;
        indicadores.appendChild(ponto);
      });
      if (totalEventos > 5) {
        const extra = document.createElement('span');
        extra.className = 'cal-ponto-extra';
        extra.textContent = `+${totalEventos - 5}`;
        indicadores.appendChild(extra);
      }
      el.appendChild(indicadores);
    }
    if (totalEventos > 3) {
      const more = document.createElement('div');
      more.className = 'cal-mais';
      more.textContent = `+${totalEventos - 3}`;
      el.appendChild(more);
    }
    el.addEventListener('click', () => abrirDiaDetalhe(dataStr, dia));
    grid.appendChild(el);
  }
}

function calAnterior() { calMes--; if (calMes < 0) { calMes = 11; calAno--; } renderizarCalendario(); }
function calProximo() { calMes++; if (calMes > 11) { calMes = 0; calAno++; } renderizarCalendario(); }
function calHoje() { const h = new Date(); calMes = h.getMonth(); calAno = h.getFullYear(); renderizarCalendario(); }

function abrirDiaDetalhe(dataStr, dia) {
  detalheDiaAtual = dataStr;
  const eventos = getEventosDia(dataStr);
  const etapas = eventos.filter(isEtapaObra);
  const agsComuns = eventos.filter(ev => !isEtapaObra(ev));
  const rels = relatorios.filter(r => r.data === dataStr);
  const ins = (window.insumos || []).filter(i => i.data === dataStr);
  let html = `<div class="detalhe-data-topo">
    <div class="detalhe-data-titulo">${dia} de ${escapeHtml(MESES[calMes])}, ${calAno}</div>
    <span class="tooltip-wrap tooltip-agenda-dia" data-tooltip="Visualize completamente qualquer tipo de evento registrado na agenda geral. Também é possível clicar e arrastar um compromisso ou evento para outra data, reagendando automaticamente.">
      <button type="button" class="manual-save-help-btn" aria-label="Ajuda sobre eventos da agenda">?</button>
    </span>
  </div>`;
  if (!eventos.length && !rels.length && !ins.length) html += '<p class="detalhe-vazio">Nenhum evento neste dia.</p>';

  if (agsComuns.length) {
    html += '<div class="detalhe-secao-label">Agendamentos</div>';
    agsComuns.forEach(ev => {
      const func = funcionarios.find(f => f.id === ev.funcionarioId);
      html += `<div class="detalhe-item agend ${ev.cumprido ? 'cumprido' : ''} agendamento-draggable" draggable="true" ondragstart="iniciarArrasteAgendamento(event, '${escapeAttr(ev.id)}')" ondragend="finalizarArrasteAgendamento()">
        <div class="detalhe-item-titulo">${escapeHtml(ev.cliente || ev.titulo || '')}</div>
        <div class="detalhe-item-meta">${formatarHora(ev.hora) ? 'Hora: ' + escapeHtml(formatarHora(ev.hora)) + ' · ' : ''}${func ? 'Funcionário: ' + escapeHtml(func.nome) : ''}</div>
        ${ev.local ? `<div class="detalhe-item-meta">Local: ${escapeHtml(ev.local)}</div>` : ''}
        ${ev.obs ? `<div class="detalhe-item-obs">${escapeHtml(ev.obs)}</div>` : ''}
        <label class="agendamento-cumprido"><input type="checkbox" ${ev.cumprido ? 'checked' : ''} onchange="marcarAgendamentoCumprido('${escapeAttr(ev.id)}', this.checked)"> Cumprido</label>
        <div class="detalhe-item-acoes"><button class="btn-mini editar" onclick="editarAgendamento('${escapeAttr(ev.id)}')">Editar</button><button class="btn-mini excluir" onclick="excluirAgendamento('${escapeAttr(ev.id)}')">Excluir</button></div>
      </div>`;
    });
  }

  if (etapas.length) {
    html += '<div class="detalhe-secao-label">Etapas / Cronograma</div>';
    etapas.forEach(ev => {
      const obra = (window.obras || []).find(o => o.id === ev.obraId);
      html += `<div class="detalhe-item etapa agendamento-draggable" draggable="true" ondragstart="iniciarArrasteAgendamento(event, '${escapeAttr(ev.id)}')" ondragend="finalizarArrasteAgendamento()">
        <div class="detalhe-item-titulo">${escapeHtml(ev.cliente || 'Etapa de obra')}</div>
        <div class="detalhe-item-meta">${formatarHora(ev.hora) ? 'Hora: ' + escapeHtml(formatarHora(ev.hora)) + ' · ' : ''}${obra ? 'Obra: ' + escapeHtml(obra.nome) : 'Obra vinculada'}</div>
        ${ev.funcionariosNomes ? `<div class="detalhe-item-meta">Funcionários: ${escapeHtml(ev.funcionariosNomes)}</div>` : ''}
        ${ev.local ? `<div class="detalhe-item-meta">Local: ${escapeHtml(ev.local)}</div>` : ''}
        ${ev.obs ? `<div class="detalhe-item-obs">${escapeHtml(ev.obs)}</div>` : ''}
        <div class="detalhe-item-acoes"><button class="btn-mini editar" onclick="editarAgendamento('${escapeAttr(ev.id)}')">Editar</button><button class="btn-mini excluir" onclick="excluirAgendamento('${escapeAttr(ev.id)}')">Excluir</button></div>
      </div>`;
    });
  }

  if (rels.length) {
    html += '<div class="detalhe-secao-label">Relatórios de Obra</div>';
    rels.forEach(rel => {
      html += `<div class="detalhe-item relat">
        <div class="detalhe-item-titulo">${escapeHtml(rel.obra || '')}</div>
        <div class="detalhe-item-meta">Funcionário(s): ${escapeHtml(rel.funcionariosNomes || rel.funcionarioNome || '-')}</div>
        <div class="detalhe-item-meta">Rendimento: <strong>${formatarMoeda(rel.rendimento || 0)}</strong></div>
        ${rel.obs ? `<div class="detalhe-item-obs">${escapeHtml(rel.obs)}</div>` : ''}
        <div class="detalhe-item-acoes"><button class="btn-mini excluir" onclick="excluirRelatorio('${escapeAttr(rel.id)}')">Excluir</button></div>
      </div>`;
    });
  }

  if (ins.length) {
    html += '<div class="detalhe-secao-label">Insumos / Despesas</div>';
    ins.forEach(i => {
      html += `<div class="detalhe-item" style="border-left-color:#7c5cbf;">
        <div class="detalhe-item-titulo">${escapeHtml(i.descricao || i.tipo || '')}</div>
        <div class="detalhe-item-meta">Valor: <strong>${formatarMoeda(i.valor || 0)}</strong></div>
        ${i.obs ? `<div class="detalhe-item-obs">${escapeHtml(i.obs)}</div>` : ''}
        <div class="detalhe-item-acoes"><button class="btn-mini excluir" onclick="confirmarExcluirInsumo('${escapeAttr(i.id)}')">Excluir</button></div>
      </div>`;
    });
  }

  document.getElementById('detalhe-corpo').innerHTML = html;
  document.getElementById('modal-detalhe-dia').classList.add('aberto');
}

function fecharDetalheDia() { document.getElementById('modal-detalhe-dia')?.classList.remove('aberto'); }

function abrirAgendamentoNoDiaSelecionado(tipo = 'agendamento') {
  const data = detalheDiaAtual || new Date().toISOString().slice(0, 10);
  fecharDetalheDia();
  abrirModalAgendamento(null, tipo);
  const inputData = document.getElementById('agend-data');
  if (inputData) inputData.value = data;
}

function popularSelectFuncionariosAgend() {
  const sel = document.getElementById('agend-funcionario');
  if (!sel) return;
  setOptions(sel, funcionarios.map(f => ({ value: f.id, label: f.nome })), { value: '', label: 'Selecione (opcional)' }, sel.value || '');
}

function popularCheckboxFuncionariosAgend() {
  const cont = document.getElementById('agend-funcionarios-check');
  if (!cont) return;
  if (!funcionarios.length) {
    cont.innerHTML = '<div style="font-size:13px;color:var(--cinza-texto)">Nenhum funcionário cadastrado.</div>';
    return;
  }
  cont.innerHTML = funcionarios.map(f => `<label class="func-check-item">
    <input type="checkbox" value="${escapeAttr(f.id)}" ${etapaFuncionariosSelected.includes(f.id) ? 'checked' : ''} onchange="toggleFuncEtapa('${escapeAttr(f.id)}', this)">
    <span>${escapeHtml(f.nome || '')}</span>
  </label>`).join('');
}

function popularSelectObrasAgend() {
  const sel = document.getElementById('agend-obra-select');
  if (!sel) return;
  const atual = agendamentoObraContextId || sel.value || '';
  setOptions(
    sel,
    (window.obras || []).map(o => ({
      value: o.id,
      label: o.nome + (o.construtora ? ' - ' + o.construtora : ''),
      dataset: { local: o.local || '', obs: o.construtora ? `Obra: ${o.nome} - ${o.construtora}` : `Obra: ${o.nome}` }
    })),
    { value: '', label: 'Selecione a obra...' },
    atual
  );
  agendamentoObraContextId = sel.value || '';
  sel.onchange = sincronizarObraAgendamento;
}

function sincronizarObraAgendamento() {
  const sel = document.getElementById('agend-obra-select');
  if (!sel) return;
  agendamentoObraContextId = sel.value || '';
  const opt = sel.options[sel.selectedIndex];
  const local = document.getElementById('agend-local');
  const obs = document.getElementById('agend-obs');
  if (local && !local.value.trim() && opt?.dataset?.local) local.value = opt.dataset.local;
  if (obs && !obs.value.trim() && opt?.dataset?.obs) obs.value = opt.dataset.obs;
}

function toggleFuncEtapa(id, cb) {
  if (cb.checked) {
    if (!etapaFuncionariosSelected.includes(id)) etapaFuncionariosSelected.push(id);
  } else {
    etapaFuncionariosSelected = etapaFuncionariosSelected.filter(v => v !== id);
  }
}

function aplicarModoAgendamento(tipo = 'agendamento') {
  const isEtapa = tipo === 'etapa_obra';
  document.getElementById('agend-tipo').value = tipo;
  document.getElementById('agend-modal-titulo').textContent = isEtapa ? 'Nova Etapa / Cronograma' : 'Novo Agendamento';
  document.getElementById('agend-cliente-label').textContent = isEtapa ? 'Descrição *' : 'Cliente / Evento *';
  document.getElementById('agend-cliente').placeholder = isEtapa ? 'Ex: Aplicação de primeira demão, vistoria, liberação de área...' : 'Nome do cliente ou descrição do evento';
  document.getElementById('agend-funcionario').closest('.campo').style.display = isEtapa ? 'none' : '';
  document.getElementById('agend-funcionarios-multi-wrap').style.display = isEtapa ? '' : 'none';
  document.getElementById('agend-obra-wrap').style.display = isEtapa ? '' : 'none';
  if (isEtapa) {
    popularSelectObrasAgend();
    popularCheckboxFuncionariosAgend();
  }
}

function abrirModalAgendamento(id = null, tipo = 'agendamento') {
  popularSelectFuncionariosAgend();
  agendamentoObraContextId = '';
  etapaFuncionariosSelected = [];
  document.getElementById('agend-id-edit').value = id || '';
  document.getElementById('agend-cliente').value = '';
  document.getElementById('agend-data').value = new Date().toISOString().split('T')[0];
  document.getElementById('agend-hora').value = '';
  document.getElementById('agend-local').value = '';
  document.getElementById('agend-obs').value = '';
  document.getElementById('agend-funcionario').value = '';
  aplicarModoAgendamento(tipo);
  if (id) {
    const ag = agendamentos.find(a => a.id === id);
    if (ag) {
      aplicarModoAgendamento(ag.tipo || 'agendamento');
      document.getElementById('agend-cliente').value = ag.cliente || '';
      document.getElementById('agend-data').value = ag.data || '';
      document.getElementById('agend-hora').value = ag.hora || '';
      document.getElementById('agend-local').value = ag.local || '';
      document.getElementById('agend-obs').value = ag.obs || '';
      document.getElementById('agend-funcionario').value = ag.funcionarioId || '';
      etapaFuncionariosSelected = Array.isArray(ag.funcionariosIds) ? [...ag.funcionariosIds] : (ag.funcionarioId ? [ag.funcionarioId] : []);
      agendamentoObraContextId = ag.obraId || '';
      popularSelectObrasAgend();
      popularCheckboxFuncionariosAgend();
    }
  }
  document.getElementById('modal-agendamento').classList.add('aberto');
}

function fecharModalAgendamento() { document.getElementById('modal-agendamento')?.classList.remove('aberto'); }

function editarAgendamento(id) {
  fecharDetalheDia();
  abrirModalAgendamento(id);
}

async function salvarAgendamento() {
  const cliente = document.getElementById('agend-cliente').value.trim();
  const data = document.getElementById('agend-data').value;
  const hora = document.getElementById('agend-hora')?.value || '';
  const local = document.getElementById('agend-local').value.trim();
  const obs = document.getElementById('agend-obs').value.trim();
  const funcionarioId = document.getElementById('agend-funcionario').value;
  const tipo = document.getElementById('agend-tipo')?.value || 'agendamento';
  const idEdit = document.getElementById('agend-id-edit').value;
  const obraIdSelecionada = tipo === 'etapa_obra' ? (document.getElementById('agend-obra-select')?.value || '') : (agendamentoObraContextId || '');
  if (!cliente || !data) { mostrarToast(tipo === 'etapa_obra' ? 'Informe descrição e data.' : 'Informe cliente e data.', 'erro'); return; }
  if (tipo === 'etapa_obra' && !obraIdSelecionada) {
    mostrarToast('Selecione a obra desta etapa/cronograma.', 'erro');
    document.getElementById('agend-obra-select')?.focus();
    return;
  }
  if (hora && agendamentos.some(a => a.id !== idEdit && a.data === data && a.hora === hora)) {
    mostrarToast('Já existe um agendamento nesta data e horário. Escolha outra hora.', 'erro');
    document.getElementById('agend-hora')?.focus();
    return;
  }
  const funcionariosIds = tipo === 'etapa_obra' ? [...etapaFuncionariosSelected] : (funcionarioId ? [funcionarioId] : []);
  const funcionariosNomes = funcionariosIds.map(id => funcionarios.find(f => f.id === id)?.nome).filter(Boolean).join(', ');
  const dados = {
    cliente,
    data,
    hora,
    local,
    obs,
    tipo,
    funcionarioId: tipo === 'etapa_obra' ? (funcionariosIds[0] || '') : funcionarioId,
    funcionariosIds,
    funcionariosNomes,
    obraId: obraIdSelecionada
  };
  try {
    if (idEdit) {
      await DB.salvarAgendamento(dados, idEdit);
      const idx = agendamentos.findIndex(a => a.id === idEdit);
      if (idx >= 0) agendamentos[idx] = { ...agendamentos[idx], ...dados };
      mostrarToast(tipo === 'etapa_obra' ? 'Etapa atualizada!' : 'Agendamento atualizado!', 'sucesso');
    } else {
      const newId = await DB.salvarAgendamento(dados);
      agendamentos.push({ id: newId, ...dados });
      mostrarToast(tipo === 'etapa_obra' ? 'Etapa salva!' : 'Agendamento salvo!', 'sucesso');
    }
    fecharModalAgendamento();
    renderizarCalendario();
    window.renderizarObras?.();
  } catch (err) {
    console.error(err);
    mostrarToast('Erro ao salvar agendamento.', 'erro');
  }
}
async function excluirAgendamento(id) {
  try {
    await DB.excluirAgendamento(id);
    agendamentos = agendamentos.filter(a => a.id !== id);
    fecharDetalheDia();
    renderizarCalendario();
    mostrarToast('Agendamento removido.', '');
  } catch { mostrarToast('Erro ao excluir agendamento.', 'erro'); }
}

function renderizarFuncionarios() {
  const cont = document.getElementById('func-lista');
  if (!cont) return;
  if (!funcionarios.length) {
    cont.innerHTML = '<div class="hist-vazio"><div class="icone"></div><p>Nenhum funcionário cadastrado.</p></div>';
    return;
  }
  cont.innerHTML = funcionarios.map(f => {
    const admFmt = formatarData(f.admissao);
    const status = f.status === 'inativo' || f.ativo === false ? '<span class="func-tipo-badge" style="background:#fff0e8;color:#c2410c">Inativo</span>' : '';
    return `<div class="func-card">
      <div>
        <div class="func-card-nome">${escapeHtml(f.nome || '')}</div>
        <div class="func-card-meta"><span class="func-tipo-badge">${escapeHtml(f.tipoSalario || 'Custo Mensal')}</span> ${f.salario ? formatarMoeda(f.salario) : ''} ${status}</div>
        <div class="func-card-meta">Admissão: ${escapeHtml(admFmt)}</div>
        ${f.dataDemissao ? `<div class="func-card-meta">Demissão/Rescisão: ${escapeHtml(formatarData(f.dataDemissao))}</div>` : ''}
        ${f.telefone ? `<div class="func-card-meta">${escapeHtml(f.telefone)}</div>` : ''}
      </div>
      <div class="func-card-acoes">
        <button class="btn-mini editar" onclick="editarFuncionario('${escapeAttr(f.id)}')">Editar</button>
        <button class="btn-mini excluir" onclick="confirmarExcluirFuncionario('${escapeAttr(f.id)}')">Excluir</button>
      </div>
    </div>`;
  }).join('');
}

function setDiasTrabalhadosFuncionarioModal(map = {}) {
  let hidden = document.getElementById('func-dias-trabalhados');
  if (!hidden) {
    hidden = document.createElement('input');
    hidden.type = 'hidden';
    hidden.id = 'func-dias-trabalhados';
    document.getElementById('modal-funcionario')?.appendChild(hidden);
  }
  hidden.value = JSON.stringify(map || {});
}

function aplicarExtrasFuncionarioModal(func = null) {
  const status = func?.status || (func?.ativo === false ? 'inativo' : 'ativo');
  const dataDemissao = func?.dataDemissao || func?.dataRescisao || '';
  window.setStatusFuncionario?.(status, dataDemissao);
  setDiasTrabalhadosFuncionarioModal(func?.diasTrabalhados || {});
  window.atualizarVisibilidadeCalendarioDiaria?.();
}

function abrirModalFuncionario(id = null) {
  document.getElementById('modal-func-titulo').textContent = id ? 'Editar Funcionário' : 'Novo Funcionário';
  document.getElementById('func-id-edit').value = id || '';
  document.getElementById('func-nome').value = '';
  document.getElementById('func-admissao').value = '';
  document.getElementById('func-salario').value = '';
  document.getElementById('func-tipo-salario').value = 'Custo Mensal';
  document.getElementById('func-telefone').value = '';
  aplicarExtrasFuncionarioModal(null);
  if (id) {
    const f = funcionarios.find(x => x.id === id);
    if (f) {
      document.getElementById('func-nome').value = f.nome || '';
      document.getElementById('func-admissao').value = f.admissao || '';
      document.getElementById('func-salario').value = f.salario || '';
      document.getElementById('func-tipo-salario').value = f.tipoSalario || 'Custo Mensal';
      document.getElementById('func-telefone').value = f.telefone || '';
      aplicarExtrasFuncionarioModal(f);
    }
  }
  document.getElementById('modal-funcionario').classList.add('aberto');
}

function fecharModalFuncionario() { document.getElementById('modal-funcionario')?.classList.remove('aberto'); }
function editarFuncionario(id) { abrirModalFuncionario(id); }

function coletarDadosExtrasFuncionario() {
  const status = document.getElementById('func-status')?.value === 'inativo' ? 'inativo' : 'ativo';
  const dataDemissao = status === 'inativo' ? (document.getElementById('func-demissao')?.value || '') : '';
  let diasTrabalhados = {};
  try { diasTrabalhados = JSON.parse(document.getElementById('func-dias-trabalhados')?.value || '{}') || {}; } catch {}
  return { status, ativo: status === 'ativo', dataDemissao, dataRescisao: dataDemissao, diasTrabalhados };
}

async function salvarFuncionario() {
  const nome = document.getElementById('func-nome').value.trim();
  const admissao = document.getElementById('func-admissao').value;
  const salario = parseFloat(document.getElementById('func-salario').value) || 0;
  const tipoSalario = document.getElementById('func-tipo-salario').value;
  const telefone = document.getElementById('func-telefone').value.trim();
  const idEdit = document.getElementById('func-id-edit').value;
  if (!nome) { mostrarToast('Informe o nome do funcionário.', 'erro'); return; }
  const dados = { nome, admissao, salario, tipoSalario, telefone, ...coletarDadosExtrasFuncionario() };
  try {
    if (idEdit) {
      await DB.salvarFuncionario(dados, idEdit);
      const idx = funcionarios.findIndex(f => f.id === idEdit);
      if (idx >= 0) funcionarios[idx] = { ...funcionarios[idx], ...dados };
      mostrarToast('Funcionário atualizado!', 'sucesso');
    } else {
      const newId = await DB.salvarFuncionario(dados);
      funcionarios.push({ id: newId, ...dados });
      mostrarToast('Funcionário cadastrado!', 'sucesso');
    }
    fecharModalFuncionario();
    renderizarFuncionarios();
    popularSelectFuncionariosRel();
    popularSelectFuncionariosAgend();
    window.popularSelectFuncionariosIns?.();
    window.renderizarFluxoFinanceiro?.();
  } catch (err) {
    console.error(err);
    mostrarToast('Erro ao salvar funcionário.', 'erro');
  }
}

function confirmarExcluirFuncionario(id) {
  const f = funcionarios.find(x => x.id === id);
  abrirModal('Excluir Funcionário', `Excluir "${f?.nome || ''}"? Esta ação não pode ser desfeita.`, async () => {
    try {
      await DB.excluirFuncionario(id);
      funcionarios = funcionarios.filter(x => x.id !== id);
      renderizarFuncionarios();
      popularSelectFuncionariosRel();
      mostrarToast('Funcionário removido.', '');
    } catch { mostrarToast('Erro ao excluir funcionário.', 'erro'); }
  });
}

function popularSelectFuncionariosRel() {
  ['rel-funcionario', 'filtro-rel-func', 'agend-funcionario'].forEach(selId => {
    const sel = document.getElementById(selId);
    if (!sel) return;
    const atual = sel.value;
    const placeholder = selId === 'filtro-rel-func' ? { value: '', label: 'Todos os funcionários' } : selId === 'agend-funcionario' ? { value: '', label: 'Selecione (opcional)' } : { value: '', label: 'Selecione o funcionário' };
    setOptions(sel, funcionarios.map(f => ({ value: f.id, label: f.nome })), placeholder, atual);
  });
  popularCheckboxFuncionariosRel();
}

function popularCheckboxFuncionariosRel() {
  const cont = document.getElementById('rel-funcionarios-check');
  if (!cont) return;
  if (!funcionarios.length) { cont.innerHTML = '<div style="font-size:13px;color:var(--cinza-texto)">Nenhum funcionário cadastrado.</div>'; return; }
  cont.innerHTML = funcionarios.map(f => `<label class="func-check-item"><input type="checkbox" value="${escapeAttr(f.id)}" ${relFuncionariosSelected.includes(f.id) ? 'checked' : ''} onchange="toggleFuncRel(this)"><span>${escapeHtml(f.nome)}</span></label>`).join('');
}

function toggleFuncRel(cb) {
  if (cb.checked) { if (!relFuncionariosSelected.includes(cb.value)) relFuncionariosSelected.push(cb.value); }
  else relFuncionariosSelected = relFuncionariosSelected.filter(id => id !== cb.value);
}

function popularSelectObrasRel() {
  const sel = document.getElementById('rel-obra-select');
  if (!sel) return;
  const atual = sel.value;
  setOptions(sel, (window.obras || []).map(o => ({ value: o.id, label: o.nome + (o.construtora ? ' - ' + o.construtora : ''), dataset: { nome: o.nome } })), { value: '', label: 'Digitar manualmente...' }, atual);
  sincronizarObraTexto();
}

function sincronizarObraTexto() {
  const sel = document.getElementById('rel-obra-select');
  const input = document.getElementById('rel-obra');
  const wrap = document.getElementById('rel-obra-manual-wrap');
  if (!sel || !input) return;
  const opt = sel.options[sel.selectedIndex];
  if (opt?.dataset?.nome) { input.value = opt.dataset.nome; input.style.display = 'none'; if (wrap) wrap.style.display = 'none'; }
  else { input.style.display = ''; if (wrap) wrap.style.display = ''; }
}

function renderizarRelatorios() { aplicarFiltrosRelatorio(); }

function relatorioTemFuncionario(rel, funcionarioId) {
  if (!funcionarioId) return true;
  if (Array.isArray(rel.funcionariosIds) && rel.funcionariosIds.includes(funcionarioId)) return true;
  return rel.funcionarioId === funcionarioId;
}

function normalizarImagensRelatorio(rel) {
  return Array.isArray(rel?.imagens) ? rel.imagens.filter(img => img && (img.url || img.src)) : [];
}

function renderizarImagensRelatorioModal() {
  const cont = document.getElementById('rel-imagens-preview');
  if (!cont) return;
  if (!relImagensSelecionadas.length) {
    cont.innerHTML = '<div class="rel-imagens-vazio">Nenhuma imagem adicionada.</div>';
    return;
  }
  cont.innerHTML = relImagensSelecionadas.map((img, index) => `
    <div class="rel-imagem-thumb ${img.status === 'pending' ? 'enviando' : ''}">
      <img src="${escapeAttr(img.preview || img.url || img.src || '')}" alt="${escapeAttr(img.nome || 'Imagem do relatório')}">
      <button type="button" title="Remover imagem" onclick="removerImagemRelatorio(${index})">&times;</button>
      ${img.status === 'pending' ? '<span>Enviando...</span>' : ''}
      ${img.status === 'error' ? '<span class="erro">Falhou</span>' : ''}
    </div>
  `).join('');
}

function removerImagemRelatorio(index) {
  relImagensSelecionadas.splice(index, 1);
  renderizarImagensRelatorioModal();
}

function arquivoParaPreview(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = e => resolve(e.target.result || '');
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}

function compactarImagemRelatorio(src, larguraOriginal = 0, alturaOriginal = 0) {
  return new Promise(resolve => {
    if (!src || !String(src).startsWith('data:image/')) {
      resolve(src || '');
      return;
    }
    const img = new Image();
    img.onload = () => {
      try {
        const larguraBase = Number(larguraOriginal) || img.naturalWidth || img.width || 0;
        const alturaBase = Number(alturaOriginal) || img.naturalHeight || img.height || 0;
        if (!larguraBase || !alturaBase) {
          resolve(src);
          return;
        }
        const maxLado = 900;
        const escala = Math.min(1, maxLado / Math.max(larguraBase, alturaBase));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(larguraBase * escala));
        canvas.height = Math.max(1, Math.round(alturaBase * escala));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let qualidade = 0.78;
        let dataUrl = canvas.toDataURL('image/jpeg', qualidade);
        while (dataUrl.length > 180000 && qualidade > 0.32) {
          qualidade -= 0.08;
          dataUrl = canvas.toDataURL('image/jpeg', qualidade);
        }
        resolve(dataUrl);
      } catch (err) {
        console.error('Erro ao compactar imagem do relatório:', err);
        resolve(src);
      }
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

function carregarDimensoesImagem(src) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve({ largura: img.naturalWidth || img.width || 0, altura: img.naturalHeight || img.height || 0 });
    img.onerror = () => resolve({ largura: 0, altura: 0 });
    img.src = src;
  });
}

function promiseComTimeout(promise, ms, mensagem = 'Tempo limite excedido.') {
  return Promise.race([
    promise,
    new Promise((_, reject) => window.setTimeout(() => reject(new Error(mensagem)), ms))
  ]);
}

async function handleImagensRelatorio(input) {
  const arquivos = Array.from(input?.files || []);
  input.value = '';
  if (!arquivos.length) return;
  const tarefas = arquivos.map(async (file) => {
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      mostrarToast('Use apenas imagens PNG ou JPEG.', 'erro');
      return;
    }
    const preview = await arquivoParaPreview(file);
    const dimensoes = await carregarDimensoesImagem(preview);
    const fallbackSrc = await compactarImagemRelatorio(preview, dimensoes.largura, dimensoes.altura);
    const item = {
      nome: file.name,
      tipo: file.type,
      tamanho: file.size,
      preview,
      src: fallbackSrc || preview,
      status: 'pending'
    };
    relImagensSelecionadas.push(item);
    renderizarImagensRelatorioModal();
    try {
      const uploaded = await promiseComTimeout(
        DB.salvarImagemRelatorioArquivo(file),
        25000,
        'Tempo limite ao enviar imagem do relatório.'
      );
      item.url = uploaded.url;
      item.path = uploaded.path;
      item.status = 'done';
    } catch (err) {
      console.error('Erro ao enviar imagem do relatório:', err);
      item.status = 'done';
      mostrarToast('Imagem adicionada com salvamento local. O envio ao Storage falhou, mas o relatório pode ser salvo.', 'sucesso');
    }
    renderizarImagensRelatorioModal();
  });
  await Promise.allSettled(tarefas);
}

function relatorioTemImagemPendente() {
  return relImagensSelecionadas.some(img => img.status === 'pending' && !img.url && !img.src);
}

function relatorioTemImagemComErro() {
  return relImagensSelecionadas.some(img => img.status === 'error' || (!img.url && !img.src));
}

function obterImagensRelatorioParaSalvar() {
  return relImagensSelecionadas
    .filter(img => img.url || img.src)
    .map(img => ({
      url: img.url || img.src,
      path: img.path || '',
      nome: img.nome || '',
      tipo: img.tipo || '',
      tamanho: img.tamanho || 0
    }));
}

function getRelatorioPorId(id) {
  return relatorios.find(r => r.id === id) || null;
}

function renderizarGaleriaResumoRelatorio(rel) {
  const imgs = normalizarImagensRelatorio(rel);
  if (!imgs.length) return '<div class="rel-resumo-vazio">Nenhuma imagem enviada para este relatório.</div>';
  return `<div class="rel-resumo-galeria">${imgs.map((img, index) => `
    <figure>
      <img src="${escapeAttr(img.url || img.src)}" alt="${escapeAttr(img.nome || 'Imagem do relatório')}">
      <button type="button" title="Remover imagem" onclick="removerImagemResumoRelatorio('${escapeAttr(rel.id)}', ${index})">&times;</button>
    </figure>
  `).join('')}</div>`;
}

function abrirResumoRelatorio(id) {
  const rel = getRelatorioPorId(id);
  if (!rel) { mostrarToast('Relatório não encontrado.', 'erro'); return; }
  fecharResumoRelatorio();
  const overlay = document.createElement('div');
  overlay.id = 'modal-resumo-relatorio';
  overlay.className = 'modal-overlay aberto';
  overlay.innerHTML = `<div class="modal-gestao rel-resumo-modal">
    <div class="rel-resumo-topo">
      <div>
        <h3>Resumo do Relatório</h3>
        <strong>${escapeHtml(rel.obra || 'Relatório de obra')}</strong>
      </div>
      <button type="button" class="rel-resumo-fechar" onclick="fecharResumoRelatorio()">&times;</button>
    </div>
    <div class="rel-resumo-info">
      <div><span>Data</span><strong>${escapeHtml(formatarData(rel.data))}</strong></div>
      <div><span>Funcionários</span><strong>${escapeHtml(rel.funcionariosNomes || rel.funcionarioNome || '-')}</strong></div>
      <div><span>Rendimento</span><strong>${formatarMoeda(rel.rendimento || 0)}</strong></div>
    </div>
    ${rel.obs ? `<div class="rel-resumo-obs"><span>Observações</span><p>${escapeHtml(rel.obs)}</p></div>` : ''}
    <div class="rel-resumo-imagens-head">
      <h4>Imagens do relatório</h4>
      <button type="button" class="btn-secundario" onclick="document.getElementById('rel-resumo-input').click()">+ Adicionar Imagens</button>
      <input type="file" id="rel-resumo-input" accept="image/png,image/jpeg" multiple style="display:none" onchange="handleImagensResumoRelatorio('${escapeAttr(rel.id)}', this)">
    </div>
    <div id="rel-resumo-imagens">${renderizarGaleriaResumoRelatorio(rel)}</div>
    <div class="modal-acoes">
      <button type="button" class="btn-secundario" onclick="editarRelatorio('${escapeAttr(rel.id)}')">Editar Relatório</button>
      <button type="button" class="btn-primario" onclick="fecharResumoRelatorio()">Fechar</button>
    </div>
  </div>`;
  overlay.addEventListener('click', ev => { if (ev.target === overlay) fecharResumoRelatorio(); });
  document.body.appendChild(overlay);
}

function fecharResumoRelatorio() {
  document.getElementById('modal-resumo-relatorio')?.remove();
}

async function persistirImagensResumoRelatorio(rel) {
  await DB.salvarRelatorio({ imagens: normalizarImagensRelatorio(rel) }, rel.id);
  renderizarRelatorios();
  renderizarCalendario();
  window.renderizarObras?.();
}

async function handleImagensResumoRelatorio(id, input) {
  const rel = getRelatorioPorId(id);
  const arquivos = Array.from(input?.files || []);
  input.value = '';
  if (!rel || !arquivos.length) return;
  const alvo = document.getElementById('rel-resumo-imagens');
  rel.imagens = normalizarImagensRelatorio(rel);
  if (alvo) alvo.innerHTML = '<div class="rel-resumo-vazio">Preparando imagens...</div>';
  const tarefas = arquivos.map(async (file) => {
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      mostrarToast('Use apenas imagens PNG ou JPEG.', 'erro');
      return;
    }
    const preview = await arquivoParaPreview(file);
    const dimensoes = await carregarDimensoesImagem(preview);
    const fallbackSrc = await compactarImagemRelatorio(preview, dimensoes.largura, dimensoes.altura);
    const item = {
      url: fallbackSrc || preview,
      src: fallbackSrc || preview,
      path: '',
      nome: file.name,
      tipo: file.type,
      tamanho: file.size
    };
    rel.imagens.push(item);
    if (alvo) alvo.innerHTML = renderizarGaleriaResumoRelatorio(rel);
    try {
      const uploaded = await promiseComTimeout(
        DB.salvarImagemRelatorioArquivo(file),
        25000,
        'Tempo limite ao enviar imagem do relatório.'
      );
      item.url = uploaded.url;
      item.src = fallbackSrc || preview;
      item.path = uploaded.path;
    } catch (err) {
      console.error('Erro ao enviar imagem do relatório:', err);
      mostrarToast('Imagem adicionada com salvamento local. O envio ao Storage falhou, mas o relatório pode ser salvo.', 'sucesso');
    }
  });
  await Promise.allSettled(tarefas);
  await persistirImagensResumoRelatorio(rel);
  abrirResumoRelatorio(id);
  mostrarToast('Imagens atualizadas.', 'sucesso');
}

async function removerImagemResumoRelatorio(id, index) {
  const rel = getRelatorioPorId(id);
  if (!rel) return;
  const imgs = normalizarImagensRelatorio(rel);
  const [removida] = imgs.splice(index, 1);
  rel.imagens = imgs;
  try {
    await persistirImagensResumoRelatorio(rel);
    if (removida?.path) await DB.excluirArquivoStorage?.(removida.path);
    abrirResumoRelatorio(id);
    mostrarToast('Imagem removida.', '');
  } catch (err) {
    console.error('Erro ao remover imagem do relatório:', err);
    mostrarToast('Erro ao remover imagem.', 'erro');
  }
}

function aplicarFiltrosRelatorio() {
  const filtroFunc = document.getElementById('filtro-rel-func')?.value || '';
  const filtroMes = document.getElementById('filtro-rel-mes')?.value || '';
  const filtroDia = document.getElementById('filtro-rel-dia')?.value || '';
  let lista = [...relatorios];
  if (filtroFunc) lista = lista.filter(r => relatorioTemFuncionario(r, filtroFunc));
  if (filtroMes) lista = lista.filter(r => r.data?.startsWith(filtroMes));
  if (filtroDia) lista = lista.filter(r => r.data === filtroDia);
  lista.sort((a, b) => (b.data || '').localeCompare(a.data || ''));
  const cont = document.getElementById('rel-lista');
  if (!cont) return;
  if (!lista.length) { cont.innerHTML = '<div class="hist-vazio"><div class="icone"></div><p>Nenhum relatório encontrado.</p></div>'; return; }
  cont.innerHTML = lista.map(rel => {
    const imgs = normalizarImagensRelatorio(rel);
    return `<div class="rel-card" role="button" tabindex="0" onclick="abrirResumoRelatorio('${escapeAttr(rel.id)}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();abrirResumoRelatorio('${escapeAttr(rel.id)}')}">
    <div class="rel-card-header"><div class="rel-card-info"><div class="rel-card-obra">${escapeHtml(rel.obra || '')}</div><div class="rel-card-meta">${escapeHtml(formatarData(rel.data))}</div><div class="rel-card-meta">${escapeHtml(rel.funcionariosNomes || rel.funcionarioNome || '-')}</div>${rel.obs ? `<div class="rel-card-obs">${escapeHtml(rel.obs)}</div>` : ''}${imgs.length ? `<div class="rel-card-imagens">${imgs.slice(0, 4).map(img => `<img src="${escapeAttr(img.url || img.src)}" alt="Imagem do relatório">`).join('')}${imgs.length > 4 ? `<span>+${imgs.length - 4}</span>` : ''}</div>` : ''}</div><div class="rel-card-valor"><div class="rel-card-valor-label">Rendimento</div><div class="rel-card-valor-num">${formatarMoeda(rel.rendimento || 0)}</div></div></div>
    <div class="rel-card-acoes"><button class="btn-mini editar" onclick="event.stopPropagation();editarRelatorio('${escapeAttr(rel.id)}')">Editar</button><button class="btn-mini excluir" onclick="event.stopPropagation();confirmarExcluirRelatorio('${escapeAttr(rel.id)}')">Excluir</button></div>
  </div>`;
  }).join('');
}

function abrirModalRelatorio(id = null) {
  popularSelectFuncionariosRel();
  popularSelectObrasRel();
  relFuncionariosSelected = [];
  relImagensSelecionadas = [];
  document.getElementById('rel-id-edit').value = id || '';
  document.getElementById('rel-obra').value = '';
  document.getElementById('rel-data').value = new Date().toISOString().split('T')[0];
  document.getElementById('rel-rendimento').value = '';
  document.getElementById('rel-obs').value = '';
  document.getElementById('rel-funcionario').value = '';
  renderizarImagensRelatorioModal();
  document.getElementById('modal-rel-titulo').textContent = id ? 'Editar Relatório' : 'Novo Relatório de Obra';
  const selObra = document.getElementById('rel-obra-select');
  if (selObra) selObra.value = '';
  if (id) {
    const rel = relatorios.find(r => r.id === id);
    if (rel) {
      document.getElementById('rel-obra').value = rel.obra || '';
      document.getElementById('rel-data').value = rel.data || '';
      document.getElementById('rel-rendimento').value = rel.rendimento || '';
      document.getElementById('rel-obs').value = rel.obs || '';
      document.getElementById('rel-funcionario').value = rel.funcionarioId || '';
      relFuncionariosSelected = Array.isArray(rel.funcionariosIds) && rel.funcionariosIds.length ? [...rel.funcionariosIds] : (rel.funcionarioId ? [rel.funcionarioId] : []);
      relImagensSelecionadas = normalizarImagensRelatorio(rel).map(img => ({ ...img, status: 'done', preview: img.url || img.src || '' }));
      if (selObra && rel.obraId) selObra.value = rel.obraId;
    }
  }
  sincronizarObraTexto();
  popularCheckboxFuncionariosRel();
  renderizarImagensRelatorioModal();
  const sel = document.getElementById('rel-obra-select');
  if (sel) sel.onchange = sincronizarObraTexto;
  document.getElementById('modal-relatorio').classList.add('aberto');
}

function fecharModalRelatorio() { document.getElementById('modal-relatorio')?.classList.remove('aberto'); }
function editarRelatorio(id) { fecharResumoRelatorio(); abrirModalRelatorio(id); }

function encontrarObraPorId(obraOuId) {
  if (obraOuId && typeof obraOuId === 'object') return obraOuId;
  return (window.obras || []).find(o => o.id === obraOuId) || null;
}

function abrirAgendamentoParaObra(obraOuId, data = '') {
  const obra = encontrarObraPorId(obraOuId);
  if (!obra) { mostrarToast('Obra não encontrada.', 'erro'); return; }
  abrirModalAgendamento();
  agendamentoObraContextId = obra.id || '';
  document.getElementById('agend-cliente').value = obra.nome || obra.construtora || '';
  document.getElementById('agend-data').value = data || obra.data || new Date().toISOString().slice(0, 10);
  document.getElementById('agend-local').value = obra.local || '';
  document.getElementById('agend-obs').value = obra.construtora ? `Obra: ${obra.nome} - ${obra.construtora}` : `Obra: ${obra.nome}`;
}

function abrirRelatorioParaObra(obraOuId, data = '') {
  const obra = encontrarObraPorId(obraOuId);
  if (!obra) { mostrarToast('Obra não encontrada.', 'erro'); return; }
  abrirModalRelatorio();
  const selObra = document.getElementById('rel-obra-select');
  if (selObra) selObra.value = obra.id || '';
  document.getElementById('rel-obra').value = obra.nome || '';
  document.getElementById('rel-data').value = data || obra.data || new Date().toISOString().slice(0, 10);
  sincronizarObraTexto();
  popularCheckboxFuncionariosRel();
}

function abrirEtapaParaObra(obraOuId, data = '') {
  const obra = encontrarObraPorId(obraOuId);
  if (!obra) { mostrarToast('Obra não encontrada.', 'erro'); return; }
  abrirModalAgendamento(null, 'etapa_obra');
  agendamentoObraContextId = obra.id || '';
  popularSelectObrasAgend();
  document.getElementById('agend-cliente').value = '';
  document.getElementById('agend-data').value = data || obra.data || new Date().toISOString().slice(0, 10);
  document.getElementById('agend-local').value = obra.local || '';
  document.getElementById('agend-obs').value = obra.construtora ? `Obra: ${obra.nome} - ${obra.construtora}` : `Obra: ${obra.nome}`;
  aplicarModoAgendamento('etapa_obra');
}

async function salvarRelatorio() {
  const obraManual = document.getElementById('rel-obra').value.trim();
  const data = document.getElementById('rel-data').value;
  const rendimento = parseFloat(document.getElementById('rel-rendimento').value) || 0;
  const obs = document.getElementById('rel-obs').value.trim();
  const idEdit = document.getElementById('rel-id-edit').value;
  const selObra = document.getElementById('rel-obra-select');
  const obraId = selObra?.value || '';
  const obraFinal = obraManual || (window.obras || []).find(o => o.id === obraId)?.nome || '';
  if (!obraFinal || !data) { mostrarToast('Preencha obra e data.', 'erro'); return; }
  if (relatorioTemImagemPendente()) { mostrarToast('Aguarde o envio das imagens terminar antes de salvar.', 'erro'); return; }
  if (relatorioTemImagemComErro()) { mostrarToast('Remova ou envie novamente as imagens com erro antes de salvar.', 'erro'); return; }
  const funcsNomes = relFuncionariosSelected.map(id => funcionarios.find(f => f.id === id)?.nome).filter(Boolean).join(', ');
  const imagens = obterImagensRelatorioParaSalvar();
  const dados = { obra: obraFinal, obraId, data, funcionarioId: relFuncionariosSelected[0] || '', funcionarioNome: funcsNomes, funcionariosIds: relFuncionariosSelected, funcionariosNomes: funcsNomes, rendimento, obs, imagens };
  try {
    if (idEdit) {
      await DB.salvarRelatorio(dados, idEdit);
      const idx = relatorios.findIndex(r => r.id === idEdit);
      if (idx >= 0) relatorios[idx] = { ...relatorios[idx], ...dados };
      mostrarToast('Relatório atualizado!', 'sucesso');
    } else {
      const newId = await DB.salvarRelatorio(dados);
      relatorios.push({ id: newId, ...dados, criadoEm: new Date().toISOString() });
      mostrarToast('Relatório salvo!', 'sucesso');
    }
    fecharModalRelatorio();
    renderizarRelatorios();
    renderizarCalendario();
    window.renderizarObras?.();
    window.renderizarFluxoFinanceiro?.();
  } catch (err) { console.error(err); mostrarToast('Erro ao salvar relatório.', 'erro'); }
}

function confirmarExcluirRelatorio(id) {
  const rel = relatorios.find(r => r.id === id);
  abrirModal('Excluir Relatório', `Excluir relatório "${rel?.obra || ''}"?`, async () => {
    try {
      await DB.excluirRelatorio(id);
      relatorios = relatorios.filter(r => r.id !== id);
      renderizarRelatorios();
      renderizarCalendario();
      mostrarToast('Relatório excluído.', '');
    } catch { mostrarToast('Erro ao excluir relatório.', 'erro'); }
  });
}

async function excluirRelatorio(id) {
  try {
    await DB.excluirRelatorio(id);
    relatorios = relatorios.filter(r => r.id !== id);
    fecharDetalheDia();
    renderizarCalendario();
    renderizarRelatorios();
    mostrarToast('Relatório removido.', '');
  } catch { mostrarToast('Erro ao excluir relatório.', 'erro'); }
}

function limparFiltrosRel() {
  const f = document.getElementById('filtro-rel-func'); if (f) f.value = '';
  const m = document.getElementById('filtro-rel-mes'); if (m) m.value = '';
  const d = document.getElementById('filtro-rel-dia'); if (d) d.value = '';
  aplicarFiltrosRelatorio();
}

document.addEventListener('DOMContentLoaded', () => {
  popularSelectFuncionariosRel();
  renderizarCalendario();
});

Object.assign(window, {
  mudarSubAba,
  renderizarCalendario, calAnterior, calProximo, calHoje,
  iniciarArrasteAgendamento, finalizarArrasteAgendamento, moverAgendamentoParaDia,
  abrirDiaDetalhe, fecharDetalheDia, getEventosDia, marcarAgendamentoCumprido,
  abrirModalAgendamento, fecharModalAgendamento, abrirAgendamentoNoDiaSelecionado, editarAgendamento, salvarAgendamento, excluirAgendamento, abrirEtapaParaObra,
  abrirAgendamentoParaObra,
  renderizarFuncionarios, abrirModalFuncionario, fecharModalFuncionario, editarFuncionario, salvarFuncionario, confirmarExcluirFuncionario,
  renderizarRelatorios, aplicarFiltrosRelatorio, popularSelectFuncionariosRel, popularSelectObrasRel, popularCheckboxFuncionariosRel, toggleFuncRel, toggleFuncEtapa,
  abrirModalRelatorio, fecharModalRelatorio, editarRelatorio, abrirRelatorioParaObra, salvarRelatorio, confirmarExcluirRelatorio, excluirRelatorio, limparFiltrosRel,
  handleImagensRelatorio, removerImagemRelatorio,
  abrirResumoRelatorio, fecharResumoRelatorio, handleImagensResumoRelatorio, removerImagemResumoRelatorio
});
