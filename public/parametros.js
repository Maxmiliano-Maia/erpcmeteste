// ==================== PARÂMETROS REAIS PARA CME HOSPITALAR ====================
// Baseado em padrões ANVISA, RDC 15/2012 e boas práticas de CME

// 1. NÍVEIS DE ESTOQUE POR TIPO DE MATERIAL (baseado em rotatividade real)
export const niveisEstoque = {
  // ========== MATERIAIS CRÍTICOS (Alta rotatividade - uso diário) ==========
  "Pinça Kelly": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  "Pinça Dente de Rato": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Pinça Backaus": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Pinça Anatômica": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  "Tesoura Mayo": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Tesoura Metzenbaum": { minimo: 12, ideal: 25, maximo: 50, pontoPedido: 15 },
  "Bisturi (cabo)": { minimo: 25, ideal: 50, maximo: 100, pontoPedido: 30 },
  "Porta-agulha": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  "Afastador": { minimo: 10, ideal: 20, maximo: 40, pontoPedido: 12 },
  "Clamp": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Kocher": { minimo: 12, ideal: 25, maximo: 50, pontoPedido: 15 },
  "Allis": { minimo: 12, ideal: 25, maximo: 50, pontoPedido: 15 },
  "Foerster": { minimo: 10, ideal: 20, maximo: 40, pontoPedido: 12 },
  "Dissecção com Dente": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Dissecção sem Dente": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Cabo de Bisturi": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  
  // ========== MATERIAIS SEMI-CRÍTICOS (Média rotatividade) ==========
  "Cânula de Aspiração": { minimo: 30, ideal: 60, maximo: 120, pontoPedido: 40 },
  "Endoscópio": { minimo: 3, ideal: 6, maximo: 12, pontoPedido: 4 },
  "Nebulizador": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Circuito Respiratório": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  "Sonda": { minimo: 25, ideal: 50, maximo: 100, pontoPedido: 30 },
  
  // ========== MATERIAIS NÃO-CRÍTICOS (Baixa rotatividade) ==========
  "Cuba Rim": { minimo: 40, ideal: 80, maximo: 160, pontoPedido: 50 },
  "Cuba Pequena": { minimo: 30, ideal: 60, maximo: 120, pontoPedido: 40 },
  "Cuba Redonda": { minimo: 35, ideal: 70, maximo: 140, pontoPedido: 45 },
  "Termômetro": { minimo: 20, ideal: 40, maximo: 80, pontoPedido: 25 },
  "Manguito": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  "Estetoscópio": { minimo: 15, ideal: 30, maximo: 60, pontoPedido: 20 },
  
  // ========== MATERIAIS DE CONSUMO (Alta rotatividade) ==========
  "Gaze": { minimo: 200, ideal: 400, maximo: 800, pontoPedido: 250 },
  "Compressa": { minimo: 150, ideal: 300, maximo: 600, pontoPedido: 200 },
  "Fio Cirúrgico": { minimo: 100, ideal: 200, maximo: 400, pontoPedido: 150 },
  "Seringa": { minimo: 200, ideal: 400, maximo: 800, pontoPedido: 250 },
  "Agulha": { minimo: 300, ideal: 600, maximo: 1200, pontoPedido: 400 },
  "Lâmina de Bisturi": { minimo: 100, ideal: 200, maximo: 400, pontoPedido: 150 },
  
  // Padrão para qualquer material não especificado
  "default": { minimo: 10, ideal: 20, maximo: 40, pontoPedido: 15 }
};

// 2. METAS DE DESEMPENHO DO CME (rigorosas)
export const metasCME = {
  // Ocupação
  ocupacaoIdealMin: 65,      // Mínimo ideal (65%)
  ocupacaoIdealMax: 85,      // Máximo ideal (85%)
  ocupacaoCriticaMin: 50,    // Abaixo disso é CRÍTICO
  ocupacaoCriticaMax: 95,    // Acima disso é SUPERLOTAÇÃO
  
  // Eficiência
  eficienciaIdeal: 98,       // 98% de eficiência (hospital de ponta)
  eficienciaMinima: 95,      // Mínimo aceitável
  eficienciaCritica: 90,     // Abaixo disso é CRÍTICO
  
  // Tempos (em horas)
  tempoMaximoExpurgo: 2,     // Máximo 2 horas no Expurgo
  tempoMaximoPreparo: 3,     // Máximo 3 horas no Preparo
  tempoMaximoEsterilizacao: 4, // Máximo 4 horas na Esterilização
  tempoMaximoCicloTotal: 8,  // 8 horas do início ao fim
  
  // Retrabalho
  retrabalhoIdeal: 2,        // Máximo 2% de retrabalho
  retrabalhoMaximo: 5,       // Máximo 5% aceitável
  retrabalhoCritico: 10,     // Acima de 10% é CRÍTICO
  
  // Qualidade
  indiceQualidadeIdeal: 99.5, // 99.5% de materiais sem defeito
  indiceQualidadeMinimo: 98   // Mínimo aceitável
};

// 3. PARÂMETROS DE ALERTA (rigorosos)
export const alertasCME = {
  // Estoque
  alertaEstoqueBaixo: true,      // Ativar alerta de estoque baixo
  alertaEstoqueCritico: true,    // Ativar alerta de estoque crítico
  alertaExcessoEstoque: true,    // Ativar alerta de excesso de estoque
  
  // Validade
  alertaVencimentoDias: 15,      // Alertar com 15 dias de antecedência
  alertaVencimentoCritico: 7,    // Alerta crítico com 7 dias
  
  // Processos
  alertaProcessoParadoHoras: 2,  // Alertar após 2 horas parado
  alertaGargaloQuantidade: 10,   // Alertar se mais de 10 itens na mesma etapa
  
  // Manutenção
  manutencaoPreventivaCiclos: {
    autoclave: 500,              // Manutenção a cada 500 ciclos
    seladora: 300,              // Manutenção a cada 300 ciclos
    ultrassom: 200,             // Manutenção a cada 200 ciclos
    bombaVacuo: 150             // Manutenção a cada 150 ciclos
  }
};

// 4. FUNÇÕES AUXILIARES
export function getNivelEstoque(material) {
  for (let key in niveisEstoque) {
    if (material.includes(key) || key.includes(material)) {
      return niveisEstoque[key];
    }
  }
  return niveisEstoque.default;
}

export function classificarNivelEstoque(quantidade, material) {
  const params = getNivelEstoque(material);
  
  if (quantidade <= params.minimo) return "CRÍTICO";
  if (quantidade < params.ideal) return "BAIXO";
  if (quantidade > params.maximo) return "EXCESSO";
  return "ADEQUADO";
}

export function getStatusOcupacao(taxaAtual) {
  if (taxaAtual < metasCME.ocupacaoCriticaMin) return "CRÍTICO (SUBUTILIZADO)";
  if (taxaAtual > metasCME.ocupacaoCriticaMax) return "CRÍTICO (SUPERLOTAÇÃO)";
  if (taxaAtual < metasCME.ocupacaoIdealMin) return "BAIXO";
  if (taxaAtual > metasCME.ocupacaoIdealMax) return "ALTO";
  return "IDEAL";
}

export function getStatusEficiencia(eficienciaAtual) {
  if (eficienciaAtual < metasCME.eficienciaCritica) return "CRÍTICO";
  if (eficienciaAtual < metasCME.eficienciaMinima) return "BAIXO";
  if (eficienciaAtual < metasCME.eficienciaIdeal) return "REGULAR";
  return "IDEAL";
}

export function getStatusRetrabalho(taxaRetrabalho) {
  if (taxaRetrabalho > metasCME.retrabalhoCritico) return "CRÍTICO";
  if (taxaRetrabalho > metasCME.retrabalhoMaximo) return "ALTO";
  if (taxaRetrabalho > metasCME.retrabalhoIdeal) return "REGULAR";
  return "IDEAL";
}

export function getStatusGeral(ocupacao, eficiencia, retrabalho) {
  let pontos = 0;
  let total = 3;
  
  if (ocupacao === "IDEAL") pontos++;
  if (eficiencia === "IDEAL") pontos++;
  if (retrabalho === "IDEAL") pontos++;
  
  if (pontos === total) return { status: "EXCELENTE", cor: "#28a745", mensagem: "CME operando com excelência!" };
  if (pontos >= 2) return { status: "BOM", cor: "#17a2b8", mensagem: "CME operando dentro dos parâmetros." };
  if (pontos >= 1) return { status: "REGULAR", cor: "#ffc107", mensagem: "CME com indicadores abaixo do ideal." };
  return { status: "CRÍTICO", cor: "#dc3545", mensagem: "CME necessita de intervenção imediata!" };
}